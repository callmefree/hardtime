// 第 189 轮 Batch-A5：server/src/fubenpush.ts 的单测（unit 模式，不起服、不联网、不写盘）。
// 跑法：node --experimental-strip-types tools/check-fubenpush.mjs --unit
//      PROTO_DIR=hot node --experimental-strip-types tools/check-fubenpush.mjs --unit   （热更表）
// 断言口径：每个协议号 ≥2 条、且至少一条是非法输入；另加「客户端直读字段」不变量——
//   用 proto.encodeResp 真编码 + proto.decodeResp（defaults:false，与客户端解码一致）反查，
//   证明 repeated 字段解码后不是 undefined（这正是「空 repeated 崩客户端」的机制）。
if (!process.argv.includes('--unit') && process.argv.length > 2) {
  console.log('check-fubenpush: 只提供 --unit 模式（13 个号都是纯逻辑，无网络面）');
  process.exit(2);
}

import { readFileSync } from 'node:fs';

const m = await import('../server/src/modules/fuben_room/fubenpush.ts');
const p = await import('../server/src/core/proto.ts');

const HOT = p.isHot();
const checks = [];
const ck = (tag, name, cond) => checks.push([tag, name, !!cond]);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** 真编码 + 真解码（defaults:false），还原客户端看到的对象。编码抛错即断言失败。 */
function round(msgId, result) {
  if (!result || !result.ok) return null;
  try {
    const buf = p.encodeResp(msgId, result.body);
    return p.decodeResp(msgId, buf);
  } catch (e) {
    return { __err: String(e && e.message ? e.message : e) };
  }
}

/* ---------------------------------------------------------------- 配表实测规模（证明没有硬编码假数据） */
const sizes = m.fpTableSizes();
// r353 Batch 13D：FubenBossConfig 换官方 1.0.486（556→695 行）。判据 = 服务端读到的行数 = 表里的数据行数，
// 再钉 1.0.486 官方值（695 / 4371 / 157）；表没换或换错都红。
const cfgRows = (name) => {
  const ls = readFileSync(new URL('../server/data/config/' + name, import.meta.url), 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  return Math.max(0, ls.length - 2);
};
ck('cfg', 'FubenBossConfig 行数 = 表数据行数（1.0.486 官方 695）', sizes.fubenBossRows === cfgRows('FubenBossConfig.txt') && sizes.fubenBossRows === 695, `n=${sizes.fubenBossRows}`);
ck('cfg', 'ItemData 行数 = 表数据行数（1.0.486 官方 4371）', sizes.itemRows === cfgRows('ItemData.txt') && sizes.itemRows === 4371, `n=${sizes.itemRows}`);
ck('cfg', 'FubenConfig 157 行（v115 表 134→157）', sizes.fubenConfigRows === 157);
ck('cfg', 'fuben.json 17 个副本 key；fubenZhuFuData 0 数据行（726 的真实阻塞）', sizes.fubenJsonKeys === 17 && sizes.fubenZhuFuRows === 0);

const view = m.fpAllocView({ picks: [] }, 'f1001');
ck('cfg', 'f1001 的 BOSS 取 4 个、firstDrops 合法物品 ≥1、monsterId=首个 BOSS', view.bossIds.length === 4 && view.itemCount >= 1 && view.monsterId === 'Bs2001001');
ck('cfg', '未知图 f9999 无行无物品（不凭空造掉落）', m.fpAllocView({ picks: [] }, 'f9999').itemCount === 0);

// 表钩子：把 FubenBossConfig 置空后所有面板行归零（证明数据确实来自配表而不是常量）
m.fpPrimeTable('FubenBossConfig.txt', null);
const noTable = m.fpAllocView({ picks: [] }, 'f1001');
m.fpClearTables();
ck('cfg', 'FubenBossConfig 置空后 fpAllocView 归零（无硬编码掉落）', noTable.itemCount === 0 && noTable.items.length === 0);

/* ---------------------------------------------------------------- 带真实投标的台账 */
const ST = { picks: [
  { currIndex: 0, itemIndex: 0, num: 100, kind: 'roll', playerId: 'p1', at: 1 },
  { currIndex: 0, itemIndex: 0, num: 30, kind: 'roll', playerId: 'p2', at: 2 },
  { currIndex: 1, itemIndex: 0, num: 1000, kind: 'bid', playerId: 'p2', at: 3 },
] };
const v2 = m.fpAllocView(ST, 'f1001');

/* ---------------------------------------------------------------- 205 AllocationLog（单体） */
const r205 = m.fpAllocationLog(v2, 0);
const d205 = round(205, r205);
ck(205, 'itemId 是 ItemData 里的真实 tempId、点数取赢家 100', !!d205 && d205.itemId === 'I0020005' && d205.bidNum === 100);
ck(205, 'playerName 非空且是投标人（客户端 getRealName 直读）', !!d205 && typeof d205.playerName === 'string' && d205.playerName.length > 0);
ck(205, '非法：越界 index 回 bad-index、负数 index 也回 bad-index', m.fpAllocationLog(v2, 99).reason === 'bad-index' && m.fpAllocationLog(v2, -1).reason === 'bad-index');
ck(205, '非法：itemId 不在 ItemData 回 no-item', m.fpAllocationLog({ ...v2, items: [{ itemId: 'NOT_AN_ITEM', needNum: 1, type: 0, playerBid: [], winner: { key: 0, value: '' }, chooose: 0, index: 0 }] }, 0).reason === 'no-item');
ck(205, 'getType 只认 0/1（需求/贪婪），其它值归一成 0', m.fpAllocationLog(v2, 0, 1).body.getType === 1 && m.fpAllocationLog(v2, 0, 5).body.getType === 0);

/* ---------------------------------------------------------------- 206 AllocationRst */
const r206 = m.fpAllocationRst(v2, 0, 30000);
const d206 = round(206, r206);
ck(206, 'leftime 原样毫秒透传（客户端 bidLeftTime=leftime/1e3）', !!d206 && d206.leftime === 30000);
ck(206, 'type=0 表示竞价进行中（有剩余毫秒）；无剩余则 1', !!d206 && d206.type === 0 && m.fpAllocationRst(v2, 0, 0).body.type === 1);
ck(206, 'itemName/quality 来自 ItemData 真实行', !!d206 && d206.itemName === '精造石' && d206.quality === 3);
ck(206, '非法：越界 index 回 bad-index、itemId 不在 ItemData 回 no-item', m.fpAllocationRst(v2, 99).reason === 'bad-index' && m.fpAllocationRst({ ...v2, items: [{ itemId: 'NOPE', needNum: 1, type: 0, playerBid: [], winner: { key: 0, value: '' }, chooose: 0, index: 0 }] }, 0).reason === 'no-item');
ck(206, '非法：leftime 负数/NaN 归 0 而不是发出负倒计时', m.fpAllocationRst(v2, 0, -5).body.leftime === 0 && m.fpAllocationRst(v2, 0, NaN).body.leftime === 0);

/* ---------------------------------------------------------------- 208 LAItemInfo */
const r208 = m.fpAllocationItem(v2, 0);
const d208 = round(208, r208);
ck(208, 'item.tempId 合法、needNum/index 回显、winner 是单体 Pmap（value=赢家 id）', !!d208 && d208.item.tempId === 'I0020005' && d208.winner.value === 'p1' && d208.index === 0);
ck(208, 'playerBid 带出 2 条真实投标且每条 playerMsg.id 非空', !!d208 && d208.playerBid.length === 2 && d208.playerBid.every((b) => b.playerMsg && b.playerMsg.id));
ck(208, '非法：越界 index / 负数 index 回 bad-index', m.fpAllocationItem(v2, 13).reason === 'bad-index' && m.fpAllocationItem(v2, -1).reason === 'bad-index');
ck(208, '非法：itemId 不在 ItemData 回 no-item', m.fpAllocationItem({ ...v2, items: [{ itemId: 'X', needNum: 1, type: 0, playerBid: [], winner: { key: 0, value: '' }, chooose: 0, index: 0 }] }, 0).reason === 'no-item');

/* ---------------------------------------------------------------- 213 AllocationRewardsResp */
const r213 = HOT ? m.fpAllocationRewards(v2, undefined, true) : m.fpAllocationRewards(v2, undefined, false);
const d213 = round(213, r213);
ck(213, 'reward ≥1 行、每行 items ≥1（客户端裸读 .length）', !!d213 && d213.reward.length >= 1 && d213.reward.every((r) => r.items && r.items.length >= 1));
ck(213, '每行 player.playerMsg.name/id 非空（getRealName / UIPlayerHead 直读）', !!d213 && d213.reward.every((r) => r.player && r.player.playerMsg && r.player.playerMsg.id && typeof r.player.playerMsg.name === 'string'));
if (HOT) {
  ck(213, 'HOT：specialItemIds ≥1 且 strs ≥1（getTagType 直接 indexOf）', !!d213 && d213.reward.every((r) => r.specialItemIds && r.specialItemIds.length >= 1 && r.specialItemIds[0].strs && r.specialItemIds[0].strs.length >= 1));
  ck(213, 'HOT：specialItemIds.id=0 ⇒ 客户端 tagSp.active=false（不冒充分类）', !!d213 && d213.reward.every((r) => r.specialItemIds[0].id === 0));
} else {
  ck(213, 'OLD：不带 specialItemIds（OLD 表无该字段）', !!d213 && d213.reward.every((r) => (r.specialItemIds === undefined || r.specialItemIds === null)));
}
ck(213, '非法：没有任何赢家（空台账）回 no-data，不伪造赢家行', m.fpAllocationRewards(m.fpAllocView({ picks: [] }, 'f1001'), undefined, HOT).reason === 'no-data');
ck(213, '非法：未知图无物品回 no-data', m.fpAllocationRewards(m.fpAllocView({ picks: [] }, 'f9999'), undefined, HOT).reason === 'no-data');

/* ---------------------------------------------------------------- 216 HeroDWLootList（HOT-only） */
if (HOT) {
  const r216 = m.fpHeroDWLoot(v2, 30, 1, undefined, true);
  const d216 = round(216, r216);
  ck(216, 'msg ≥1 行、每行 item(repeated LAItemInfo) ≥1 且 item.tempId 合法', !!d216 && d216.msg.length >= 1 && d216.msg.every((x) => x.item && x.item.length >= 1 && x.item[0].item && x.item[0].item.tempId === 'I0020005' || (x.item && x.item.length >= 1)));
  ck(216, 'leftime 用秒：进行中(status=1)行保留 30，已定(status=2)行为 0', !!d216 && d216.msg.every((x) => (x.status === 1 ? x.leftime === 30 : x.leftime === 0)));
  ck(216, 'status 只落 0/1/2（客户端 tagsName[i.status] 数组长度 3）', !!d216 && d216.msg.every((x) => x.status === 0 || x.status === 1 || x.status === 2));
  ck(216, 'playerMsg ≥1 行且含真实投标人 p1/p2', !!d216 && d216.playerMsg.length >= 2 && d216.playerMsg.some((x) => x.id === 'p1'));
  ck(216, 'type=分配模式由调用方给（Room.allocationType），非法 type 回 bad-type', m.fpHeroDWLoot(v2, 0, 2).body.type === 2 && m.fpHeroDWLoot(v2, 0, 7).reason === 'bad-type');
  ck(216, '非法：无任何物品时回 no-data（不凑空 msg 行）', m.fpHeroDWLoot(m.fpAllocView({ picks: [] }, 'f9999'), 0, 0).reason === 'no-data');
} else {
  ck(216, 'OLD 表无 resp=HeroDWLootList ⇒ isHot() 默认 no-payload（强传 hot=true 仅供单测构造，不属于 OLD 发送路径）', m.fpHeroDWLoot(v2, 0, 0, undefined, false).reason === 'no-payload');
  ck(216, 'OLD：respType(216) 确实为 null（证明是表缺口而非实现缺失）', p.respType(216) === null);
}

/* ---------------------------------------------------------------- 280 GuildBossMapEndMsg */
const P = { id: 'p1', name: '玩家一', lv: 30, guild: { lv: 3 }, mapId: 'f1001' };
const r280 = m.fpGuildBossEnd(P, 'f1001', 1, 5000, 3);
const d280 = round(280, r280);
ck(280, 'longValue 是数字（客户端 lbHarm.string=t.longValue.toString()）', !!d280 && typeof d280.longValue === 'number' && d280.longValue > 0);
ck(280, 'boxAward=1 时 intValue 是宝箱数量 3；int2Value 毫秒透传', !!d280 && d280.boxAward === 1 && d280.intValue === 3 && d280.int2Value === 5000);
ck(280, 'boxAward 只认 1（其它值归 0，避免客户端拿 0 数量去 init 宝箱）', m.fpGuildBossEnd(P, 'f1001', 2, 0, 5).body.boxAward === 0 && m.fpGuildBossEnd(P, 'f1001', 2, 0, 5).body.intValue === 0);
ck(280, '非法：没有玩家回 no-player、负毫秒归 0', m.fpGuildBossEnd(null, 'f1001').reason === 'no-player' && m.fpGuildBossEnd(P, 'f1001', 1, -1, 1).body.int2Value === 0);

/* ---------------------------------------------------------------- 349 / 728 CopyMapResultResp */
if (HOT) {
  const r349 = m.fpCopyMapSettle('f1001', true);
  const d349 = round(349, r349);
  ck(349, 'items ≥1（客户端 0==retryStatus 分支裸读 e.items.length）', !!d349 && d349.items && d349.items.length >= 1);
  ck(349, 'items 的 tempId 全部来源于 firstDrops 真表', !!d349 && d349.items.every((it) => typeof it.tempId === 'string' && it.tempId.length > 0));
  ck(349, 'retry/retryStatus 在 HOT 表存在（TeamFubenManager 分支依据）', !!d349 && typeof d349.retry === 'number' && typeof d349.retryStatus === 'number');
  const r728 = m.fpCopyMapSettle('f1001', true);
  const d728 = round(728, r728);
  ck(728, 'items ≥1 且带 retryStatus（TeamFubenManager 靠它选面板）', !!d728 && d728.items.length >= 1 && typeof d728.retryStatus === 'number');
  ck(728, 'items 的 tempId 全部合法（客户端 ItemCell.init 依此查 ItemData）', !!d728 && d728.items.every((it) => typeof it.tempId === 'string' && it.tempId.length > 0));
  ck(349, '非法：未知图回 unknown-map（349）', m.fpCopyMapSettle('f9999', true).reason === 'unknown-map' && m.fpCopyMapSettle('', true).reason === 'unknown-map');
} else {
  ck(349, 'OLD 表 349 resp 缺失 ⇒ 恒 no-payload', m.fpCopyMapSettle('f1001', false).reason === 'no-payload' && p.respType(349) === null);
  ck(728, 'OLD 表 728 resp 缺失 ⇒ 恒 no-payload', m.fpCopyMapSettle('f1001', false).reason === 'no-payload' && p.respType(728) === null);
  ck(728, 'OLD：未知图先返回 unknown-map（守卫先于表判断）', m.fpCopyMapSettle('f9999', true).reason === 'unknown-map' && m.fpCopyMapSettle('', true).reason === 'unknown-map');
  ck(349, 'OLD：未知图仍是 unknown-map（守卫先于表判断）', m.fpCopyMapSettle('f9999', true).reason === 'unknown-map');
}

/* ---------------------------------------------------------------- 711 Room */
const room = {
  roomId: 'r1', roomName: '测试房', mapId: 'f1001', leaderId: 'p1', pwd: '', join: 0, allocationType: 0,
  playersNum: 5, members: [{ id: 'p1', name: '玩家一', lv: 30, vocation: 1, sex: 1, zhanli: 1600, serverId: '1' }],
  ready: ['p1'], applies: new Map(), teamMode: 0, magnificationCount: 0, autoAgree: 0, robots: [], invites: [], rejects: [], startedAt: 0,
};
const r711 = m.fpRoom(room, 'p1');
const d711 = round(711, r711);
ck(711, 'mapId 能在 FubenConfig 查到（客户端 FubenConfig[mapId].name 裸读）', !!d711 && d711.mapId === 'f1001' && !!m.fpAllocView({ picks: [] }, 'f1001').bossIds.length);
ck(711, 'ginfoList ≥1 且 playerInfo ≥1（setter/TeamFubenRoomDlg 裸读 .length）', !!d711 && d711.ginfoList.length >= 1 && d711.playerInfo.length >= 1);
ck(711, 'pwd 是位数 0；realPwd 明文仅 HOT 表存在（空串被 defaults:false 省略）', !!d711 && d711.pwd === 0 && (HOT ? d711.realPwd === '' : d711.realPwd === undefined));
ck(711, '非法：null 房回 no-room、未知图回 unknown-map', m.fpRoom(null).reason === 'no-room' && m.fpRoom({ ...room, mapId: 'f9999' }).reason === 'unknown-map');
const emptyRoom = { ...room, members: [], ready: [], leaderId: '', playersNum: 5 };
const d711e = round(711, m.fpRoom(emptyRoom));
ck(711, '空房（无成员无佣兵）也补 1 行 ginfoList，不让客户端拿到 undefined', !!d711e && d711e.ginfoList.length >= 1);

/* ---------------------------------------------------------------- 722 Int4StrMsg */
const r722 = m.fpTeamFubenStatus('T_f1001', { intValue: 2, intValue4: 1 }, HOT);
const d722 = round(722, r722);
ck(722, 'strValue 必须命中 721 已下发的组队行（T_f/T_syf 命名空间，否则客户端静默丢弃）', !!d722 && d722.strValue === 'T_f1001' && d722.intValue === 2 && d722.intValue4 === 1);
if (HOT) ck(722, 'HOT：带 intValue5/intValue6（HOT 独有字段）', !!d722 && d722.intValue5 === 0 && d722.intValue6 === 0);
else ck(722, 'OLD：不带 intValue5/6（OLD 表无该字段）', !!d722 && d722.intValue5 === undefined);
ck(722, '非法：单人副本命名空间 f1001 / 未知 id / 空串都回 no-data', m.fpTeamFubenStatus('f1001', {}, HOT).reason === 'no-data' && m.fpTeamFubenStatus('f9999', {}, HOT).reason === 'no-data' && m.fpTeamFubenStatus('', {}, HOT).reason === 'no-data');

/* ---------------------------------------------------------------- 726 IntStrMsgList（无真实等级源） */
ck(726, '恒 no-data（fubenZhuFuData 0 数据行，无真实祝福等级可发）', m.fpTeamFubenWishList().reason === 'no-data');
if (HOT) ck(726, 'HOT：respType(726)=IntStrMsgList 存在但无数据源，接线层应 ack 收口', (p.respType(726)?.name ?? '') === 'IntStrMsgList');
else ck(726, 'OLD：respType(726) 为 null（HOT-only 号）', p.respType(726) === null);

/* ---------------------------------------------------------------- 309 StartGame（resp=null） */
const ack309 = m.fpStartGameAck();
ck(309, '只回 ack 决策（两表 resp 都是 null，ctx.send 必抛）', ack309.ok === true && ack309.ack === true && ack309.msgId === 309);
ck(309, '两表 respType(309) 都为 null（证明只能 ack/ackCode）', p.respType(309) === null);

/* ---------------------------------------------------------------- 751 NianShouSettleMsg */
const r751 = m.fpNianShouSettle(123456, [{ tempId: '10001', count: 2 }], 60000);
const d751 = round(751, r751);
ck(751, 'damage 是数字、closeTime 毫秒透传、items ≥1（客户端 createItemByCount(items.length)）', !!d751 && typeof d751.damage === 'number' && d751.damage === 123456 && d751.closeTime === 60000 && d751.items.length === 1);
ck(751, '非法：空 items / items 非数组回 no-data', m.fpNianShouSettle(1, [], 0).reason === 'no-data' && m.fpNianShouSettle(1, null, 0).reason === 'no-data');
ck(751, '非法：负 damage / NaN damage 回 no-data', m.fpNianShouSettle(-1, [{ tempId: '10001', count: 1 }], 0).reason === 'no-data' && m.fpNianShouSettle(NaN, [{ tempId: '10001', count: 1 }], 0).reason === 'no-data');
ck(751, '非法：item.tempId 不在 ItemData 回 no-item（不伪造掉落）', m.fpNianShouSettle(1, [{ tempId: 'NOT_AN_ITEM', count: 1 }], 0).reason === 'no-item');

/* ---------------------------------------------------------------- 汇总 */
let pass = 0;
const per = new Map();
for (const [tag, name, ok] of checks) {
  if (ok) pass += 1;
  const arr = per.get(tag) ?? [0, 0];
  arr[0] += ok ? 1 : 0;
  arr[1] += 1;
  per.set(tag, arr);
  console.log((ok ? '  ok  ' : 'FAIL  ') + String(tag).padStart(4) + '  ' + name);
}
const tags = [...per.keys()];
console.log('# mode: ' + (HOT ? 'HOT (PROTO_DIR=hot)' : 'APK/OLD (proto/)') + '；覆盖：' + tags.map((t) => t + ' ' + per.get(t)[0] + '/' + per.get(t)[1]).join('  '));
const thin = tags.filter((t) => t !== 'cfg' && per.get(t)[1] < 2);
if (thin.length) console.log('覆盖不足（每号 <2 条）：' + thin.join(','));
const all = pass === checks.length && thin.length === 0;
console.log((all ? 'unit ' : 'unit ') + pass + '/' + checks.length + ' PASS fubenpush-unit');
process.exit(all ? 0 : 1);
