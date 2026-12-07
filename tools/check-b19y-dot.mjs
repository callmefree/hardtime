#!/usr/bin/env node
/**
 * r381 Batch 19Y 端到端门禁：分解「获得面板」S2C_32 + 圣焰 60004x 的周期伤害。
 *
 * 依据 /workspace/.tmp/19u/report.md（Muse 已亲核 trappush.ts:10「本轮不做周期性伤害结算」）。
 *
 * 判据（全绿打印 B19Y_GREEN）：
 *   A 分解：C2S_59 之后必须紧跟一帧 S2C_32，items 与 EquipsData.decompose 列算出的材料逐条相等；
 *     该帧的 wire hex 必须与官服 20261123-1902 seq 4993 同形（只含 items，无 weidu/槽位零值）。
 *   B 圣焰：放 60004001 后 3 秒内必须有 3 帧带 actors 的周期伤害 S2C_111（19U 现场是 1 帧），
 *     每帧的 hurt 单调对应怪物掉血，且三帧的原始时间戳间隔 ≈1000ms。
 *
 * 用法（见 tools/run-b19y-dot.sh：自动备 world 副本、起隔离服、跑完停服）：
 *   PORT=9372 node tools/check-b19y-dot.mjs
 */
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9372);
const ACC = process.env.ACC ?? 'test1';
const ROLE = process.env.ROLE ?? 'pmwfpcy8646b';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const T = (mid, dir) => { const n = msgmap[dir]?.[String(mid)]; return n ? root.lookupType(n) : null; };

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, String(extra)]);

const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
const frames = [];
let uuid = 1;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  if (b.length < 14) return;
  const id = b.readUInt16LE(6);
  const body = b.subarray(14);
  const t = T(id, 'resp');
  let d = null;
  if (t && body.length) { try { d = t.toObject(t.decode(body), { longs: Number, defaults: false }); } catch { /* 断言用 */ } }
  frames.push({ t: Date.now(), id, d, hex: body.toString('hex') });
});
const send = (mid, o) => {
  const t = T(mid, 'req');
  const body = t && o ? Buffer.from(t.encode(t.fromObject(o)).finish()) : Buffer.alloc(0);
  const f = Buffer.alloc(8 + body.length);
  f.writeInt16LE(body.length + 6, 0); f.writeInt16LE(3, 2); f.writeInt16LE(mid, 4);
  f.writeInt16LE((uuid = (uuid + 1) & 0xffff), 6); body.copy(f, 8); ws.send(f);
};

await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
send(1, { accId: ACC });
// 登录回包大小随角色数变化（1.2KB 左右），等帧到齐再取，不要用固定 sleep 赌。
for (let i = 0; i < 40 && !frames.some((f) => f.id === 1); i++) await sleep(150);
await sleep(300);
const me = (frames.filter((f) => f.id === 1).pop()?.d?.players ?? [])[0];
if (!me) { console.log('B19Y_FAIL pass=0 fail=1 (no player)'); process.exit(1); }
send(3, { str: ROLE });
await sleep(1200);
ck('登录并拿到角色', !!me, 'id=' + me.id + ' lv=' + me.lv);

/* ══════════════ A. 分解：S2C_32 ══════════════ */
// 先把两件可分解装备塞进背包（GM item 给的是真实入包路径），再走真实 C2S_66 预览 + C2S_59 分解。
send(9, { str: 'addItem,F01000001,2' });
await sleep(400);
send(9, { str: 'addItem,F01000007,2' });
await sleep(400);

// 从最新一份 S2C_4 背包快照里挑出这两类装备的 uuid（GM 入包后背包帧会刷）。
const pickUuids = () => {
  const out = [];
  for (const f of frames) {
    if (f.id !== 4 && f.id !== 10) continue;
    const rows = [...(f.d?.items ?? []), ...(f.d?.addList ?? []), ...(f.d?.uptList ?? [])];
    for (const it of rows) {
      const tid = String(it.tempId ?? '');
      // bag 4 = 装备背包（currIndexX 是袋位号）
      if ((tid === 'F01000001' || tid === 'F01000007') && Number(it.currIndexX ?? 4) === 4) out.push(String(it.uuid ?? ''));
    }
  }
  return [...new Set(out)].slice(0, 2);
};
let uuids = pickUuids();
if (uuids.length < 2) {
  // 背包帧没带出来就退一步：直接问服务端要一次背包（C2S_4 全量）。
  for (let i = 0; i < 4 && uuids.length < 2; i++) {
    send(4, { it: 4 });
    await sleep(400);
    uuids = pickUuids();
  }
}
ck('夹具：背包里至少两件可分解装备', uuids.length >= 2, 'uuids=' + uuids.join(','));

const before59 = frames.length;
send(66, { items: uuids });
await sleep(400);
const f66 = frames.slice(before59).find((f) => f.id === 66);
ck('C2S_66 预览回包（材料清单）', !!f66 && (f66.d?.list ?? []).length >= 1, JSON.stringify(f66?.d?.list ?? []));
const previewMats = (f66?.d?.list ?? []).map((x) => [String(x.strValue), Number(x.intValue)]);

const before = frames.length;
send(59, { items: uuids });
await sleep(1200);
const got32 = frames.slice(before).filter((f) => f.id === 32);
ck('A 分解后下发 S2C_32 获得面板（19U 现场 0 帧）', got32.length === 1, 'n=' + got32.length);
const panel = got32[0]?.d ?? {};
ck('A 面板 items 与 66 预览的材料清单逐条相等',
  JSON.stringify((panel.items ?? []).map((x) => [String(x.tempId), Number(x.count)])) === JSON.stringify(previewMats),
  'panel=' + JSON.stringify(panel.items ?? []) + ' preview=' + JSON.stringify(previewMats));
ck('A 面板每行只写 tempId/count（官服 28 字节帧形状）',
  (panel.items ?? []).every((x) => Object.keys(x).sort().join(',') === 'count,tempId'),
  JSON.stringify((panel.items ?? []).map((x) => Object.keys(x).sort().join(','))));
// 官服同形：12<len>0a<len>tempId18<count> 逐段；这里用「不含 0800/1200/2800/3000/4800/5000/7001/7800/800101」判负向。
ck('A 面板 wire 里没有 weidu/uuid/槽位零值（与官服 hex 同形）',
  !!got32[0] && !/080012|1200|2800|3000|4800|5000|7001|7800|800101/.test(got32[0].hex.slice(0, 8) + got32[0].hex.slice(8)),
  got32[0]?.hex ?? '');
ck('A 仍推 S2C_10 delList（不回退既有修复）',
  frames.slice(before).some((f) => f.id === 10 && (f.d?.delList ?? []).length > 0));

/* ══════════════ B. 圣焰周期伤害 ══════════════ */
// 进 m1003 拿 AOI 怪，站到怪身边再放圣焰（T2 自身周围型，技能点 = releaseX/Y）。
send(201, { strValue: 'm1003', intValue: 85, intValue2: 27 });
await sleep(2600);
const mons = new Map();
for (const f of frames.filter((x) => x.id === 17)) {
  for (const m of f.d?.monsterMsgList ?? []) if (m?.id != null && !mons.has(m.id)) mons.set(m.id, m);
}
const target = [...mons.values()].find((m) => String(m.tId) === 'Mb1003001') ?? [...mons.values()][0];
ck('B 进图后有可见怪', !!target, target ? target.id + '@' + target.x + ',' + target.y : 'none');

if (target) {
  // 站到怪脚下 1 格内，确保 2.5 格半径能覆盖它
  send(13, { mapId: 'm1003', points: [{ x: target.x, y: target.y }] });
  await sleep(300);
  const beforeDot = frames.length;
  // r383 20C：真机 C2S_111 的 selfX/releaseX/targetX 是**像素**（client SkillNetworkManager.doRequestSkill：selfX:m.x, selfY:-m.y），
  //   格心像素 = (cell+0.5)*60、Y 取正。19Y 这里误发格坐标，探针与服务端同错 ⇒ 自洽全绿，线上却恒 hit=0。
  const cpx = (c) => Math.round((c + 0.5) * 60);
  const selfPx = { x: cpx(target.x - 1), y: cpx(target.y) }; // 站在怪左侧 1 格（≈v01 实测 7890 vs 7830 的相邻站位）
  const tgtPx = { x: cpx(target.x), y: cpx(target.y) };
  send(111, {
    skillId: '60004001', mapId: 'm1003', dir: 6,
    selfX: selfPx.x, selfY: selfPx.y, releaseX: selfPx.x, releaseY: selfPx.y,
    targetX: tgtPx.x, targetY: tgtPx.y, targetId: target.id, targetList: [target.id], startSing: -1,
  });
  // 窗口 4.2s：覆盖「每秒 1 跳 × 3 秒」+ 抖动
  await sleep(4200);
  const win = frames.slice(beforeDot);
  const trap31 = win.filter((f) => f.id === 31);
  ck('B 陷阱实体帧 S2C_31 仍发（不回归）', trap31.length >= 1, 'n=' + trap31.length);
  const row31 = trap31[0]?.d?.trapList?.[0];
  ck('B S2C_31 x/y 是逻辑格（ThingTrap.init → setLogicPos；像素值会画到地图外）',
    !!row31 && Number(row31.x) === target.x - 1 && Number(row31.y) === target.y, 'row=' + JSON.stringify(row31 && { x: row31.x, y: row31.y, id: row31.id }) + ' want=' + (target.x - 1) + ',' + target.y);
  // 周期伤害帧 = S2C_111 且 actors 里含非玩家目标
  const dots = win.filter((f) => f.id === 111 && (f.d?.actors ?? []).some((a) => String(a.id) !== String(me.id)));
  // 周期跳 = 与上一帧间隔 >=800ms 的那些（首帧可能是施法瞬间的直伤，间隔只有几十 ms）
  const tickFrames = dots.filter((f, i) => i === 0 || f.t - dots[i - 1].t >= 800);
  ck('B 3 秒内出现 3 帧周期伤害 S2C_111（19U 现场只有施法瞬间 1 帧）', tickFrames.length >= 3, 'n=' + tickFrames.length + ' all=' + dots.length);
  const allHurt = tickFrames.flatMap((f) => (f.d?.actors ?? []).filter((a) => String(a.id) !== String(me.id)).map((a) => Number(a.hurt)));
  ck('B 每跳都有正伤害（客户端按 hurt 飘字）', allHurt.length >= 3 && allHurt.every((h) => h >= 1), 'hurts=' + allHurt.join(','));
  const hpSeq = dots.map((f) => (f.d?.actors ?? []).filter((a) => String(a.id) !== String(me.id)).map((a) => Number(a.curHp)).join('/'));
  // 首帧可能是「施法瞬间主目标那一下」（19U §B.3 的 +80ms 帧），之后才是每秒一跳。
  // 判据只看**最后 3 帧**（= 3 秒 DoT）的 curHp 是否严格递减 —— 重复帧会让它相等。
  const tail = hpSeq.slice(-3);
  ck('B 三跳的 curHp 严格递减（真扣血，不是重复帧）',
    tail.length === 3 && tail.every((s, i) => i === 0 || Number(s.split('/')[0]) < Number(tail[i - 1].split('/')[0])),
    hpSeq.join(' -> '));
  const gaps = [];
  for (let i = 1; i < tickFrames.length; i++) gaps.push(tickFrames[i].t - tickFrames[i - 1].t);
  ck('B 跳间隔 ≈1000ms（desc1「每秒」，inferred）',
    gaps.length >= 2 && gaps.every((g) => g >= 800 && g <= 1400), 'gaps=' + gaps.join(','));
  ck('B 周期帧 skillId = 60004001', tickFrames.every((f) => String(f.d?.skillId ?? '') === '60004001'), tickFrames.map((f) => f.d?.skillId).join(','));

  console.log('=== B 原始周期伤害帧时间戳（S2C_111，含施法瞬间那帧） ===');
  for (const f of dots) {
    const a = (f.d?.actors ?? []).find((x) => String(x.id) !== String(me.id)) ?? {};
    console.log('  ' + new Date(f.t).toISOString().slice(11, 23) + 'Z'
      + '  id=' + f.id + ' skill=' + f.d?.skillId + ' actor=' + a.id + ' hurt=' + a.hurt + ' curHp=' + a.curHp);
  }
  console.log('=== B 原始 hex（首帧） ===');
  console.log('  ' + (dots[0]?.hex ?? '(none)'));
}


/* ══════════════ C. 副本图 f1001：周期伤害吃的是同一张场景怪物实体表 ══════════════ */
// v01 实玩 17:09:26 的圣焰就是在 f1001（副本）放的（日志 SPAWN f1001 3 monsters）。
// 这里只验「判距用 ctx.monsters（scene.monsters）这张表在两图都成立」：不带主目标施法（避免施法直伤秒掉怪），
// 让周期跳自己去选目标。
const baseD = frames.length; // 只认进副本之后的 S2C_17（前面还留着野外的 78 条怪）
send(201, { strValue: 'f1001', intValue: 104, intValue2: 19 });
await sleep(2800);
const monsD = new Map();
for (const f of frames.slice(baseD).filter((x) => x.id === 17)) {
  for (const m of f.d?.monsterMsgList ?? []) if (m?.id != null && !monsD.has(m.id)) monsD.set(m.id, m);
}
const td = [...monsD.values()][0];
ck('C 副本 f1001 进图后有可见怪（ctx.monsters 与野外同一张表）', !!td, td ? td.id + '@' + td.x + ',' + td.y + ' n=' + monsD.size : 'none');
if (td) {
  const cpxD = (c) => Math.round((c + 0.5) * 60);
  send(13, { mapId: 'f1001', points: [{ x: td.x, y: td.y }] });
  await sleep(300);
  const beforeD = frames.length;
  send(111, {
    skillId: '60004001', mapId: 'f1001', dir: 2,
    selfX: cpxD(td.x), selfY: cpxD(td.y), releaseX: cpxD(td.x), releaseY: cpxD(td.y),
    targetX: cpxD(td.x + 1), targetY: cpxD(td.y), startSing: -1,
  });
  await sleep(4300);
  const winD = frames.slice(beforeD);
  const trapD = winD.filter((f) => f.id === 31);
  const rowD = trapD[0]?.d?.trapList?.[0];
  ck('C 副本 S2C_31 x/y = 逻辑格', !!rowD && Number(rowD.x) === td.x && Number(rowD.y) === td.y,
    'row=' + JSON.stringify(rowD && { x: rowD.x, y: rowD.y }) + ' want=' + td.x + ',' + td.y);
  // 只认「skillId=60004001 且 actors 里有这只怪」的帧（同窗口还有怪物普攻我方的 S2C_111，不能算）
  const tickD = winD.filter((f) => f.id === 111 && String(f.d?.skillId ?? '') === '60004001'
    && (f.d?.actors ?? []).some((a) => String(a.id) === td.id));
  const hurtsD = tickD.flatMap((f) => (f.d?.actors ?? []).filter((a) => String(a.id) === td.id).map((a) => Number(a.hurt)));
  ck('C 副本内每跳真命中（周期跳自己选目标）', tickD.length >= 3 && hurtsD.length >= 3 && hurtsD.every((h) => h >= 1),
    'ticks=' + tickD.length + ' hurts=' + hurtsD.join(','));
  console.log('=== C 副本 f1001 原始命中帧 ===');
  for (const f of tickD) {
    const a = (f.d?.actors ?? []).map((x) => x.id + ':hurt=' + x.hurt + ',curHp=' + x.curHp).join(' ');
    console.log('  ' + new Date(f.t).toISOString().slice(11, 23) + 'Z  skill=' + f.d?.skillId + ' ' + a);
  }
}

const pass = checks.filter((c) => c[1]).length;
const fail = checks.length - pass;
for (const [n, ok, extra] of checks) console.log((ok ? 'ok   ' : 'FAIL ') + n + (extra ? '  [' + extra + ']' : ''));
console.log(fail === 0 ? 'B19Y_GREEN pass=' + pass + ' fail=0' : 'B19Y_FAIL pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
