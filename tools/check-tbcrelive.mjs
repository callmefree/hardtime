// tools/check-tbcrelive.mjs - 第 261 轮：TBC 阵亡复活面板（1501/1502 活动副本、1791/1792 世界 Boss）
// 用法：
//   node tools/check-tbcrelive.mjs --unit        纯逻辑单测 server/src/tbcrelive.ts（不起服务）
//   PORT=9100 node tools/check-tbcrelive.mjs     端到端（HOT 9100，world 默认 server/data/world.json）
//
// 客户端取证（client-hot/NetClient.ts 的 netFun 表 + client-hot/TBCEveReliveDlg.ts）：
//   S2C_1501 → showDlg(TBCEveReliveDlg, {data:t, id:'tbceve'})；S2C_1791 → 同一面板 id:'worldboss'。
//   面板正文 = data.strValue2 + SCRIPTFANYI002004（" 击杀了你"）；id=='worldboss' 时多一行
//   SCRIPTFANYI002005（"本次造成伤害："）+ data.strValue3。
//   「离开」按钮 → LikeDaoYingMapManager.getFuBenDieExitMsgId：tbceve→C2S_1502，worldboss→C2S_1792。
//
// 口径（R5）：字段语义取官方 i18n 文案；触发地图是本地设计值·非官方还原 ——
//   活动副本三图取 TBCConstData.huodongfuben（第 259 轮已可玩），世界 Boss 图取 shiJieBossData.mapId。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const M = UNIT ? await import('../server/src/modules/tbc/tbcrelive.ts') : null;
const BT = String.fromCharCode(96);
const TBL = (name) =>
  readFileSync('server/data/config/' + name, 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '')
    .slice(2).map((l) => l.split(BT));
const EVENT_MAPS = ['S_f1019', 'S_f1020', 'S_f1021'];

if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  // ---- 1. 触发地图：世界 Boss 图取 shiJieBossData，活动副本取 TBCConstData ----------------
  const sj = TBL('shiJieBossData.txt')[0] ?? [];
  const sjMap = String(sj[8] ?? '').trim();
  ck('shiJieBossData.mapId 非空（' + sjMap + '）', sjMap !== '');
  ck('tbWorldBossMap() == shiJieBossData 第 9 列（同一真源）', M.tbWorldBossMap() === sjMap);
  ck('tbWorldBossMap() 有缓存（两次调用同一字符串）', M.tbWorldBossMap() === M.tbWorldBossMap());
  const tbc = new Map(TBL('TBCConstData.txt').map((r) => [String(r[0] ?? '').trim(), String(r[1] ?? '')]));
  ck('TBCConstData.huodongfuben == S_f1019,S_f1020,S_f1021',
    (tbc.get('huodongfuben') ?? '').split(',').map((x) => x.trim()).join(',') === EVENT_MAPS.join(','));
  ck('tbReliveKindOf(worldBossMap) == worldboss', M.tbReliveKindOf(sjMap) === 'worldboss');
  ck('tbReliveKindOf(S_f1019/20/21) 都是 tbceve',
    EVENT_MAPS.every((id) => M.tbReliveKindOf(id) === 'tbceve'));
  ck('普通图 m1001 → null（走通用 953 复活变强面板）', M.tbReliveKindOf('m1001') === null);
  ck('副本 f1001 → null', M.tbReliveKindOf('f1001') === null);
  ck('剧情图 jq1001 → null（客户端 1501 handler 自己也会跳过 jq1001）', M.tbReliveKindOf('jq1001') === null);
  ck('空串/undefined → null', M.tbReliveKindOf('') === null && M.tbReliveKindOf(undefined) === null);

  // ---- 2. 协议号映射：与客户端 getFuBenDieExitMsgId 逐条对齐 ---------------------------------
  ck('1501 下发 / 1502 离开（tbceve）',
    M.TB_RELIVE_IDS.tbceve.push === 1501 && M.TB_RELIVE_IDS.tbceve.exit === 1502);
  ck('1791 下发 / 1792 离开（worldboss）',
    M.TB_RELIVE_IDS.worldboss.push === 1791 && M.TB_RELIVE_IDS.worldboss.exit === 1792);

  // ---- 3. 包体：客户端只读 strValue2/strValue3 ---------------------------------------------
  const b1 = M.tbReliveBody(sjMap, '暗影刺客', 1234);
  ck('body.strValue1 == 地图 id（客户端不读，排障用）', b1.strValue1 === sjMap);
  ck('body.strValue2 == 击杀者名', b1.strValue2 === '暗影刺客');
  ck('body.strValue3 == 伤害字符串', b1.strValue3 === '1234');
  ck('击杀者名为空 → 兜底 "环境伤害"（客户端不能显示空白主角）',
    M.tbReliveBody('S_f1019', '', 5).strValue2 === '环境伤害');
  ck('伤害取整且负数夹 0',
    M.tbReliveBody('S_f1019', 'x', 7.6).strValue3 === '8' && M.tbReliveBody('S_f1019', 'x', -9).strValue3 === '0');

  // ---- 4. i18n 文案：客户端拼串用的就是这两行官方文案 ---------------------------------------
  const i18n = new Map(TBL('ScriptFanYiData.txt').map((r) => [String(r[0] ?? ''), r]));
  ck('SCRIPTFANYI002004 存在且文案含"击杀了你"',
    String(i18n.get('SCRIPTFANYI002004')?.[1] ?? '').includes('击杀了你'));
  ck('SCRIPTFANYI002005 存在且文案含"本次造成伤害"',
    String(i18n.get('SCRIPTFANYI002005')?.[1] ?? '').includes('本次造成伤害'));

  // ---- 5. 表能力：1501/1791 只在热更表；1502/1792 两表都没有类型（bodyless） -----------------
  const mmHot = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
  const mmOld = JSON.parse(readFileSync('proto/msgmap.json', 'utf8'));
  ck('热更表 resp 1501/1791 == Str3Msg', mmHot.resp['1501'] === 'Str3Msg' && mmHot.resp['1791'] === 'Str3Msg');
  ck('老表 req/resp 都没有 1501/1791（服务端必须 isHot() 门控）',
    !mmOld.resp['1501'] && !mmOld.resp['1791'] && !mmOld.req['1501'] && !mmOld.req['1791']);
  ck('两表都没有 1502/1792 的 req/resp（只能靠 201 带 uuid 回包）',
    [mmHot, mmOld].every((m) => !m.req['1502'] && !m.resp['1502'] && !m.req['1792'] && !m.resp['1792']));
  const protoHot = readFileSync('proto/hot/gamepb.proto', 'utf8');
  const s3 = protoHot.slice(protoHot.indexOf('message Str3Msg'));
  ck('Str3Msg 三个字段 == strValue1/2/3（客户端按名取值）',
    /string strValue1 = 1;/.test(s3.slice(0, 200)) && s3.slice(0, 200).includes('strValue2 = 2') && s3.slice(0, 200).includes('strValue3 = 3'));

  // ---- 6. 交叉一致性：地图/怪物表 ----------------
  const mapIds = new Set(TBL('MapConfig.txt').map((r) => r[0]));
  ck('世界 Boss 图在 MapConfig（209 进得去）', mapIds.has(sjMap));
  ck('三张活动图都在 MapConfig', EVENT_MAPS.every((id) => mapIds.has(id)));
  const mon = new Map(TBL('MonsterData.txt').map((r) => [r[0], r]));
  const fb = new Map(TBL('FubenConfig.txt').map((r) => [r[0], r]));
  // FubenConfig.boss 是分号分隔的多首领串（S_f1019 = 四个 S_Bs2021100x），逐个别名都要在 MonsterData。
  const bossIds = String(fb.get('S_f1019')?.[8] ?? '').split(';').map((x) => x.trim()).filter(Boolean);
  ck('S_f1019 的 FubenConfig.boss 四个首领都在 MonsterData（' + bossIds.join(',') + '）',
    bossIds.length === 4 && bossIds.every((id) => !!mon.get(id)));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS tbcrelive-unit' : 'FAIL tbcrelive-unit');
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
const T = (mid, dir) => { const name = msgmap[dir]?.[String(mid)]; return name ? root.lookupType(name) : null; };
const types = { req: {}, resp: {} };
const typeOf = (mid, dir) => (types[dir][mid] ??= T(mid, dir));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  body.copy(b, 8); return b;
};
const enc = (mid, obj) => { const t = typeOf(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(obj)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = typeOf(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };
// NetAttConst：net_currHp=24 / net_dead=5011（服务端 ATT 表同源）
const A_CURHP = 24, A_DEAD = 5011;
const attrIs = (mid, r, key, val) => (dec(mid, r.body).attrs ?? []).some((a) => Number(a.key) === key && String(a.value) === val);

// 表能力：1501/1791 只在热更表（proto/hot）；老表连 resp 名都没有 ⇒ 服务端 isHot() 门控后一律不下发。
const HAS_TB = !!msgmap.resp?.['1501'];
console.log('probe: 表=' + DIR + ' tbRelive=' + HAS_TB);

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
  st.lastOf = (mid) => { const r = [...st.resps].reverse().find((x) => x.id === mid); return r ? { ...r, d: dec(mid, r.body) } : null; };
  st.allOf = (mid) => st.resps.filter((x) => x.id === mid);
  st.close = () => ws.close();
  return st;
}

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const me = world.players.find((x) => x.accountId === 'test1') ?? world.players[0];
if (!me) { console.log('FAIL tbcrelive-e2e (world 里没有玩家)'); process.exit(1); }

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const login = async (c) => { await c.opened; await c.send(1, { accId: me.accountId }); await c.send(3, { str: me.id }); };
const gm = async (c, cmd) => { c.fire(9, { str: cmd }); await sleep(340); };

const monRows = new Map(TBL('MonsterData.txt').map((r) => [r[0], r]));
const MAP = EVENT_MAPS[0];

const A = client('A');
await login(A);

// ---- 1. 进活动副本：刷出官方首领 ----
A.resps.length = 0;
await A.send(209, { str: MAP });
await sleep(2800); // spawnForMap 在进图后 1600ms 触发
const m201a = A.lastOf(201);
ck('209 进 ' + MAP + ' → S2C_201 mapId 正确', m201a?.d?.mapId === MAP);
const mons = A.lastOf(17)?.d?.monsterMsgList ?? [];
ck('进图后 S2C_17 刷出官方首领（本图 ' + mons.length + ' 只）', mons.length > 0);

// ---- 2. 压低血量 + 挪到首领脚下 ⇒ 一次普攻即阵亡 ----------------------------------------
//    服务端怪物 AI 每 AI_TICK=2000ms 跑一次：索敌半径 aggroOf=2.5~5 格、出手判定 dist<=ATTACK_RANGE，
//    坐标真源是 ctx.px/ctx.py ⇒ 必须先用 GM tp 把**服务端**坐标挪过去（S2C_19 对 self 会 return，
//    客户端自身位置由 1502 退出时的 201 帧纠正）。
const first = mons[0];
const killerName = String(monRows.get(String(first?.tId))?.[1] ?? '');
A.resps.length = 0;
await gm(A, 'tp,' + Number(first?.x) + ',' + Number(first?.y));
await gm(A, 'hp,3');

const t1 = Date.now();
while (Date.now() - t1 < 26000) {
  await sleep(250);
  if (A.allOf(11).some((r) => attrIs(11, r, A_DEAD, '1'))) break;
}
const deadFrames = A.allOf(11).filter((r) => attrIs(11, r, A_DEAD, '1'));
// 11 与 1501 是两次独立下发：探针在 S2C_11(dead=1) 落地瞬间就 break，满载时 1501 仍可能在
// socket/事件队列里没到 ⇒ 这里做有界等待（语义不放松，只是把「立即读」换成「等到）。
// r285 全量验收曾因此假红 tbcrelive（单跑 11/11 全过）。
if (HAS_TB) {
  const w1 = Date.now();
  while (Date.now() - w1 < 2000 && A.allOf(1501).length === 0) await sleep(50);
} else {
  await sleep(300);
}
const n953 = A.allOf(953).length;
ck('首领真把玩家打死（S2C_11 dead=1）', deadFrames.length === 1);
if (HAS_TB) {
  const f = A.allOf(1501)[0];
  const d = f ? dec(1501, f.body) : {};
  ck('热更表：阵亡收到 S2C_1501（客户端据此弹 TBCEveReliveDlg）', !!f);
  ck('1501.strValue1 == 当前地图（' + d.strValue1 + '）', String(d.strValue1) === MAP);
  ck('1501.strValue2 == 击杀者名（' + d.strValue2 + '）', String(d.strValue2) === killerName && killerName !== '');
  ck('1501.strValue3 > 0（本次伤害，客户端拼接显示）', Number(d.strValue3) > 0);
  ck('同一窗口没有 S2C_953（两个复活面板互斥）', n953 === 0);
} else {
  ck('老表：不下发 S2C_1501（表里没有该消息类型）', A.allOf(1501).length === 0);
  ck('老表：活动图也不下发 S2C_953（isHot() 关闭时两个面板都不推）', n953 === 0);
}

// ---- 3. 离开（客户端点「离开」→ getFuBenDieExitMsgId('tbceve') = C2S_1502）---------------
//    1502/1792 两表都没有 req/resp ⇒ 只能靠 enterMapAt 的 S2C_201 带 uuid 回包。
A.resps.length = 0;
await A.send(1502, {});
await sleep(1600);
const m201b = A.lastOf(201);
ck('C2S_1502 → S2C_201 落到非活动图（' + String(m201b?.d?.mapId) + '）',
  !!m201b && String(m201b.d.mapId) !== MAP && !String(m201b.d.mapId).startsWith('S_'));
ck('复活已下发（S2C_11 dead=0）', A.allOf(11).some((r) => attrIs(11, r, A_DEAD, '0')));

// ---- 4. 1792：世界 Boss 面板的离开号，同一条 tbReliveExit 路径 ----------------------------
A.resps.length = 0;
await A.send(1792, {});
await sleep(1400);
ck('C2S_1792 → S2C_201（世界 Boss 面板离开号同样落到安全图）', !!A.lastOf(201));

A.close();

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS tbcrelive-e2e' : 'FAIL tbcrelive-e2e');
process.exit(pass === checks.length ? 0 : 1);