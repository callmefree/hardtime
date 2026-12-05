import { readServerSource, scanHandlerIds } from './lib/server-src.mjs';
// tools/check-negcode-empty.mjs — 负 code 带体帧空帧化防回归守门（第246轮 Wave1 + 第247轮 Wave2）。
// 背景：verify-proto §8 item3 —— 9,327 帧 code<0 带自身响应体，客户端一律按 S2C_20=ErrorMsg
// 解、errorNum 缺省 0、showErrorByCode(0) 立即 return ⇒ 载荷静默丢弃；F91 已立样板（1210）。
// 每处 -1 帧的 body 从「空壳对象」改成 null，code=-1 与成功帧不动。
//
// r340（Batch 7C / §21.14.3 第 3 行）收窄口径：162 → 56 条。本脚本只守「号集合 + 旧空壳不复现」，
// 正向（每号拒绝帧恰好一帧且 body=null、成功帧仍在）与 8 个保留点已搬进行为版
// test/behavior/negcode-empty.test.mjs（注册 14 模块 → resolveHandler → 真驱动 handler 断言下发帧）。
// 为什么还留文本负向：行为版驱动不到「别的分支里又写回旧空壳」这种回归，负向是文本层补充。
// 为什么每条负向都带前置条件：帧被整体删掉时 !includes(旧串) 恒真 —— 前置「该号仍在注册表」
// 只能挡住「整个 handler 消失」；「只删帧」由行为版（拒绝帧恰好一帧且 body=null）抓。
const SRC = readServerSource();
const HANDLERS = scanHandlerIds();
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name); } };

// id -> 该 id 禁止复现的旧空壳字面量（含 id 前缀）。
// 正向断言（拒绝帧 body=null / 成功帧仍在）不在这里：字面量会因搬家/局部变量名变化假红，
// 且帧删掉后负向恒真，已由行为版接管。
const WAVES = [
  // ---- 第246轮 Wave1：8 id / 9 处 ----
  [566, "ctx.send(566, { list: [] }, -1, uuid)"],
  [568, "ctx.send(568, { items: [] }, -1, uuid)"],
  [565, "ctx.send(565, { items: [] }, -1, uuid)"],
  [504, "ctx.send(504, { goodOrders: [], orderInfos: [], leftRefreshCount: [] }, -1, uuid)"],
  [1910, "ctx.send(1910, { singleLog: [] }, -1, uuid)"],
  [1917, "ctx.send(1917, { items: [] }, -1, uuid)"],
  [1789, "ctx.send(1789, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)"],
  [974, "ctx.send(974, { players: [] }, -1, uuid)"],
  // ---- 第247轮 Wave2：8 id / 8 处纯守卫空壳 ----
  [303, "ctx.send(303, { roomId: '', mapId: '', playerInfo: [], leaderId: '', ready: [], ginfoList: [] }, -1, uuid)"],
  [311, "ctx.send(311, { roomId: '', mapId: '', playerInfo: [], leaderId: '', ready: [], ginfoList: [] }, -1, uuid)"],
  [703, "ctx.send(703, { roomId: '', mapId: '', playerInfo: [], leaderId: '', ready: [], ginfoList: [] }, -1, uuid)"],
  [720, "ctx.send(720, { players: [] }, -1, uuid)"],
  [1073, "ctx.send(1073, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)"],
  [1074, "ctx.send(1074, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)"],
  [945, "ctx.send(945, { players: [] }, -1, uuid)"],
  [946, "ctx.send(946, { players: [] }, -1, uuid)"],
  // ---- 第248轮 Wave3：6 处纯守卫早退空壳（1912 deferred：探针 -1 读 body） ----
  [713, "ctx.send(713, { playerInfo: [] }, -1, uuid)"],
  [786, "ctx.send(786, { playerInfo: [] }, -1, uuid)"],
  [796, "ctx.send(796, { strValue: '', intValue: 0 }, -1, uuid)"],
  [1071, "ctx.send(1071, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)"],
  [1078, "ctx.send(1078, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)"],
  [1918, "ctx.send(1918, { str: '' }, -1, uuid)"],
  // ---- 第249轮 Wave4：6 处纯守卫早退空壳（1912 经 r249-client 修正为可改） ----
  [200, "ctx.send(200, { skillSetInfo: [] }, -1, uuid)"],
  [1103, "ctx.send(1103, { guildPlayerArrayList: [] }, -1, uuid)"],
  [1109, "ctx.send(1109, { guildCrossRankInfo: [] }, -1, uuid)"],
  [1111, "ctx.send(1111, { logInfoList: [] }, -1, uuid)"],
  [1115, "ctx.send(1115, { guildWarRank: [] }, -1, uuid)"],
  [1912, "ctx.send(1912, { items: [] }, -1, uuid)"],
  // ---- 第250轮 Wave5：14 号 / 20 处纯守卫早退空壳（r250 独立探针交叉，-1 路径只读 code） ----
  [1105, "ctx.send(1105, { guildLeaderArrayList: [], guildActivityTeamInfo: [] }, -1, uuid)"],
  [1118, "ctx.send(1118, { players: [], skillPrograms: [] }, -1, uuid)"],
  [1422, "ctx.send(1422, { players: [], leaderId: '', daoshi: [] }, -1, uuid)"],
  [1202, "ctx.send(1202, { strs: [] }, -1, uuid)"],
  [1203, "ctx.send(1203, { strs: [] }, -1, uuid)"],
  [917, "ctx.send(917, { id: 0, strs: [] }, -1, uuid)"],
  [919, "ctx.send(919, { id: 0, strs: [] }, -1, uuid)"],
  [1549, "ctx.send(1549, { strs: [] }, -1, uuid)"],
  [1324, "ctx.send(1324, { str: '' }, -1, uuid)"],
  [1182, "ctx.send(1182, { str: '' }, -1, uuid)"],
  [1684, "ctx.send(1684, { id: 0, strs: [] }, -1, uuid)"],
  [1696, "ctx.send(1696, { prizeId: \"\", itemList: [], totalCount: 0, todayCount: 0 }, -1, uuid)"],
  [1907, "ctx.send(1907, { crossArenaRankPlayer: [], myRank: 0, myScore: 0, isHuiFang: 0, zhanliSum: 0, logId: '', teamId: 0 }, -1, uuid)"],
  [71, "ctx.send(71, { it1: 0, it2: 0 }, -1, uuid)"],
  // ---- 第251轮 Wave6：8 号 / 8 处（r251-wave6-sites/client 双审计 SAFE，非零值占位帧，errorNum字段号非2故解0静默） ----
  [276, "ctx.send(276, { logs: [{ name: '', intValue: 0, int2Value: 0 }] }, -1, uuid)"],
  [343, "ctx.send(343, { boxes: [], playerId: '', magnificationCount: 0, teamMode: 0, allocationType: 4 }, -1, uuid)"],
  [727, "ctx.send(727, { boxes: [], playerId: '', magnificationCount: 0, teamMode: 1, allocationType: 0 }, -1, uuid)"],
  [981, "ctx.send(981, { freeCount: 0, adCount: 0, prizeList: [], bindGoldCount: 0, leiJiAwards: { list: [], str: '' }, bindDrillCount: 0 }, -1, uuid)"],
  [1108, "ctx.send(1108, {"],
  [1116, "ctx.send(1116, { openTime: 86400, surplusOpenTime: 0, allOpenTime: 0, boxList: [], isBoxOpen: 0 }, -1, uuid)"],
  [1122, "ctx.send(1122, { resultType: 0, guildStar: 0, serverId: \"\", oldRankScore: 0, newRankScore: 0, oldguildRank: 1, newguildRank: 1 }, -1, uuid)"],
  [1905, "ctx.send(1905, { linJuInfo: [], isLeftPage: 0, isRightPage: 0, maxPage: 1 }, -1, uuid)"],
  // ---- 第253轮补漏：1114 个人战功榜拒绝帧（r253-final-sweep 发现，r252 误判陷阱已推翻） ----
  [1114, "ctx.send(1114, { guildWarRankPlayer: [], myRank: 0, myScore: 0, myTeamZhanLi: 0, myIntVlRank: \"0\" }, -1, uuid)"],
];

// ---- 自检：表被截断 / 号集合口径失效时这里必须红（否则下面的负向会静默放行）----
t('WAVES 条目数 == 51（表未被截断）', WAVES.length === 51);
t('号集合非空且无重复', WAVES.length > 0 && new Set(WAVES.map(([id]) => id)).size === WAVES.length);
t('每条旧空壳串以 ctx.send(<id>, 开头（表未被错行/错号）', WAVES.every(([id, old]) => old.startsWith('ctx.send(' + id + ',')));
const missing = WAVES.map(([id]) => id).filter((id) => !HANDLERS.has(id));
t('51 号全部在 scanHandlerIds() 注册表中（缺失: ' + (missing.length ? missing.join(',') : '无') + '）', missing.length === 0);

// ---- 负向：旧空壳不复现。前置条件「该号仍在注册表」：整个 handler 被删时这条必须红，
// 不能靠 !includes 在空源码上恒真（帧只被删而 handler 还在的场景由行为版抓）。 ----
for (const [id, old] of WAVES) {
  t(id + ' 旧空壳不复现', HANDLERS.has(id) && !SRC.includes(old));
}

// r348 Batch 11B：OLD 表已摘除，565 的「旧表只回 ack」分支随之删除；失败帧统一走 fail() 的 -1 空体帧。
t('565 失败帧走 ctx.send(565, null, -1, uuid)', SRC.includes('ctx.send(565, null, -1, uuid)'));

// 保留点（1788 完整 MzTeam / 944·947 降级发送 / 1210 F91 样板 / 1918 次级带体 / 1109 r.ok=false 带体 /
// 1912 推送帧 / 71 满星次级带体）已从字面量改成行为断言：test/behavior/negcode-empty.test.mjs。
console.log('NEGCODE_EMPTY pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
