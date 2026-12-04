#!/usr/bin/env node
import { sourceBySuffix } from './lib/server-src.mjs';
import { functionBody } from './lib/probe-anchor.mjs';
// tools/check-tuoguanpersist.mjs —— r315 收尾：托管三态「关键切换点必须落盘」的硬证据。
//
// 为什么单独一条探针：`world.save()` 在 P0-1 之后语义是 markDirty + 1s debounce 异步原子写。
// 运行期每杀**不**额外刷盘（战报/台账只在内存里累加，随既有 save 落盘），但
//   0→1（C2S_402{it:0} 开托管）、1→2（手动停 / 上限到点 / 离线到期）
// 这三类状态切换一旦丢了，重登或重启服就会「托管状态消失」或「面板永远停在 1」。
// 本探针用 **SIGKILL（不给信号钩子 flushSync 的机会）+ 立即重启 + 重登读 404** 来验：
//   切换点是否在极短窗口内就已经真落盘，而不是躺在 1s debounce 的内存里。
//
// 用法：node tools/check-tuoguanpersist.mjs        （自己起/杀隔离服，全绿打印 TUOGUANPERSIST_GREEN）
// env：PORT（默认 9341）、ROLE/ACC（默认 test1/pmwfpcy8646b）、DIR（默认 /workspace/.tmp/tuoguanpersist-gate）
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const PORT = Number(process.env.PORT ?? 9341);
const HOST = '127.0.0.1';
const ROLE = process.env.ROLE ?? 'pmwfpcy8646b';
const ACC = process.env.ACC ?? 'test1';
const DIR = process.env.DIR ?? '/workspace/.tmp/tuoguanpersist-gate';
const WORLD = `${DIR}/world.json`;
const KILL_DELAY_MS = Number(process.env.KILL_DELAY_MS ?? 120) || 120;

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const map = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);

/* ---------------- 隔离服启停 ---------------- */
let srv = null;
let srvLog = '';

async function boot(capMs, tag) {
  if (srv && srv.exitCode === null) await hardKill(); // 同一端口不能同时挂两个
  srvLog = `${DIR}/server-${tag}.log`;
  srv = spawn(process.execPath, ['server/src/index.ts'], {
    env: {
      ...process.env,
      GUAJI_CAP_MS: String(capMs),
      GUAJI_INFO_DELAY_MS: '600',
      PORT: String(PORT),
      PROTO_DIR: 'hot',
      WORLD_FILE: WORLD,
      // AGENTS §1.2：起服必须显式指定 TRAFFIC_LOG，否则 index.ts 回退写 captures/（第 6P 轮实测）
      TRAFFIC_LOG: `${DIR}/traffic.jsonl`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  writeFileSync(srvLog, '');
  const buf = (b) => { out += String(b); appendFileSync(srvLog, String(b)); };
  srv.stdout.on('data', buf);
  srv.stderr.on('data', buf);
  for (let i = 0; i < 200; i++) {
    if (out.includes(`listening 0.0.0.0:${PORT}`)) return;
    if (srv.exitCode !== null) break;
    await sleep(100);
  }
  throw new Error(`服务端启动失败（${tag}）：见 ${srvLog}`);
}

/** SIGKILL：不给 SIGTERM 钩子里的 flushSync 机会，模拟掉电/被 OOM 杀。 */
async function hardKill() {
  if (!srv || srv.exitCode !== null) return;
  const p = srv;
  srv = null;
  try { p.kill('SIGKILL'); } catch { /* 已退出 */ }
  await new Promise((res) => { p.once('exit', res); setTimeout(res, 3000); });
}

/* ---------------- 帧收发 ---------------- */
function conn() {
  const ws = new WebSocket(`ws://${HOST}:${PORT}`);
  const got = [];
  ws.on('message', (buf) => {
    const b = Buffer.from(buf);
    const id = b.readInt16LE(6);
    const uuid = b.readInt16LE(8);
    const code = b.readInt32LE(10);
    const body = b.subarray(14);
    const name = map.resp[String(id)];
    let d = null;
    if (name && body.length) {
      try {
        const t = root.lookupType(name);
        d = t.toObject(t.decode(body), { defaults: false, arrays: true });
      } catch { /* 留给断言 */ }
    }
    got.push({ id, uuid, code, d, at: Date.now() });
  });
  ws.on('error', (e) => { got.push({ id: -1, error: String(e.message), at: Date.now() }); });
  const send = (id, o) => {
    const name = map.req[String(id)];
    let body = Buffer.alloc(0);
    if (name && o) {
      const t = root.lookupType(name);
      body = Buffer.from(t.encode(t.fromObject(o)).finish());
    }
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0);
    b.writeInt16LE(3, 2);
    b.writeInt16LE(id, 4);
    b.writeInt16LE(0, 6);
    body.copy(b, 8);
    ws.send(b);
  };
  return {
    got,
    send,
    open: () => new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); }),
    close: () => { try { ws.close(); } catch { /* ignore */ } },
    login: async () => { send(1, { accId: ACC }); await sleep(250); send(3, { str: ROLE }); await sleep(700); },
  };
}

const lastOf = (got, id) => [...got].reverse().find((x) => x.id === id);

/** 登录一次并取最新 404。 */
async function loginAndInfo() {
  const c = conn();
  await c.open();
  await c.login();
  c.send(404, null);
  await sleep(500);
  const d = lastOf(c.got, 404)?.d ?? {};
  c.close();
  await sleep(200);
  return d;
}

/** 直读存档里的 p.tuoguan.run（有界轮询，等 debounce 落盘）。 */
async function readRun(wantState, timeoutMs = 4000) {
  const t0 = Date.now();
  let run = null;
  while (Date.now() - t0 < timeoutMs) {
    try {
      const w = JSON.parse(readFileSync(WORLD, 'utf8'));
      run = w.players.find((p) => p.id === ROLE)?.tuoguan?.run ?? null;
      if (!wantState || run?.state === wantState) return run;
    } catch { /* 写盘中间态，重试 */ }
    await sleep(100);
  }
  return run;
}

/* ---------------- 0) 准备隔离存档 ---------------- */
mkdirSync(DIR, { recursive: true });
if (!existsSync('server/data/world.json')) throw new Error('缺 server/data/world.json');
copyFileSync('server/data/world.json', WORLD);

try {
  /* ---------- P1：0→1 开托管，120ms 后 SIGKILL → 重启后仍是 status=1 ---------- */
  await boot(120000, 'p1');
  const c1 = conn();
  await c1.open();
  await c1.login();
  c1.send(402, { it: 0 });
  await sleep(250);
  c1.send(404, null);
  await sleep(300);
  const on = lastOf(c1.got, 404)?.d ?? {};
  ck('P1 开托管后 status=1', on.status === 1, 'status=' + on.status);
  const start1 = String(on.startTime ?? '');
  ck('P1 startTime 13 位毫秒串', /^\d{13}$/.test(start1), 'start=' + start1);
  await hardKill(); // 紧跟切换点硬杀，1s debounce 来不及
  const runAfterStartKill = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.id === ROLE)?.tuoguan?.run;
  ck('P1 硬杀后存档里 state=1（切换点已落盘，不靠 debounce）', runAfterStartKill?.state === 1,
    'state=' + JSON.stringify(runAfterStartKill?.state));
  await boot(120000, 'p1b');
  const d1 = await loginAndInfo();
  ck('P1 重启重登 404 status=1（托管状态不丢）', d1.status === 1, 'status=' + d1.status);
  ck('P1 重登后 startTime 与开启时一致（不重新计时）', String(d1.startTime) === start1, `${d1.startTime} vs ${start1}`);

  /* ---------- P2：1→2 手动停，120ms 后 SIGKILL → 重启后仍是 status=2 ---------- */
  const c2 = conn();
  await c2.open();
  await c2.login();
  c2.send(402, { it: 1 });
  await sleep(250);
  await hardKill();
  const runAfterStopKill = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.id === ROLE)?.tuoguan?.run;
  ck('P2 硬杀后存档里 state=2（手动停已落盘）', runAfterStopKill?.state === 2, 'state=' + JSON.stringify(runAfterStopKill?.state));
  ck('P2 存档 endMs 是 13 位毫秒数（结算时刻）', /^\d{13}$/.test(String(runAfterStopKill?.endMs ?? '')), 'endMs=' + runAfterStopKill?.endMs);
  await boot(120000, 'p2b');
  const d2 = await loginAndInfo();
  ck('P2 重启重登 404 status=2（停托管不丢）', d2.status === 2, 'status=' + d2.status);
  ck('P2 重登后 startTime 不变（结算数据仍指同一轮）', String(d2.startTime) === start1, `${d2.startTime} vs ${start1}`);

  /* ---------- P3：上限到点 1→2，服务端主动推后 120ms SIGKILL → 重启仍是 status=2 ---------- */
  const CAP3 = 6000;
  await boot(CAP3, 'p3');
  const c3 = conn();
  await c3.open();
  await c3.login();
  const startAt3 = Date.now();
  c3.send(402, { it: 0 });
  await sleep(300);
  c3.send(404, null);
  await sleep(400);
  const start3 = String(lastOf(c3.got, 404)?.d?.startTime ?? '');
  const capPush = await (async () => {
    for (let i = 0; i < 80; i++) {
      const p = c3.got.find((x) => x.id === 402 && x.uuid === 0 && x.d?.it === 1);
      if (p) return p;
      await sleep(100);
    }
    return null;
  })();
  ck('P3 上限到点服务端主动推 S2C_402{it:1}', !!capPush, 'elapsed=' + (Date.now() - startAt3));
  await hardKill();
  const runAfterCapKill = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.id === ROLE)?.tuoguan?.run;
  ck('P3 硬杀后存档里 state=2（自动停已落盘）', runAfterCapKill?.state === 2, 'state=' + JSON.stringify(runAfterCapKill?.state));
  ck('P3 存档 endMs = startMs + cap（夹到上限，不是 now）',
    Number(runAfterCapKill?.endMs) === Number(start3) + CAP3,
    `endMs=${runAfterCapKill?.endMs} start=${start3} cap=${CAP3}`);
  await boot(120000, 'p3b');
  const d3 = await loginAndInfo();
  ck('P3 重启重登 404 status=2', d3.status === 2, 'status=' + d3.status);

  /* ---------- P4：离线到期（state=1 硬杀 → 离线超 cap → 重登自动结算并落盘） ---------- */
  const CAP4 = 2000;
  await boot(CAP4, 'p4');
  const c4 = conn();
  await c4.open();
  await c4.login();
  c4.send(402, { it: 0 });
  await sleep(250);
  c4.send(404, null);
  await sleep(300);
  const start4 = String(lastOf(c4.got, 404)?.d?.startTime ?? '');
  await hardKill();
  const runBeforeExpire = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.id === ROLE)?.tuoguan?.run;
  ck('P4 离线前存档 state=1（到期定时器只活在连接内，进程已死）', runBeforeExpire?.state === 1,
    'state=' + JSON.stringify(runBeforeExpire?.state));
  await sleep(CAP4 + 800); // 离线时间越过 startMs+cap
  await boot(CAP4, 'p4b');
  const d4 = await loginAndInfo();
  ck('P4 离线到期重登 404 status=2', d4.status === 2, 'status=' + d4.status);
  ck('P4 结算 startTime 仍是原 startMs', String(d4.startTime) === start4, `${d4.startTime} vs ${start4}`);
  const runAfterExpire = await readRun(2, 4000);
  ck('P4 离线结算已落盘且 endMs = startMs + cap（不留负数 leftTime）',
    Number(runAfterExpire?.endMs) === Number(start4) + CAP4,
    `endMs=${runAfterExpire?.endMs} start=${start4} cap=${CAP4}`);
  ck('P4 离线结算有 endMs 日志（server log 可追）',
    readFileSync(`${DIR}/server-p4b.log`, 'utf8').includes('TUOGUAN offline settle'), '');

  /* ---------- P5：运行期每杀不强刷盘（静态钉住：战报路径里不许出现 save/flush） ---------- */
  // r340（§21.14.3 第 5 行）：旧写法两锚点任一失配 ⇒ slice 得到 ''/1 字符 ⇒ 负向断言恒真（假绿）。
  // 现在先证明「取到的是真函数体」：两锚点都命中 + 长度 > 100 + 指纹（ctx.log / TUOGUAN），
  // 任一条不满足则下面的负向断言直接判 fail（extra 带 ok/len/reason）。
  // r344 P5-5：pushExtend 已下沉到 modules/shared/auth/loginbatch.ts，旧尾锚点在 index 里不存在了
  // （sliceBetween 会一路吃到文件尾 ⇒ len=2.2MB 假红）。尾锚点改成紧随其后的启动骨架 const wss。
  // r344 S6：tuoguanKillReport 随 onMonsterDead 下沉到 modules/combat_scene/index.ts，
  // 改为按 rel 后缀定位文件 + 顶层函数体切片（functionBody），锚点/切片失败一律红。
  const csFile = sourceBySuffix('modules/combat_scene/index.ts');
  const fn = csFile
    ? functionBody(csFile.src, 'tuoguanKillReport', { minLength: 100 })
    : { ok: false, body: '', reason: 'file missing: modules/combat_scene/index.ts' };
  const fnReal = fn.ok && fn.body.length > 100 && fn.body.includes('ctx.log') && /tuoguan|TUOGUAN/i.test(fn.body);
  ck('P5 战报函数体锚点必中（两锚点 + 长度>100 + 指纹 ctx.log/TUOGUAN）', fnReal,
    'ok=' + fn.ok + ' len=' + fn.body.length + (fn.reason ? ' reason=' + fn.reason : ''));
  ck('P5 战报路径不含 world.save / flush（每杀不额外刷盘）', fnReal && !/world\.(save|flushNow|flushSync)\(/.test(fn.body),
    'len=' + fn.body.length);
} finally {
  await hardKill();
}

/* ---------------- 汇总 ---------------- */
let bad = 0;
for (const [name, ok, extra] of checks) {
  if (!ok) bad++;
  console.log(`${ok ? '  ok' : 'FAIL'} ${name}${extra ? '  [' + extra + ']' : ''}`);
}
console.log(`${bad === 0 ? 'PASS' : 'FAIL'} tuoguanpersist ${checks.length - bad}/${checks.length}`);
if (bad === 0) console.log('TUOGUANPERSIST_GREEN');
process.exit(bad === 0 ? 0 : 1);