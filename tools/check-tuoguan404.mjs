#!/usr/bin/env node
// tools/check-tuoguan404.mjs —— r315 S4：`S2C_404` 托管三态状态机的端到端门禁。
//
// 用法（服务端必须用同一组 env 起服，世界文件用副本）：
//   GUAJI_CAP_MS=12000 GUAJI_INFO_DELAY_MS=800 PORT=9331 PROTO_DIR=hot \
//     WORLD_FILE=/workspace/.tmp/r315/world.json node server/src/index.ts &
//   GUAJI_CAP_MS=12000 GUAJI_INFO_DELAY_MS=800 PORT=9331 \
//     WORLD_FILE=/workspace/.tmp/r315/world.json node tools/check-tuoguan404.mjs
//
// 覆盖（口径见 docs/r315-plan.md §三/§五）：
//   1. state=0：老档/从未托管 ⇒ status=0、items/logs 空、leftTime '0'（r313 兼容）
//   2. 0→1：C2S_402{it:0} ⇒ status=1、leftTime≈cap、mapId/beforeMap/guajiSet.mapId 齐全
//   3. enterRole 后主动推 404（GUAJI_INFO_DELAY_MS 落点；uuid=0）
//   4. 去重：本连接先问过 C2S_404 ⇒ 到点不再主动推（恰 1 帧）
//   5. 上限到点：服务端主动推 S2C_402{it:1}（uuid=0），随后 404 为 status=2
//   6. 1→2：status=2 时 leftTime/mapId/guajiSet.mapId 全部省略、beforeMap 保留
//   7. 幂等：重复 404 不改 status/startTime
//   8. 离线到期：托管中断线、超 cap 再登录 ⇒ status=2（不补推 402）
//   9. 2→1 覆盖：C2S_402{it:0} 全量清零重开（items/logs/logtj=0）
//
// 两个角色：`pm3test2`（accountId test2，用于 state=0 与离线到期）+ `pmwfpcy8646b`（test1，主流程）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const PORT = Number(process.env.PORT ?? 9331);
const HOST = process.env.HOST ?? '127.0.0.1';
const CAP = Number(process.env.GUAJI_CAP_MS ?? 12000) || 12000;
const INFO_DELAY = Number(process.env.GUAJI_INFO_DELAY_MS ?? 800) || 800;
const ROLE_A = process.env.ROLE_A ?? 'pmwfpcy8646b';
const ACC_A = process.env.ACC_A ?? 'test1';
const ROLE_B = process.env.ROLE_B ?? 'pm3test2';
const ACC_B = process.env.ACC_B ?? 'test2';

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const map = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);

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
      } catch { /* 解码失败留给具体断言 */ }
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
    ws,
    got,
    send,
    open: () => new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); }),
    close: () => ws.close(),
    login: async (acc, role) => {
      send(1, { accId: acc });
      await sleep(250);
      send(3, { str: role });
      await sleep(700);
    },
  };
}

const lastOf = (got, id) => [...got].reverse().find((x) => x.id === id);
const countOf = (got, id) => got.filter((x) => x.id === id).length;

/* ---------- 1) state=0：老档/从未托管 ---------- */
{
  const c = conn();
  await c.open();
  await c.login(ACC_B, ROLE_B);
  c.send(404, null);
  await sleep(500);
  const d = lastOf(c.got, 404)?.d ?? {};
  ck('state0 status=0', d.status === 0, 'status=' + d.status);
  ck('state0 items/logs 为空', (d.items ?? []).length === 0 && (d.logs ?? []).length === 0);
  ck('state0 leftTime="0"（r313 兼容）', d.leftTime === '0', 'left=' + JSON.stringify(d.leftTime));
  ck('state0 guajiSet.mapId 非空（客户端 .sort/.indexOf 不崩）', String(d.guajiSet?.mapId ?? '') !== '');
  c.close();
  await sleep(300);
}

/* ---------- 2) 0→1 开托管 ---------- */
const cA = conn();
await cA.open();
await cA.login(ACC_A, ROLE_A);
const startedAt = Date.now();
cA.send(402, { it: 0 });
await sleep(400);
const r402 = lastOf(cA.got, 402);
ck('402{it:0} code=0 且回显 it=0', r402?.code === 0 && r402?.d?.it === 0);
cA.send(404, null);
await sleep(500);
const d1 = lastOf(cA.got, 404)?.d ?? {};
ck('state1 status=1', d1.status === 1, 'status=' + d1.status);
const left1 = Number(d1.leftTime);
ck('state1 leftTime ≈ GUAJI_CAP_MS（服务端与探针 env 一致）', Math.abs(CAP - left1) < 2500, `left=${left1} cap=${CAP}`);
ck('state1 mapId/beforeMap/guajiSet.mapId 齐全',
  String(d1.mapId ?? '') !== '' && String(d1.beforeMap?.mapId ?? '') !== '' && String(d1.guajiSet?.mapId ?? '') !== '');
ck('state1 startTime 是 13 位毫秒串', /^\d{13}$/.test(String(d1.startTime ?? '')), 'start=' + d1.startTime);
ck('state1 logtj 六字段可读', d1.logtj && typeof d1.logtj.money === 'number' && typeof d1.logtj.expString === 'string'
  && typeof d1.logtj.expRateString === 'string' && typeof d1.logtj.monsterNum === 'number' && typeof d1.logtj.bossNum === 'number');

/* ---------- 3) enterRole 后主动推 404 ---------- */
const cPush = conn();
await cPush.open();
const enterAt = Date.now();
await cPush.login(ACC_A, ROLE_A);
await sleep(INFO_DELAY + 1300);
const pushed = cPush.got.filter((x) => x.id === 404 && x.uuid === 0 && x.at > enterAt);
ck('enterRole 后主动推 404（uuid=0）', pushed.length === 1, 'pushes=' + pushed.length);
const pushAt = pushed[0]?.at;
ck('主动推落点 = enterRole + GUAJI_INFO_DELAY_MS(±1.2s)',
  !!pushAt && Math.abs(pushAt - enterAt - INFO_DELAY) < 1600,
  `delta=${pushAt ? pushAt - enterAt : 'none'} want=${INFO_DELAY}`);
ck('主动推的 status=1', pushed[0]?.d?.status === 1, 'status=' + pushed[0]?.d?.status);

/* ---------- 4) 去重：先问过就不再推 ---------- */
const cDedup = conn();
await cDedup.open();
await cDedup.login(ACC_A, ROLE_A);
const askAt = Date.now();
cDedup.send(404, null);
await sleep(INFO_DELAY + 1300);
const replies = cDedup.got.filter((x) => x.id === 404 && x.at > askAt);
ck('先 C2S_404 后到点不再主动推（恰 1 帧）', replies.length === 1, 'frames=' + replies.length);

/* ---------- 5) 上限到点：主动推 402{it:1} → status=2 ---------- */
const capWatch = conn();
await capWatch.open();
await capWatch.login(ACC_A, ROLE_A);
const waitCap = Math.max(0, startedAt + CAP + 1500 - Date.now());
await sleep(waitCap);
const push402 = capWatch.got.filter((x) => x.id === 402 && x.uuid === 0);
ck('上限到点主动推 S2C_402{it:1}', push402.length >= 1 && push402.some((x) => x.d?.it === 1),
  'n=' + push402.length + ' its=' + JSON.stringify(push402.map((x) => x.d?.it)));
capWatch.send(404, null);
await sleep(500);
const d2 = lastOf(capWatch.got, 404)?.d ?? {};
ck('结算态 status=2', d2.status === 2, 'status=' + d2.status);
ck('结算态 leftTime 省略', d2.leftTime === '' || d2.leftTime === undefined, 'left=' + JSON.stringify(d2.leftTime));
ck('结算态 mapId 省略', (d2.mapId ?? '') === '', 'map=' + JSON.stringify(d2.mapId));
ck('结算态 guajiSet.mapId 省略', (d2.guajiSet?.mapId ?? '') === '');
ck('结算态 beforeMap 保留', String(d2.beforeMap?.mapId ?? '') !== '');
ck('结算态 startTime 与开启时一致', String(d2.startTime) === String(d1.startTime), `${d2.startTime} vs ${d1.startTime}`);

/* ---------- 6) 幂等 ---------- */
capWatch.send(404, null);
await sleep(400);
const d2b = lastOf(capWatch.got, 404)?.d ?? {};
ck('重复 404 保持 status=2 且 startTime 不变', d2b.status === 2 && String(d2b.startTime) === String(d1.startTime));
capWatch.close();
await sleep(300);
cPush.close();
cDedup.close();
cA.close();
await sleep(400);

/* ---------- 7) 离线到期 ---------- */
{
  const c1 = conn();
  await c1.open();
  await c1.login(ACC_B, ROLE_B);
  c1.send(402, { it: 0 });
  await sleep(500);
  const dOn = lastOf(c1.got, 404);
  c1.send(404, null);
  await sleep(400);
  const on = lastOf(c1.got, 404)?.d ?? {};
  ck('离线测试：开托管后 status=1', on.status === 1, 'status=' + on.status);
  const startMs = String(on.startTime);
  c1.close();
  await sleep(CAP + 2000);
  const c2 = conn();
  await c2.open();
  const t = Date.now();
  await c2.login(ACC_B, ROLE_B);
  await sleep(INFO_DELAY + 1300);
  const p = c2.got.filter((x) => x.id === 404 && x.uuid === 0 && x.at > t);
  ck('离线到期重登：主动推 404 且 status=2', p.length === 1 && p[0]?.d?.status === 2,
    'n=' + p.length + ' status=' + p[0]?.d?.status);
  ck('离线到期 startTime 未被重置', String(p[0]?.d?.startTime) === startMs, `${p[0]?.d?.startTime} vs ${startMs}`);
  const anyPush402 = c2.got.filter((x) => x.id === 402 && x.uuid === 0 && x.at > t);
  ck('离线到期不补推 S2C_402', anyPush402.length === 0, 'n=' + anyPush402.length);
  c2.send(404, null);
  await sleep(400);
  const off = lastOf(c2.got, 404)?.d ?? {};
  ck('离线到期后 404 仍 status=2 且 leftTime 省略', off.status === 2 && (off.leftTime === '' || off.leftTime === undefined));

  /* ---------- 8) 2→1 覆盖：全量清零重开 ---------- */
  c2.send(402, { it: 0 });
  await sleep(500);
  c2.send(404, null);
  await sleep(500);
  const re = lastOf(c2.got, 404)?.d ?? {};
  ck('402{it:0} 覆盖结算态 ⇒ status=1', re.status === 1, 'status=' + re.status);
  ck('新 run items/logs 清零', (re.items ?? []).length === 0 && (re.logs ?? []).length === 0);
  ck('新 run logtj 全 0', Number(re.logtj?.money) === 0 && Number(re.logtj?.exp) === 0 && Number(re.logtj?.monsterNum) === 0);
  ck('新 run startTime 前进', String(re.startTime) !== startMs, `${re.startTime} vs ${startMs}`);
  c2.close();
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v, extra] of checks) console.log((v ? '  ok  ' : 'FAIL  ') + n + (v || !extra ? '' : ' :: ' + extra));
console.log(`tuoguan404 ${pass}/${checks.length} (cap=${CAP}ms infoDelay=${INFO_DELAY}ms)`);
const ok = pass === checks.length;
console.log(ok ? 'PASS tuoguan404-e2e' : 'FAIL tuoguan404-e2e');
process.exit(ok ? 0 : 1);
