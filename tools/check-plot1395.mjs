// tools/check-plot1395.mjs - 第 260 轮：主线剧情战斗（jq1001 诺克蒂丝 / S2C_1395 血线对白）
// 用法：
//   node tools/check-plot1395.mjs --unit          纯逻辑单测 server/src/modules/shared/task/plot.ts（不起服务）
//   PORT=9100 node tools/check-plot1395.mjs       端到端（HOT 9100，world 默认 server/data/world.json）
//
// 为什么有这个模块（第 259 轮取证，见 /workspace/.tmp/r259/story-1395.md）：
//   ROADMAP 长期写「1395 缺主线对白表 ⇒ 条件在仓库外」，实测不成立：
//   - server/data/config/PoltData.txt 有 18 行主线对白（id 10000–10017，含立绘/文案/音效/时长）；
//   - server/data/config/PoltConstantData.txt 有血线→对白映射（0.6/0.4/0.2 → 10009/10010/10011）；
//   - 客户端 PlotMainUI.showFightDialogue2(str) 只认 10009/10010/10011 三个字符串，其余静默丢弃；
//   - 真正的第一道门是 S2C_3.lookPlot（gamepb.proto:75 int32 lookPlot = 19）—— 服务端从未下发过该字段，
//     客户端 LoadingUI/MainManager 判 lookPlot != 1 才进 PlotMainUI ⇒ 剧情 UI 永不打开。
//   本轮接线：S2C_3 补 lookPlot、jq1001 刷剧本 BOSS、扣血点按血线推 1395、BOSS 死推 1392、C2S_1393/1394 回 ack。
//
// 口径（R5/R7）：BOSS id 与落点取官方配置（FubenConfig.boss / MapConfig.inPoints），
//   落点 +y 偏移是本地设计值（仓库里没有 jq1001 的官方刷怪点，TuiJianGuaJiData/MonsterPointData/FubenBossConfig 都无该图）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const F = UNIT ? await import('../server/src/modules/shared/task/plot.ts') : null;
const BT = String.fromCharCode(96);
const TBL = (name) =>
  readFileSync('server/data/config/' + name, 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '')
    .slice(2).map((l) => l.split(BT));
/** 客户端 PlotMainUI.showFightDialogue2 认的对白 id（其余由客户端本地 showFightDialogue 渲染）。 */
const CLIENT_IDS = ['10009', '10010', '10011'];
const MAP = 'jq1001';
const BOSS = 'Xs_Bs000001';

if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  // ---- 1. 血线阶梯：必须与 PoltConstantData.txt 逐行一致 ----
  const raw = TBL('PoltConstantData.txt');
  const steps = F.plotSteps();
  ck('plotSteps() 6 档血线', steps.length === 6);
  ck('血线降序且都在 (0,1)', steps.every((s, i) => s.blood > 0 && s.blood < 1 && (i === 0 || steps[i - 1].blood > s.blood)));
  ck('血线序列 == 0.99/0.9/0.8/0.6/0.4/0.2', steps.map((s) => s.blood).join(',') === '0.99,0.9,0.8,0.6,0.4,0.2');
  ck('血线与表内 blood 列逐条一致',
    steps.every((s) => raw.some((r) => Number(r[1]) === s.blood)));
  ck('0.6 档对白 == 10009', (steps.find((s) => s.blood === 0.6)?.dialogues ?? []).join(',') === '10009');
  ck('0.4 档对白 == 10010', (steps.find((s) => s.blood === 0.4)?.dialogues ?? []).join(',') === '10010');
  ck('0.2 档对白 == 10011;10012（拆成两条）', (steps.find((s) => s.blood === 0.2)?.dialogues ?? []).join(',') === '10011,10012');
  ck('三档战斗对白都带剧情技能 28501001/28502001/28503001',
    ['0.6', '0.4', '0.2'].map((b) => steps.find((s) => String(s.blood) === b)?.skill).join(',') === '28501001,28502001,28503001');
  ck('0.99/0.9/0.8 三档无技能（客户端本地渲染，不归战斗端）',
    steps.filter((s) => s.blood >= 0.8).every((s) => s.skill === ''));
  ck('plotLines 有缓存（两次调用同一数组）', F.plotLines() === F.plotLines());

  // ---- 2. 跨线判定：左开右闭，保证「同一血线只推一次」 ----
  ck('plotCrossed(1,0.5) == 10015,10016,10017,10009', F.plotCrossed(1, 0.5).join(',') === '10015,10016,10017,10009');
  ck('plotCrossed(0.6,0.6) 为空（边界不重复推）', F.plotCrossed(0.6, 0.6).length === 0);
  ck('plotCrossed(0.61,0.6) == 10009（右闭）', F.plotCrossed(0.61, 0.6).join(',') === '10009');
  ck('plotCrossed(0.59,0.4) == 10010', F.plotCrossed(0.59, 0.4).join(',') === '10010');
  ck('plotCrossed(0.39,0.2) == 10011,10012', F.plotCrossed(0.39, 0.2).join(',') === '10011,10012');
  ck('plotCrossed(1,1.2) 为空（血量回升不重推）', F.plotCrossed(1, 1.2).length === 0);
  // 0.99/0.9/0.8 三档也是真实血线（客户端用本地 showFightDialogue 渲染 10015–10017），所以跨线时也会被算进来
  ck('plotCrossedFromFull(0.3) == 10015,10016,10017,10009,10010', F.plotCrossedFromFull(0.3).join(',') === '10015,10016,10017,10009,10010');
  ck('plotCrossedFromFull(0.15) 再补 10011,10012',
    F.plotCrossedFromFull(0.15).join(',') === '10015,10016,10017,10009,10010,10011,10012');
  ck('服务端实际下发的三条 == 0.6/0.4/0.2 三档（前三条被客户端过滤）',
    F.plotCrossedFromFull(0.15).filter((id) => ['10009', '10010', '10011'].includes(id)).join(',') === '10009,10010,10011');
  ck('从满血掉到 0 时客户端认的三条恰好都在场',
    CLIENT_IDS.every((id) => F.plotCrossedFromFull(0).includes(id)));
  ck('服务端只推客户端认的三条（过滤后 == 10009,10010,10011）',
    F.plotCrossedFromFull(0).filter((id) => CLIENT_IDS.includes(id)).join(',') === '10009,10010,10011');

  // ---- 3. 剧本 BOSS / 落点：官方数据 + 唯一自设计项（y 偏移） ----
  ck('plotBossOf(jq1001) == Xs_Bs000001', F.plotBossOf(MAP) === BOSS);
  ck('plotBossOf 未知图 → 空串', F.plotBossOf('m1001') === '');
  ck('plotInPoint(jq1001) == (88,43)', F.plotInPoint(MAP)?.x === 88 && F.plotInPoint(MAP)?.y === 43);
  ck('plotInPoint 未知图 → null', F.plotInPoint('zzz') === null);
  ck('plotInPoint 普通图也有官方落点（m1001 非空）', Number.isFinite(F.plotInPoint('m1001')?.x));
  const sp = F.plotSpawns(MAP);
  ck('plotSpawns(jq1001) 只放 1 只剧本 BOSS',
    sp.length === 1 && sp[0].tId === BOSS);
  ck('落点 == inPoints + (0,' + F.PLOT_BOSS_OFFSET_Y + ')（本地设计值）',
    sp[0]?.x === 88 && sp[0]?.y === 43 + F.PLOT_BOSS_OFFSET_Y);
  ck('BOSS 不重生（respawnSec=0，剧情只打一次）', sp[0]?.respawnSec === 0);
  ck('plotSpawns 非剧本图 → 空数组', F.plotSpawns('m1001').length === 0 && F.plotSpawns('f1001').length === 0);

  // ---- 4. 与其它表的交叉一致性（防表漂移） ----
  const mapIds = new Set(TBL('MapConfig.txt').map((r) => r[0]));
  const fubenRows = new Map(TBL('FubenConfig.txt').map((r) => [r[0], r]));
  const monRows = new Map(TBL('MonsterData.txt').map((r) => [r[0], r]));
  const poltIds = new Set(TBL('PoltData.txt').map((r) => r[0]));
  ck('jq1001 在 MapConfig（209 进得去）', mapIds.has(MAP));
  ck('jq1001 在 FubenConfig 且 boss 列就是剧本 BOSS',
    String(fubenRows.get(MAP)?.[8] ?? '') === BOSS);
  ck('剧本 BOSS 在 MonsterData 且 maxHP > 0', Number(monRows.get(BOSS)?.[10] ?? 0) > 0);
  ck('PoltData 有 18 行主线对白（id 10000–10017）',
    poltIds.size === 18 && [...Array(18).keys()].every((i) => poltIds.has(String(10000 + i))));
  ck('plotSteps 引用的对白 id 全部能在 PoltData 查到',
    steps.every((s) => s.dialogues.every((id) => poltIds.has(id))));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS plot1395-unit' : 'FAIL plot1395-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ============================ 端到端 ============================
const DIR = (process.env.PROBE_DIR ?? 'proto/hot').replace(/\/?$/, '/');
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9100);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const T = (mid, dir) => {
  const name = msgmap[dir]?.[String(mid)];
  return name ? root.lookupType(name) : null;
};
const types = { req: {}, resp: {} };
const typeOf = (mid, dir) => (types[dir][mid] ??= T(mid, dir));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  body.copy(b, 8); return b;
};
const enc = (mid, obj) => { const t = typeOf(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(obj)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = typeOf(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };

// 表能力探测：OLD 表（proto/gamepb.proto，老客户端）既没有 ShowPlayerResp.lookPlot 字段，
// 也没有 1391–1395 的任何消息类型（msgmap 里连 resp 名都没有）⇒ 老客户端看不到剧情协议。
// 这类环境下只验「服务端行为」（进图/刷怪/击杀/1393 ack），剧情链路断言仅在具备该字段的表上跑，
// 避免把「表里没这个字段」误判成服务端回归。
const HAS_LOOKPLOT = (() => {
  try { const t = typeOf(3, 'resp'); return !!(t && t.fields && t.fields.lookPlot); } catch { return false; }
})();
// 1393/1394 是「客户端发了但表里没有」的号（没有 req 也没有 resp 类型，只能空载荷 ack），
// 所以剧情可用性只看 1395 有没有响应类型。
const HAS_PLOT_MSG = !!msgmap.resp?.['1395'];
console.log('probe: 表=' + DIR + ' lookPlot=' + HAS_LOOKPLOT + ' plotMsg=' + HAS_PLOT_MSG);

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
  const st = { tag, ws, opened: null, uuid: 1, resps: [] };
  st.opened = new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  ws.on('message', (raw) => {
    const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (b.length < 14) return;
    st.resps.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), body: b.subarray(14), at: Date.now() });
  });
  st.send = async (mid, obj, waitMs = 1500) => {
    const before = st.resps.length; const want = typeOf(mid, 'resp') ? mid : -1;
    st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {})));
    const t0 = Date.now();
    while (Date.now() - t0 < waitMs) {
      await sleep(25);
      const fresh = st.resps.slice(before);
      if (!fresh.length) continue;
      if (want < 0) return null;
      const hit = fresh.find((r) => r.id === want);
      if (hit) return { ...hit, d: dec(want, hit.body) };
    }
    return null;
  };
  st.fire = (mid, obj) => { st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {}))); };
  st.lastOf = (mid) => {
    const r = [...st.resps].reverse().find((x) => x.id === mid);
    return r ? { ...r, d: dec(mid, r.body) } : null;
  };
  st.allOf = (mid) => st.resps.filter((x) => x.id === mid);
  st.close = () => ws.close();
  return st;
}

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const me = world.players.find((x) => x.accountId === 'test1') ?? world.players[0];
if (!me) { console.log('FAIL plot1395-e2e (world 里没有玩家)'); process.exit(1); }

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);

const login = async (c) => { await c.opened; await c.send(1, { accId: me.accountId }); await c.send(3, { str: me.id }); };
const gm = async (c, cmd) => { c.fire(9, { str: cmd }); await sleep(320); };

const A = client('A');
await login(A);
// 血线台账/剧情标记可能被上一轮探针改过 ⇒ 先归一（plotReset = plotDone 0 + 清本连接血线）。
await gm(A, 'plotReset');
A.resps.length = 0;
await A.send(3, { str: me.id }, 1200);
const s3a = A.lastOf(3);
if (HAS_LOOKPLOT) ck('登录 S2C_3.lookPlot == 1（客户端因此进 PlotMainUI）', Number(s3a?.d?.lookPlot) === 1);
else console.log('  skip 该表无 lookPlot 字段（老客户端）：不判 S2C_3');

// ---- 0. 跨图寻路：客户端 showSecondStage 在**主城**就发 C2S_319{str:'Xs_Bs000001'}，
//    拿到 it1/it2 才 startAutoMoveToMap('jq1001',it1,it2)；服务端若回主城坐标玩家走不到剧情图。
A.resps.length = 0;
await A.send(319, { str: BOSS }, 1200);
const p319 = A.lastOf(319);
ck('主城发 319{' + BOSS + '} → 回剧本图落点 (88,' + (43 + 4) + ')（跨图寻路兜底）',
  Number(p319?.d?.it1) === 88 && Number(p319?.d?.it2) === 43 + 4);

// ---- 1. 进剧本图：刷出唯一剧本 BOSS ----
A.resps.length = 0;
const frames = [];
A.ws.on('message', (raw) => {
  const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  if (b.length < 14) return;
  const id = b.readUInt16LE(6);
  if (id === 17 || id === 201 || id === 202 || id === 1395 || id === 1392) frames.push({ id, body: b.subarray(14) });
});
await A.send(209, { str: MAP });
await sleep(2600); // spawnForMap 在进图后 1600ms 触发
const m201 = frames.filter((f) => f.id === 201).map((f) => dec(201, f.body)).pop();
ck('209 进 ' + MAP + ' → S2C_201 mapId 正确', m201?.mapId === MAP);
const spawns = frames.filter((f) => f.id === 17).map((f) => dec(17, f.body)).pop();
const mons = spawns?.monsterMsgList ?? [];
ck('进图后 S2C_17 刷出 1 只剧本 BOSS', mons.length === 1 && mons[0].tId === BOSS);
ck('BOSS 落点 == (88,' + (43 + 4) + ')（官方 inPoints + 本地偏移）',
  mons.some((m) => Number(m.x) === 88 && Number(m.y) === 47));
ck('BOSS 血量 == 90000（MonsterData 官方值）', Number(mons[0]?.maxHp) === 90000);

// ---- 2. 真打：逐轮点名，按血线检查 1395 推送 ----
const alive = { id: mons[0]?.id, hp: Number(mons[0]?.curHp) || 90000 };
const seq = [];
let rounds = 0;
const t0 = Date.now();
let sawDeath = false;
while (alive.hp > 0 && rounds < 6000 && Date.now() - t0 < 90000) {
  rounds++;
  A.fire(111, { targetList: [alive.id], skillId: '10000001', mapId: MAP, attackSpeed: 0 });
  await sleep(6);
  const last = A.lastOf(111);
  for (const a of last?.d?.actors ?? []) if (a.id === alive.id) alive.hp = Number(a.curHp ?? 0);
  const push = frames.filter((f) => f.id === 1395).map((f) => dec(1395, f.body).str);
  seq.length = 0; seq.push(...push);
  // 玩家阵亡会让后续 111 全失效（jq1001 不在重生白名单里），提前判红而不是挂在超时上
  if (!sawDeath && A.lastOf(22)) { sawDeath = true; break; }
}
const killSec = Math.round((Date.now() - t0) / 1000);
ck('真打 ' + MAP + '：' + rounds + ' 轮 C2S_111 后 BOSS 死亡（' + killSec + 's，玩家存活=' + !sawDeath + '）', alive.hp <= 0 && !sawDeath);
await sleep(600);
if (HAS_PLOT_MSG) {
  ck('血线对白序列 == 10009,10010,10011（各一次、按血线顺序）', seq.join(',') === '10009,10010,10011');
  ck('血线对白不重复推（1395 帧数 == 3）', frames.filter((f) => f.id === 1395).length === 3);
  ck('BOSS 死亡后收到 S2C_1392（客户端 2 tick 后弹结局框）', frames.some((f) => f.id === 1392));
  ck('1392 只推一次', frames.filter((f) => f.id === 1392).length === 1);
} else {
  // 老表（proto/gamepb.proto）连 1395/1392 的消息类型都没有 ⇒ 服务端 encodePush 会走到
  // 「no message type for msgId」兜底并丢弃（日志 '!! encode push S2C_1395 failed' 可达），
  // 客户端一帧都收不到。这里断言的不是「剧情能播」（老客户端本来没有剧情 UI），而是
  // **兼容性回归面**：无类型的剧本推送被兜底丢弃，既不炸服务端、也不影响连接上其它 C2S。
  const n1395 = frames.filter((x) => x.id === 1395).length;
  const n1392 = frames.filter((x) => x.id === 1392).length;
  // 1395 带 str 载荷、又没有类型 ⇒ encode 失败被丢弃；1392 是空载荷帧（ctx.push(1392, null)）⇒ 仍然发得出去。
  ck('老表：带载荷的 1395 被 encode 兜底丢弃（0 帧），空载荷 1392 照发（1 帧），击杀流程跑完',
    n1395 === 0 && n1392 === 1 && alive.hp <= 0);
}

// ---- 2b. BOSS 重生后再杀一次：1392 去重（结局框不二次弹）、血线不回推 ----
const n1392a = frames.filter((f) => f.id === 1392).length;
const n1395a = frames.filter((f) => f.id === 1395).length;
await sleep(1400);
const spawn2 = frames.filter((f) => f.id === 17).map((f) => dec(17, f.body)).pop();
const reborn = (spawn2?.monsterMsgList ?? []).find((m) => String(m.tId) === BOSS && Number(m.curHp) > 0);
ck('BOSS 重生（respawnSec=0）后 S2C_17 再刷一只（id 与首只不同）', !!reborn && String(reborn.id) !== String(alive.id));
if (reborn) {
  const hp2 = { id: reborn.id, hp: Number(reborn.curHp) || 90000 };
  let rounds2 = 0;
  const t1 = Date.now();
  while (hp2.hp > 0 && rounds2 < 6000 && Date.now() - t1 < 60000) {
    rounds2++;
    A.fire(111, { targetList: [hp2.id], skillId: '10000001', mapId: MAP, attackSpeed: 0 });
    await sleep(6);
    for (const a2 of A.lastOf(111)?.d?.actors ?? []) if (a2.id === hp2.id) hp2.hp = Number(a2.curHp ?? 0);
  }
  await sleep(700);
  ck('二次击杀后 1392 仍只有 1 帧（结局框不重复弹）',
    frames.filter((f) => f.id === 1392).length === n1392a && n1392a === 1);
  ck('二次击杀不再回推血线对白（1395 帧数仍是 ' + n1395a + '）',
    frames.filter((f) => f.id === 1395).length === n1395a);
}

// ---- 3. C2S_1393 收尾：回 code 0，服务端记「已看完」 ----
A.resps.length = 0;
A.fire(1393, {});
await sleep(800);
const ack1393 = A.lastOf(1393);
ck('C2S_1393 回 code 0（客户端 plotOver 回调才继续）', !!ack1393 && Number(ack1393.code) === 0);
// 1394 是客户端「切自动战斗」误发 S2C id 的调用，必须也回 ack，否则客户端回调永挂
A.resps.length = 0;
A.fire(1394, {});
await sleep(700);
ck('C2S_1394 回 code 0', Number(A.lastOf(1394)?.code) === 0);

// ---- 4. 再登录：lookPlot 变 2，客户端不再进 PlotMainUI ----
const C = client('C');
await login(C);
await sleep(400);
if (HAS_LOOKPLOT) ck('看完后再登录 S2C_3.lookPlot == 2', Number(C.lastOf(3)?.d?.lookPlot) === 2);
else console.log('  skip 该表无 lookPlot 字段：不判「已看完」');
C.close();

// ---- 5. 回城 + 复位（不污染后续探针：world 里 plotDone 归 0） ----
A.fire(214, { str: MAP });
await sleep(600);
await gm(A, 'plotReset');
const D = client('D');
await login(D);
await sleep(400);
if (HAS_LOOKPLOT) ck('plotReset 后登录 lookPlot 回到 1（可重测）', Number(D.lastOf(3)?.d?.lookPlot) === 1);
else console.log('  skip 该表无 lookPlot 字段：不判复位');
D.close();

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS plot1395-e2e' : 'FAIL plot1395-e2e');
A.close();
process.exit(pass === checks.length ? 0 : 1);
