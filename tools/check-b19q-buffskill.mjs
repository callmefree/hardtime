// tools/check-b19q-buffskill.mjs — r379 Batch 19Q 端到端：圣骑士自动战斗 3 分钟，
// 神圣祝福 60002001 / 王者圣印 60003001 的释放间隔必须 ≈120s（= buff 时长），不是 CD（3s / 10s）。
//
// 现场（/workspace/.tmp/19m2/report.md §⑥）：v01 里 60002001 放了 2179 次，间隔中位 4.0s、最小 3.045s
// （= SkillData.cd 3000）；官服同类技能 20005001/20007001 的中位间隔是 121.3s / 121.1s。
//
// 本探针的「客户端」不是手抄的假逻辑：
//   · 选技能闸门 = client-hot/SkillManager.ts 里 onBuffSkillUsed / buffSkillCanUse 的**函数体逐字抽取**；
//   · 它吃的 payload = 服务端真发的 S2C_112（protobuf 解码后的对象）；
//   · 施法动作 = 真实 C2S_111 帧（与真机同形），间隔受 SkillData.cd 约束。
// 所以「重放间隔从 3s 变 120s」是客户端真 JS 在真实服务端 payload 下的结果，不是脚本里的 if。
//
// 断言：
//   ① 60002001 收到 S2C_112 且 skillId=60002 / skillUUID=60002001 / letfTime=120100；
//   ② 3 分钟内 60002001 的 C2S_111 间隔中位 ≥ 110s（19Q 之前是 3.045s）；
//   ③ 60003001 同上（间隔中位 ≥ 110s，之前 10s）；
//   ④ 到期补发 type=1 移除帧；
//   ⑤ 官方已登记技能 20005001 行为不变（仍出 buff 帧）。
//
// 用法（见 tools/run-b19q-buffskill.sh：自动备 world 副本、起隔离服、跑完停服）：
//   PORT=9360 node tools/check-b19q-buffskill.mjs
// 退出码 0 = 全绿（打印 B19Q_BUFFSKILL_GREEN），1 = 红。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9360);
const ACC = process.env.ACC ?? 'test1';
const WINDOW_MS = Number(process.env.B19Q_WINDOW_MS ?? 180000); // 3 分钟
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const T = (mid, dir) => { const n = msgmap[dir]?.[String(mid)]; return n ? root.lookupType(n) : null; };
const enc = (mid, o) => { const t = T(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(o)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = T(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };

// ── 客户端真 JS：从 client-hot/SkillManager.ts 抽函数体 ────────────────────
function extractFn(src, name) {
  const pat = new RegExp('(?<![.\\w$])' + name + '\\s*\\(', 'g');
  let m;
  while ((m = pat.exec(src))) {
    const start = src.indexOf('{', m.index + m[0].length);
    if (start < 0) continue;
    let depth = 0; let i = start;
    for (; i < src.length; i += 1) {
      const c = src[i];
      if (c === '{') depth += 1;
      else if (c === '}') { depth -= 1; if (depth === 0) break; }
    }
    if (depth !== 0) continue;
    return { head: src.slice(m.index, start).trim(), body: src.slice(start, i + 1) };
  }
  throw new Error('client fn not found: ' + name);
}

function compileFn(src, name, deps, ctx) {
  const { head, body } = extractFn(src, name);
  const params = head.slice(head.indexOf('(') + 1, head.lastIndexOf(')')).trim();
  const names = Object.keys(deps);
  // eslint-disable-next-line no-new-func
  const maker = new Function(...names, 'return function ' + name + '(' + params + ')' + body + ';');
  const fn = maker(...names.map((k) => deps[k]));
  return ctx ? fn.bind(ctx) : fn;
}

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, String(extra)]);

const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
const frames = [];
let uuid = 1;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  if (b.length < 14) return;
  const id = b.readUInt16LE(6);
  frames.push({ t: Date.now(), id, d: dec(id, b.subarray(14)) });
});
const send = (mid, o) => {
  const body = enc(mid, o);
  const f = Buffer.alloc(8 + body.length);
  f.writeInt16LE(body.length + 6, 0); f.writeInt16LE(3, 2); f.writeInt16LE(mid, 4);
  f.writeInt16LE((uuid = (uuid + 1) & 0xffff), 6); body.copy(f, 8); ws.send(f);
};

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
send(1, { accId: ACC });
await sleep(600);
const me = (frames.filter((f) => f.id === 1).pop()?.d?.players ?? [])[0];
if (!me) { console.log('B19Q_BUFFSKILL_FAIL pass=0 fail=1 (no player)'); process.exit(1); }
send(3, { str: me.id });
await sleep(1200);
ck('C2S_1 登录并拿到角色', !!me, 'id=' + me.id + ' lv=' + me.lv);

// 从 S2C_193 取到本职业技能表，确认圣骑士两条 buff 技能真的在（客户端 autoSkillList 的来源）。
const s193 = frames.filter((f) => f.id === 193).pop();
const learned = (s193?.d?.skillList ?? []).map((s) => String(s.id));
ck('S2C_193 已下发 60002/60003（圣骑士自身 buff 技能在技能栏里）',
  learned.includes('60002') && learned.includes('60003'), 'learned=' + learned.join('/'));

// ── 客户端真 JS 状态 ──
const CLIENT_SRC = readFileSync('client-hot/SkillManager.ts', 'utf8');
// 客户端的 `O.getSkill(id)` 读的是 ConfigManager 里的 SkillData 行（按基础 id 索引）。
// 这里直接从官方表构造同一份 model（只取闸门用到的 onlySpell / cd）。
const skillInfo = Object.create(null);
{
  const SEP = String.fromCharCode(96);
  const lines = readFileSync('server/data/config/SkillData.txt', 'utf8').split('\n');
  const hdr = lines[0].replace(/\r$/, '').split(SEP);
  const iId = hdr.indexOf('id');
  const iOnly = hdr.indexOf('onlySpell');
  const iCd = hdr.indexOf('cd');
  const iReal = hdr.indexOf('realId');
  const wanted = new Set([...learned, '60002', '60003', '20005']);
  for (let i = 2; i < lines.length; i += 1) {
    const c = lines[i].replace(/\r$/, '').split(SEP);
    const id = String(c[iId] ?? '').trim();
    if (!wanted.has(id) || skillInfo[id]) continue;
    skillInfo[id] = { id: Number(id), model: { id: Number(id), onlySpell: String(c[iOnly] ?? '').trim(), cd: Number(c[iCd]) || 0, realId: String(c[iReal] ?? '') } };
  }
  // 客户端 initSkill 的 key 是 SkillData.id（基础 id），与 S2C_112 的 skillId 同形（19M 报告 §⑧）。
}
const clock = { svrCurTime: Date.now() };
const SELF_ID = String(me.id);
const clientDeps = {
  // 真机里 getThing(releaserId) 拿到的是「放技能的那个 Thing」；只有自己放的才写 buffSkillId，
  // 所以这里只认自己的 id（19Q 之前手写 'self' 是探针 bug，会让闸门永远不生效）。
  I: { instance: { getThing: (id) => (String(id) === SELF_ID ? { type: 999 } : null) } },
  p: { THING_SELF: 999 },
  O: { getSkill: (id) => skillInfo[String(id)], getInstance: () => ({ updatePrioritySkill: () => {} }) },
  x: clock,
  M: { getData: () => ({ buffSkill: '' }) },
  E: { BuffData: 'BuffData' },
  C: { playerData: { autoSkillList: learned.map(Number) } },
};
const client = { buffSkillId: new Map() };
client.onBuffSkillUsed = compileFn(CLIENT_SRC, 'onBuffSkillUsed', clientDeps, client);
client.buffSkillCanUse = compileFn(CLIENT_SRC, 'buffSkillCanUse', clientDeps, client);

// ── 自动战斗循环：客户端真闸门决定放不放，CD 决定最早何时放 ──
const CD_MS = { 60002: 3000, 60003: 10000, 20005: 10000 };
const realOf = { 60002: '60002001', 60003: '60003001', 20005: '20005001' };
const casts = { 60002: [], 60003: [], 20005: [] };
const nextAt = { 60002: 0, 60003: 0, 20005: 0 };
const buffFrames = [];
let lastSeen = frames.length;

const castSkill = (realId) => send(111, {
  skillId: realId, attackSpeed: 3, selfX: 8850, selfY: 570,
  releaseX: 8850, releaseY: 570, targetX: 8850, targetY: 570, dir: 6,
  mapId: String(me.mapId ?? 'm1001'), targetId: me.id, targetList: [me.id],
  startSing: -1, castingTime: 0,
});

const t0 = Date.now();
while (Date.now() - t0 < WINDOW_MS) {
  // 收帧：S2C_112 喂客户端真 JS（这就是真机 NetClient 干的事）。
  for (; lastSeen < frames.length; lastSeen += 1) {
    const f = frames[lastSeen];
    if (f.id !== 112) continue;
    clock.svrCurTime = f.t;
    buffFrames.push({ t: f.t, buffs: f.d.buffs ?? [] });
    client.onBuffSkillUsed(f.d);
  }
  const now = Date.now();
  clock.svrCurTime = now;
  for (const base of ['60002', '60003', '20005']) {
    if (now < nextAt[base]) continue;
    // 客户端 getAutoUseSkillId 的第一道闸门就是它。
    if (!client.buffSkillCanUse(Number(base))) continue;
    castSkill(realOf[base]);
    casts[base].push(now);
    nextAt[base] = now + (CD_MS[base] ?? 3000);
  }
  await sleep(120);
}

const gaps = (arr) => { const g = []; for (let i = 1; i < arr.length; i += 1) g.push(arr[i] - arr[i - 1]); return g; };
const median = (arr) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

const fmt = (arr) => arr.map((t) => new Date(t).toISOString().slice(11, 23)).join(' ');

for (const [base, realId] of [['60002', '60002001'], ['60003', '60003001']]) {
  const list = casts[base];
  const g = gaps(list);
  const med = median(g);
  const bf = buffFrames.filter((f) => (f.buffs ?? []).some((b) => String(b.skillUUID ?? '') === realId && b.type !== 1));
  const rm = buffFrames.filter((f) => (f.buffs ?? []).some((b) => String(b.skillUUID ?? '') === realId && b.type === 1));
  ck(realId + ' 收到 add 帧（S2C_112）', bf.length > 0, 'add=' + bf.length);
  const b0 = bf[0]?.buffs?.find((b) => String(b.skillUUID ?? '') === realId);
  ck(realId + ' 帧字段对齐官服：skillId=' + base + ' / letfTime=120100',
    b0 && String(b0.skillId) === base && String(b0.letfTime) === '120100',
    b0 ? JSON.stringify({ skillId: b0.skillId, skillUUID: b0.skillUUID, letfTime: b0.letfTime, tId: b0.tId, type: b0.type }) : 'none');
  ck(realId + ' 重放间隔中位 ≥ 110s（19Q 之前是 CD：3s / 10s）',
    med !== null && med >= 110000, 'casts=' + list.length + ' gaps=' + g.join('/') + ' median=' + med);
  ck(realId + ' 3 分钟内释放次数 ≤ 2（按 buff 时长重放，不是按 CD）',
    list.length <= 2, 'n=' + list.length + ' at ' + fmt(list));
  ck(realId + ' 到期补发 type=1 移除帧', rm.length > 0, 'remove=' + rm.length);
}

// 对照组：官方已登记技能 20005001（BuffData.skillId=20005）行为不变。
{
  const realId = '20005001';
  const bf = buffFrames.filter((f) => (f.buffs ?? []).some((b) => String(b.skillUUID ?? '') === realId && b.type !== 1));
  ck('对照 20005001 仍出 buff 帧（不回归）', bf.length > 0, 'add=' + bf.length);
  const b0 = bf[0]?.buffs?.find((b) => String(b.skillUUID ?? '') === realId);
  ck('对照 20005001 帧形 skillId=20005 / letfTime=120100（与官服 20261124-s1 #1 一致）',
    b0 && String(b0.skillId) === '20005' && String(b0.letfTime) === '120100',
    b0 ? JSON.stringify({ skillId: b0.skillId, skillUUID: b0.skillUUID, letfTime: b0.letfTime, tId: b0.tId }) : 'none');
}

// 原始 C2S_111 时间戳（报告要贴）。
console.log('=== C2S_111 原始时间戳（本探针发出） ===');
for (const base of ['60002', '60003', '20005']) {
  console.log('  ' + base + ' n=' + casts[base].length + '  ' + fmt(casts[base]));
}
console.log('=== S2C_112 帧 ===');
for (const f of buffFrames) {
  const s = (f.buffs ?? []).map((b) => [b.tId, b.type ?? 0, b.skillId, b.skillUUID, b.letfTime ?? '-'].join('/')).join(' | ');
  console.log('  ' + new Date(f.t).toISOString().slice(11, 23) + '  ' + s);
}

const pass = checks.filter((c) => c[1]).length;
const fail = checks.length - pass;
for (const [n, ok, extra] of checks) console.log((ok ? 'ok   ' : 'FAIL ') + n + (extra ? '  [' + extra + ']' : ''));
console.log(fail === 0 ? 'B19Q_BUFFSKILL_GREEN pass=' + pass + ' fail=0' : 'B19Q_BUFFSKILL_FAIL pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
