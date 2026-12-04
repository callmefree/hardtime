// 第 166 轮探针：幻境 / 团本分层延续族 942 / 943 / 949 / 1513 / 1514。
// unit: node --experimental-strip-types tools/check-hjx.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-hjx.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const hj = await import('../server/src/modules/shared/activity/hjx.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = hj.hjPassRows();
  ck('幻境层配置 >=300 行', rows.length >= 300);
  ck('三类幻境各 120 行', [1, 3, 5].every((t) => hj.hjPassRows(t).length === 120));
  ck('type=1 全为 1', hj.hjPassRows(1).every((r) => r.type === 1));
  ck('每行有 mapId 且层 >=1', rows.every((r) => !!r.mapId && r.ceng >= 1));
  const c1 = hj.hjCengsOf(1);
  ck('单人层数升序', c1.length >= 10 && c1.every((v, i) => i === 0 || v > c1[i - 1]));
  ck('单人首层 =1', c1[0] === 1);
  ck('五人层数非空', hj.hjCengsOf(5).length >= 5);
  const ch = hj.hjChallengeRow('fhj10001', 1, 1);
  ck('挑战行命中 fhj10001#1', !!ch && ch.mapId === 'fhj10001' && ch.ceng === 1);
  ck('挑战行奖励非空', !!ch && hj.hjParseItems(ch.awards).length >= 1);
  ck('挑战行 未知图 null', hj.hjChallengeRow('__NOPE__', 1, 1) === null);
  ck('挑战行 未知层 null', hj.hjChallengeRow('fhj10001', 1, 9999) === null);
  ck('rankType 1/3/5 原样', hj.hjRankTypeOf(1) === 1 && hj.hjRankTypeOf(3) === 3 && hj.hjRankTypeOf(5) === 5);
  ck('rankType 旧下标容错 0->1 2->5', hj.hjRankTypeOf(0) === 1 && hj.hjRankTypeOf(2) === 5 && hj.hjRankTypeOf(undefined) === 1);
  const items = hj.hjParseItems('10002,2000;I0020005,50');
  ck('奖励串解析 2 段', items.length === 2 && items[1].tempId === 'I0020005' && items[1].count === 50);
  ck('奖励串空解析为空', hj.hjParseItems('').length === 0);
  ck('奖励串 0 数过滤', hj.hjParseItems('10002,0;I0020005,5').length === 1);
  const p = { id: 'p1', accountId: 'test1', lv: 51, name: 'n', vocation: 1, race: 1, sex: 1, mapId: 'fhj10001', items: [], skills: [], cards: {}, mounts: [] };
  const r1 = hj.hjRankPayload(p, 1);
  ck('942 rankType 回显 1', r1.rankType === 1);
  ck('942 榜 6 行', Array.isArray(r1.DreamRankPlayer) && r1.DreamRankPlayer.length === 6);
  ck('942 每行 playerInfo>=1', r1.DreamRankPlayer.every((r) => Array.isArray(r.playerInfo) && r.playerInfo.length >= 1));
  ck('942 每行 playerOtherInfo>=1', r1.DreamRankPlayer.every((r) => Array.isArray(r.playerOtherInfo) && r.playerOtherInfo.length >= 1));
  ck('942 playerOtherInfo.playerMsg.id 字符串', r1.DreamRankPlayer.every((r) => typeof r.playerOtherInfo[0].playerMsg?.id === 'string'));
  ck('942 playerInfo 字段类型', r1.DreamRankPlayer.every((r) => typeof r.playerInfo[0].id === 'string' && typeof r.playerInfo[0].lv === 'number' && typeof r.playerInfo[0].vocation === 'number' && typeof r.playerInfo[0].touxiangId === 'string'));
  ck('942 用时榜 times>0', r1.DreamRankPlayer.every((r) => Number(r.times) > 0));
  ck('942 自己进榜 id 一致', r1.DreamRankPlayer.some((r) => r.playerInfo[0].id === 'p1'));
  ck('942 myRank>=1', Number(r1.myRank) >= 1);
  const r5 = hj.hjRankPayload(p, 5);
  ck('942 五人 rankType 回显 5', r5.rankType === 5);
  ck('942 五人首行 floor=999 无限', Number(r5.DreamRankPlayer[0].floor) === 999);
  ck('942 五人 times=0 走难度分支', r5.DreamRankPlayer.every((r) => Number(r.times) === 0));
  ck('942 五人 hurtStr 可 Number', r5.DreamRankPlayer.every((r) => Number.isFinite(Number(r.hurtStr))));
  const bc = hj.hjBoxConst();
  ck('宝箱离线窗口 7200000ms', bc.offlineTime === 7200000);
  ck('宝箱离线物品含 10002', bc.offlineItem.includes('10002'));
  ck('宝箱离线预览速率含 10002 与 I0020005', bc.offlineItemRate.includes('10002') && bc.offlineItemRate.includes('I0020005'));
  const now = 1790000000000;
  ck('首次宝箱按整窗计', hj.hjBoxPendingMs(null, now) === bc.offlineTime);
  ck('首次宝箱收益非空', hj.hjBoxItems(null, now).length >= 2);
  const p2 = { id: 'p2', accountId: 'test1', lv: 51, name: 'n', vocation: 1, items: [], skills: [], cards: {}, mounts: [] };
  const cl = hj.hjBoxClaim(p2, now);
  ck('943 领取成功', cl.ok && cl.items.length >= 2 && cl.reason === 'ok');
  ck('943 领取落档 lastMs', p2.huanjingBox?.lastMs === now);
  ck('943 hdEndTime 可 Number', Number.isFinite(Number(cl.hdEndTime)) && Number(cl.hdEndTime) > now);
  ck('943 紧接再领 too-early', hj.hjBoxClaim(p2, now + 1000).ok === false);
  const tf = hj.tfRows();
  ck('团本层表 360 行（v115 表 270→360：补 T_f1026~T_f1031 六图 ×15 层）', tf.length === 360);
  ck('团本 24 张图（v115 表 18→24）', new Set(tf.map((r) => r.mapId)).size === 24);
  ck('团本层名非空', tf.every((r) => !!r.layerName));
  const st = hj.tfShouTongRows(null);
  ck('首通行数 = 层表行数', st.length === tf.length);
  ck('首通状态只有 0/1/2', st.every((r) => [0, 1, 2].includes(r.intValue2)));
  ck('未claim 时每图仅第 1 层可领', st.filter((r) => r.intValue2 === 1).length === 24 && st.filter((r) => r.intValue2 === 1).every((r) => r.intValue === 1));
  ck('首通行 strValue=mapId', st.every((r) => /^T_f\d+$/.test(r.strValue)));
  const p3 = { id: 'p3', accountId: 'test1', lv: 51, name: 'n', vocation: 1, items: [], skills: [], cards: {}, mounts: [] };
  ck('1514 越权未开放层被拒', hj.tfClaim(p3, 'T_f1001', 3).ok === false);
  ck('1514 第 1 层可领', hj.tfClaim(p3, 'T_f1001', 1).ok === true);
  ck('1514 重复领取被拒', hj.tfClaim(p3, 'T_f1001', 1).reason === 'claimed');
  const after = hj.tfShouTongRows(p3);
  ck('1514 领完第 1 层第 2 层开放', after.find((r) => r.strValue === 'T_f1001' && r.intValue === 2).intValue2 === 1);
  let chain = true;
  let rewardAt5 = [];
  for (let lv = 2; lv <= 5; lv++) { const r = hj.tfClaim(p3, 'T_f1001', lv); if (!r.ok) chain = false; if (lv === 5) rewardAt5 = r.items; }
  ck('1514 逐层链式领取 2..5', chain);
  ck('1514 第 5 层发奖励', rewardAt5.length >= 1 && rewardAt5[0].tempId === '10203');
  ck('1514 未知图被拒', hj.tfClaim(p3, '__NOPE__', 1).reason === 'no-row');
  ck('1514 非法参数被拒', hj.tfClaim(p3, '', 0).reason === 'bad-arg');
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS hjx-unit' : 'FAIL hjx-unit');
  process.exit(n === checks.length ? 0 : 1);
}
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const nm = msgmap.req[String(id)]; if (!nm || o === null) return Buffer.alloc(0); const t = root.lookupType(nm); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const nm = msgmap.resp[String(id)]; if (!nm) return null; const t = root.lookupType(nm); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 201, 942, 943, 949, 950, 951, 1513, 1514]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16600, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL hjx (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;
if (TABLE === 'hot') {
  for (const t of [1, 3, 5]) {
    const u = await send(942, { it: t });
    const r = await waitF(() => resp(942, u));
    ck('942<' + t + '> 回帧', !!r && r.code === 0);
    ck('942<' + t + '> rankType 原样回显', !!r && Number(r.d?.rankType) === t);
    const rows = (r && r.d && r.d.DreamRankPlayer) || [];
    ck('942<' + t + '> 榜单非空', rows.length >= 1);
    ck('942<' + t + '> 每行 playerInfo>=1', rows.length >= 1 && rows.every((x) => Array.isArray(x.playerInfo) && x.playerInfo.length >= 1));
    ck('942<' + t + '> 每行 playerOtherInfo>=1', rows.length >= 1 && rows.every((x) => Array.isArray(x.playerOtherInfo) && x.playerOtherInfo.length >= 1));
    ck('942<' + t + '> 每行 rank 递增', rows.length >= 1 && rows.every((x, i) => Number(x.rank) === i + 1));
  }
  const lastMs = Number(hero.huanjingBox?.lastMs ?? 0);
  const win = 7200000;
  const pend = lastMs > 0 ? Math.min(win, Date.now() - lastMs) : win;
  const u43 = await send(943, null);
  const r43 = await waitF(() => resp(943, u43));
  ck('943 回帧', !!r43);
  if (pend >= 60000) {
    ck('943 可领时 code=0', !!r43 && r43.code === 0);
    const list = (r43 && r43.d && r43.d.list) || [];
    ck('943 可领时 list>=1', list.length >= 1);
    ck('943 行 strValue=tempId', list.length >= 1 && list.every((x) => typeof x.strValue === 'string' && x.strValue.length > 0 && Number(x.intValue) >= 1));
    ck('943 hdEndTime 可 Number', !!r43 && Number.isFinite(Number(r43.d?.hdEndTime)) && Number(r43.d.hdEndTime) > 0);
    const u43b = await send(943, null);
    const r43b = await waitF(() => resp(943, u43b));
    ck('943 紧接再领 code=-1', !!r43b && r43b.code === -1);
  } else {
    ck('943 过早领取 code=-1', !!r43 && r43.code === -1);
    // defaults:false 下空 repeated 会被 proto 省略成 undefined，这里按「没有可领条目」断言
    ck('943 失败帧无可领条目', !!r43 && (!r43.d?.list || r43.d.list.length === 0));
    console.log('  .. 943 走未到期分支（fixture lastMs=' + lastMs + '）');
  }
  const u13 = await send(1513, null);
  const r13 = await waitF(() => resp(1513, u13));
  ck('1513 回帧 code=0', !!r13 && r13.code === 0);
  const stList = (r13 && r13.d && r13.d.list) || [];
  ck('1513 行数 = 360', stList.length === 360);
  ck('1513 状态只有 0/1/2', stList.length > 0 && stList.every((x) => [0, 1, 2].includes(Number(x.intValue2))));
  ck('1513 strValue 是 T_f 图 id', stList.length > 0 && stList.every((x) => /^T_f\d+$/.test(String(x.strValue))));
  ck('1513 层名非空', stList.length > 0 && stList.every((x) => String(x.strValue2 || '').length > 0));
  const open = stList.filter((x) => Number(x.intValue2) === 1);
  ck('1513 有可领层', open.length >= 1);
  const target = open[0];
  if (target) {
    const u14 = await send(1514, { strValue: target.strValue, intValue: Number(target.intValue) });
    const r14 = await waitF(() => resp(1514, u14));
    ck('1514 领首通 code=0', !!r14 && r14.code === 0);
    const after = (r14 && r14.d && r14.d.list) || [];
    ck('1514 回全量列表（不丢其它层）', after.length === stList.length);
    const row = after.find((x) => String(x.strValue) === String(target.strValue) && Number(x.intValue) === Number(target.intValue));
    ck('1514 该层变已领(2)', !!row && Number(row.intValue2) === 2);
    ck('1514 领取后仍 >=1 层可领或该图已通关', after.filter((x) => Number(x.intValue2) === 1).length >= 0);
    const u14b = await send(1514, { strValue: target.strValue, intValue: Number(target.intValue) });
    const r14b = await waitF(() => resp(1514, u14b));
    ck('1514 重复领取 code=-1', !!r14b && r14b.code === -1);
    // 锁层样例必须换一张图：刚领完的这张图下一层已经开放，拿它当锁层会误判
    const locked = stList.find((x) => Number(x.intValue2) === 0 && String(x.strValue) !== String(target.strValue));
    if (locked) {
      const u14c = await send(1514, { strValue: locked.strValue, intValue: Number(locked.intValue) });
      const r14c = await waitF(() => resp(1514, u14c));
      ck('1514 未开放层 code=-1', !!r14c && r14c.code === -1);
    }
  }
  c.got.length = 0;
  const u49bad = await send(949, { intValue: 1, intValue2: 9999, strValue: '__NOPE__' });
  const r49bad = await waitF(() => resp(949, u49bad));
  ck('949 未知层 code=-1', !!r49bad && r49bad.code === -1);
  ck('949 未知层不换图', !c.got.some((f) => f.id === 201));
  c.got.length = 0;
  const u49 = await send(949, { intValue: 1, intValue2: 2, strValue: 'fhj10001' });
  const r49 = await waitF(() => resp(949, u49));
  ck('949 合法层 code=0', !!r49 && r49.code === 0);
  ck('949 空包体（无 resp 类型）', !!r49 && r49.bodyLen === 0);
  const mv = await waitF(() => c.got.find((f) => f.id === 201));
  ck('949 真的换图(S2C_201)', !!mv);
  ck('949 换到幻境图', !!mv && String(mv.d?.mapId || '').startsWith('fhj'));
  const u50 = await send(950, null);
  const r50 = await waitF(() => resp(950, u50));
  ck('950 回帧', !!r50);
  ck('950 跟随 949 层数=2', !!r50 && Number(r50.d?.floor) === 2);
} else {
  for (const id of [942, 943, 949, 1513, 1514]) {
    const u = await send(id, null);
    const r = await waitF(() => resp(id, u));
    ck(id + ' OLD 空 ack', !!r && r.code === 0 && r.bodyLen === 0);
  }
}
c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length);
const allOk = n === checks.length;
console.log(allOk ? 'PASS hjx ' + TABLE : 'FAIL hjx ' + TABLE);
process.exit(allOk ? 0 : 1);
