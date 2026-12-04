#!/usr/bin/env node
/**
 * 第 189 轮 Batch-C2：fubenflow.ts 单元探针。
 *
 * 用法：
 *   node --experimental-strip-types tools/check-fubenflow.mjs --unit
 *
 * 输出约定（与 tools/check-guildskill.mjs 同形）：
 *   每项一行 "  ok <name>" / "FAIL <name>"
 *   末尾 "unit N/N" 与 "PASS fubenflow-unit" / "FAIL fubenflow-unit"
 *   退出码：全绿 0，否则 1。
 *
 * 覆盖：203 竞价/放弃/掷点、217 跨服经验提示、218 已落定名单、342 跟随寻路、
 *       347 进房准入、348 准备/拒绝、431 战令红点，以及全部配表读取的「缺表 / 缺列」降级。
 */
import { readFileSync } from "node:fs";

const UNIT = process.argv.includes("--unit");

if (!UNIT) {  console.log("check-fubenflow: 需要 --unit 才跑单元测试");
  console.log("  node --experimental-strip-types tools/check-fubenflow.mjs --unit");
  process.exit(0);
}

const M = await import("../server/src/modules/fuben_room/fubenflow.ts");

const checks = [];
const ck = (name, cond) => checks.push([name, !!cond]);
const eq = (name, got, want) => checks.push([name + " (= " + JSON.stringify(want) + ")", JSON.stringify(got) === JSON.stringify(want)]);

/* ---------------------------------------------------------------- 203 */
eq("203 竞价 100 解析", M.ffParse203({ currIndex: 1, itemIndex: 2, num: 100 }), {
  ok: true, currIndex: 1, itemIndex: 2, num: 100, kind: "bid",
});
eq("203 放弃 num=-1", M.ffParse203({ currIndex: 1, itemIndex: 0, num: -1 }).kind, "giveup");
eq("203 掷点 num=0/1/2", [0, 1, 2].map((n) => M.ffParse203({ currIndex: 0, itemIndex: 1, num: n }).kind), ["roll", "roll", "roll"]);
ck("203 非法 num=7 被拒", M.ffParse203({ currIndex: 0, itemIndex: 0, num: 7 }).ok === false);
ck("203 非法 num=7 原因 bad_num", M.ffParse203({ currIndex: 0, itemIndex: 0, num: 7 }).reason === "bad_num");
ck("203 空包被拒", M.ffParse203(null).ok === false);
ck("203 currIndex=-1 被拒", M.ffParse203({ currIndex: -1, itemIndex: 0, num: 10 }).reason === "bad_index");
ck("203 itemIndex 越界被拒（itemCount=2,itemIndex=2）", M.ffParse203({ currIndex: 0, itemIndex: 2, num: 10 }, 2).ok === false);
ck("203 itemIndex 合法边界（itemCount=2,itemIndex=1）", M.ffParse203({ currIndex: 0, itemIndex: 1, num: 10 }, 2).ok === true);
ck("203 放弃时 itemIndex 必须为 0", M.ffParse203({ currIndex: 1, itemIndex: 3, num: -1 }).reason === "bad_item_index");

eq("203 四档竞价价", M.FF_BID_TIERS, [10, 100, 1000, 10000]);
eq("ffBidCost(1000)", M.ffBidCost(1000), 1000);
ck("ffBidCost(5) 非法返回 null", M.ffBidCost(5) === null);
ck("ff203Kind(7) 返回 null", M.ff203Kind(7) === null);
eq("ffAllocKey 拼键", M.ffAllocKey(2, 3), "2|3");

/* ---------------------------------------------------------------- 203 台账 */
const empty = { picks: [] };
const a1 = M.ffAllocApply(empty, { currIndex: 1, itemIndex: 2, num: 100 }, { playerId: "p1", now: 1000 });
ck("台账：首次竞价成功", a1.ok === true);
eq("台账：竞价扣费", a1.cost, 100);
eq("台账：写入 1 条", a1.state.picks.length, 1);
ck("台账：不改入参", empty.picks.length === 0);
const a2 = M.ffAllocApply(a1.state, { currIndex: 1, itemIndex: 2, num: 1000 }, { playerId: "p1", now: 2000 });
eq("台账：同人同行同物品只留最后一次", a2.state.picks.length, 1);
eq("台账：后一次覆盖金额", a2.cost, 1000);
eq("台账：后一次覆盖时间", a2.state.picks[0].at, 2000);
const a3 = M.ffAllocApply(a2.state, { currIndex: 1, itemIndex: 2, num: 10 }, { playerId: "p2", now: 3000 });
eq("台账：不同玩家累加", a3.state.picks.length, 2);
ck("台账：无 playerId 被拒", M.ffAllocApply(empty, { currIndex: 0, itemIndex: 0, num: 10 }, { playerId: "" }).reason === "no_player");
ck("台账：非法 num 被拒且状态不变", M.ffAllocApply(a3.state, { currIndex: 0, itemIndex: 0, num: 42 }, { playerId: "p3" }).state === a3.state);
eq("ffPicksOfRow 只取本行并按 id 升序", M.ffPicksOfRow(a3.state, 1).map((p) => p.playerId), ["p1", "p2"]);
eq("ffPicksOfRow 空行", M.ffPicksOfRow(a3.state, 9).length, 0);
eq("台账反序列化丢脏行", M.ffAllocStateOf({ picks: [{ currIndex: 0, itemIndex: 0, num: 55, playerId: "x" }, { currIndex: 0, itemIndex: 1, num: 10, playerId: "x" }, { currIndex: 0, itemIndex: 2, num: 10, playerId: "" }] }).picks.length, 1);
eq("台账反序列化非对象", M.ffAllocStateOf(null).picks.length, 0);

/* ---------------------------------------------------------------- 218 */
const t218 = M.ffReadyTeamPayload(["p1", "p2", "p1"]);
eq("218 去重保序", t218.teamInfo.map((r) => r.strValue), ["p1", "p2"]);
ck("218 空输入必须留 1 行占位（否则 repeated 被省略，客户端崩）", M.ffReadyTeamPayload([]).teamInfo.length === 1);
eq("218 占位行内容", M.ffReadyTeamPayload([]).teamInfo[0], { intValue: 0, strValue: "" });
eq("218 从台账生成该行玩家", M.ff218PayloadForRow(a3.state, 1).teamInfo.map((r) => r.strValue), ["p1", "p2"]);
ck("218 从空台账生成仍有 1 行", M.ff218PayloadForRow(empty, 1).teamInfo.length === 1);

/* ---------------------------------------------------------------- 217 */
eq("217 等级门槛（kuafuExpInv）", M.ffKuafuExpGates(), { defaultLv: 59, tbcLv: 19 });
eq("217 加成百分点（kuafuExpear/kuafuExpout 首值×100）", M.ffKuafuExpRates(), { inner: 50, outer: 25 });
const h1 = M.ffKuafuExpHint({ verNum: 0, level: 30 });
ck("217 DEFAULT 未达门槛 → 有加成", h1.gateReached === false && h1.strValue === 50);
const h2 = M.ffKuafuExpHint({ verNum: 0, level: 59 });
ck("217 DEFAULT 达 59 级 → 无加成", h2.gateReached === true && h2.strValue === 0);
const h3 = M.ffKuafuExpHint({ verNum: 1, level: 60, tbcLv: 5 });
ck("217 TBC 未达 19 级 → 有加成", h3.type === 1 && h3.gateReached === false && h3.strValue2 === 25);
const h4 = M.ffKuafuExpHint({ verNum: 1, level: 60, tbcLv: 19 });
ck("217 TBC 达 19 级 → 无加成", h4.gateReached === true && h4.strValue2 === 0);
eq("ffMapVerNumType 0 保持 0", M.ffMapVerNumType(0), 0);
eq("ffMapVerNumType -1 归 0", M.ffMapVerNumType(-1), 0);
eq("ffMapVerNumType 3 透传", M.ffMapVerNumType(3), 3);
const p217 = M.ffKuafuExpPayload({ verNum: 1, level: 60, tbcLv: 5 });
ck("217 载荷 strValue 必须是字符串数字（客户端 Number() 判）", typeof p217.strValue === "string" && typeof p217.strValue2 === "string");
eq("217 载荷四字段", Object.keys(p217).sort(), ["intValue", "intValue2", "strValue", "strValue2"]);
ck("217 缺表时不抛异常", (() => {
  M.ffPrimeTable("ConstantData.txt", null);
  try {
    const r = M.ffKuafuExpHint({ verNum: 0, level: 60 });
    M.ffClearTables();
    return r.intValue === 60;
  } catch {
    M.ffClearTables();
    return false;
  }
})());
ck("217 缺表回退 59/19", (() => {
  M.ffPrimeTable("ConstantData.txt", null);
  const g = M.ffKuafuExpGates();
  M.ffClearTables();
  return g.defaultLv === 59 && g.tbcLv === 19;
})());

/* ---------------------------------------------------------------- 342 */
ck("342 正常解析", M.ffParse342({ str1: "m1001", str2: "p9" }).ok === true);
ck("342 空 mapId 被拒", M.ffParse342({ str1: "", str2: "p9" }).reason === "bad_map");
ck("342 空 leaderId 被拒", M.ffParse342({ str1: "m1001", str2: "" }).reason === "bad_leader");
ck("342 不能跟随自己", M.ffParse342({ str1: "m1001", str2: "me" }, "me").reason === "same_player");
const f1 = M.ffFollowTarget({ selfMapId: "m1001", leader: { id: "p9", mapId: "m1001", x: 12, y: 34 } });
eq("342 队长同图 → 用队长格坐标", f1, { it1: 12, it2: 34, it3: 1, source: "leader" });
const f2 = M.ffFollowTarget({ selfMapId: "m1001", leader: { id: "p9", mapId: "m1002", x: 12, y: 34 } });
ck("342 队长不在同图 → 失败 it3=0", f2.it3 === 0 && f2.reason === "other_map");
const f3 = M.ffFollowTarget({ selfMapId: "m1001", leader: { id: "p9", mapId: "m1001", x: 0, y: 0 } });
ck("342 队长坐标为 0 → 回退 inPoints", f3.it3 === 1 && f3.source === "inPoints");
const f4 = M.ffFollowTarget({ selfMapId: "m1001" });
ck("342 无队长 → 失败", f4.it3 === 0 && f4.reason === "no_leader");
ck("342 成功时 it3 必须非 0（客户端 0 视为失败并停止跟随）", f1.it3 !== 0);
eq("MapConfig.inPoints 解析", M.ffMapInPoints("m1001"), [50, 29]);
ck("MapConfig.inPoints 未知地图返回 null", M.ffMapInPoints("nope-404") === null);
ck("MapConfig.inPoints 缺表返回 null", (() => {
  M.ffPrimeTable("MapConfig.txt", null);
  const r = M.ffMapInPoints("m1001");
  M.ffClearTables();
  return r === null;
})());

/* ---------------------------------------------------------------- 347 */
ck("347 正常解析", M.ffParse347({ roomId: "r1", mapId: "T_f1001" }).ok === true);
ck("347 缺 mapId 被拒", M.ffParse347({ roomId: "r1", mapId: "" }).reason === "bad_map");
ck("347 允许空 roomId（服务端按 ctx 兜底）", M.ffParse347({ mapId: "T_f1001" }).ok === true);
const room = { roomId: "r1", mapId: "T_f1001", leaderId: "p1", members: ["p1", "p2"] };
eq("347 成员准入通过", M.ffStartRoomCheck(room, "p2").ok, true);
ck("347 非成员被拒", M.ffStartRoomCheck(room, "p3").reason === "not_member");
ck("347 无房被拒", M.ffStartRoomCheck(null, "p1").reason === "no_room");
ck("347 被踢名单内被拒", M.ffStartRoomCheck({ ...room, rejects: ["p2"] }, "p2").reason === "rejected");
ck("347 已开打 → 直接进（action=enter）", M.ffStartRoomCheck({ ...room, startedAt: 1 }, "p2").action === "enter");
const minRoom = M.ffMinRoom({ mapId: "T_f1001", leaderId: "p1" });
eq("347 兜底 Room 必备 repeated 字段", ["playerInfo", "ready", "ginfoList", "reject", "zzIds", "daoshi"].map((k) => Array.isArray(minRoom[k])), [true, true, true, true, true, true]);
eq("347 兜底 Room leaderId", minRoom.leaderId, "p1");
eq("FubenConfig.tickets 解析", M.ffFubenTickets("T_f1001"), [["I0020007", 4], ["I0020002", 4]]);
eq("FubenConfig.tickets 未知地图", M.ffFubenTickets("nope-404").length, 0);

/* ---------------------------------------------------------------- 348 */
eq("348 type 0 = 准备", M.ff348ActionOf(0), "ready");
eq("348 type 1 = 拒绝", M.ff348ActionOf(1), "refuse");
ck("348 type 2 非法", M.ff348ActionOf(2) === null);
ck("348 正常解析（准备）", M.ffParse348({ type: 0, roomId: "r1" }).ok === true);
ck("348 缺 roomId 被拒", M.ffParse348({ type: 0, roomId: "" }).reason === "bad_room");
ck("348 非法 type 被拒", M.ffParse348({ type: 9, roomId: "r1" }).reason === "bad_type");
eq("348 计划：准备只广播不退房", M.ff348Plan(M.ffParse348({ type: 0, roomId: "r1" }), room, "p2"), { action: "ready", leave: false, broadcast: true, code: 0 });
eq("348 计划：拒绝退房并广播", M.ff348Plan(M.ffParse348({ type: 1, roomId: "r1" }), room, "p2"), { action: "refuse", leave: true, broadcast: true, code: 0 });
eq("348 计划：非成员 code=-1", M.ff348Plan(M.ffParse348({ type: 0, roomId: "r1" }), room, "p9").code, -1);
eq("348 计划：无房 code=-1", M.ff348Plan(M.ffParse348({ type: 0, roomId: "r1" }), null, "p1").code, -1);

/* ---------------------------------------------------------------- 431 */
const groups = M.ffZhanlingGroups();
eq("431 战令组数（FubenConfig.teamZhanling 去重）", groups.length, 7);
eq("431 组 id 升序", groups.map((g) => g.group), ["3001", "3002", "3003", "3004", "4001", "4002", "4003"]);
eq("431 组商品 id", groups[0].goods, "305000");
ck("431 组 verNum 0/1 两档都在", groups.some((g) => g.verNum === 0) && groups.some((g) => g.verNum === 1));
eq("431 fundData 3001 档位数", M.ffFundRows(3001).length, 15);
ck("431 fundData 未知 type 返回空数组", M.ffFundRows(9999).length === 0);
ck("431 档位按 id 升序", (() => {
  const ids = M.ffFundRows(3001).map((r) => r.id);
  return ids.every((v, i) => i === 0 || ids[i - 1] <= v);
})());
ck("431 普通档奖励非空", M.ffFundRewards(3001, M.ffFundRows(3001)[0].id, 0).length > 0);
ck("431 超级档奖励非空", M.ffFundRewards(3001, M.ffFundRows(3001)[0].id, 1).length > 0);
ck("431 未知档位奖励为空数组", M.ffFundRewards(3001, 999999).length === 0);
eq("431 台账 key 与 492 一致（未购买档）", M.ffFundClaimKey(3001, 30010, 0), "3001:30010");
eq("431 台账 key 与 492 一致（超级档）", M.ffFundClaimKey(3001, 30010, 1), "3001:30010:1");
const redAll = M.ffZhanlingRedList({ level: 60, bought: () => false, claimed: () => false, now: 1700000000000 });
ck("431 满级未购买 → 全组红点", redAll.detail.every((d) => d.red));
ck("431 红点行两种键都发（组 id + mainType）", (() => {
  const keys = redAll.list.map((r) => r.strValue);
  return keys.includes("3001") && keys.includes("2");
})());
eq("431 hdEndTime 13 位毫秒串", redAll.hdEndTime.length, 13);
const redNone = M.ffZhanlingRedList({ level: 1, bought: () => false, claimed: () => false, now: 1700000000000 });
ck("431 1 级拿不到任何档位 → 无红点", redNone.list.every((r) => r.intValue === 0));
ck("431 有红点时 intValue 必须为 1（客户端判 ==1）", redAll.list.some((r) => r.intValue === 1));
const redClaimed = M.ffZhanlingRedList({
  level: 60, bought: () => false, claimed: () => true, now: 1700000000000,
});
ck("431 全部领完 → 无红点", redClaimed.list.every((r) => r.intValue === 0));
const redBought = M.ffZhanlingRedList({
  level: 60,
  bought: () => true,
  claimed: (k) => !k.endsWith(":1"),
  now: 1700000000000,
});
ck("431 已购买且超级档未领 → 红点", redBought.detail.some((d) => d.red && d.bought));
eq("431 only 过滤单组", M.ffZhanlingRedList({ level: 60, bought: () => false, claimed: () => false, only: ["4001"] }).detail.map((d) => d.group), ["4001"]);
ck("431 空 list 保护（客户端会遍历）", (() => {
  M.ffPrimeTable("FubenConfig.txt", null);
  const r = M.ffZhanlingRedList({ level: 60, bought: () => false, claimed: () => false });
  M.ffClearTables();
  return r.list.length === 1;
})());
eq("ffMainTypeOf 真实映射", [M.ffMainTypeOf("T_f1001"), M.ffMainTypeOf("T_f1021")], [2, 6]);
ck("ffMainTypeOf 未知地图 null", M.ffMainTypeOf("nope-404") === null);

/* ---------------------------------------------------------------- 721 / 722 组队副本状态（配表驱动） */
// 口径：官服四样本 S2C_721 载荷逐字节相同，与 v115 FubenConfig/TuanBenCengData 反解 50 行 × 4 字段全等。
// 这里钉的是「行集与 4 个 int 必须来自配表」这个结构，不是把某一版数值抄死：
// 行数自洽比对「FubenConfig 里 mainType 非 0 的行数」，即使将来配表再升级也不会假红。
const tfRows721 = M.teamFubenStatusRows();
const fbText = readFileSync(new URL("../server/data/config/FubenConfig.txt", import.meta.url), "utf8");
const fbLines = fbText.replace(/\r\n/g, "\n").split("\n");
const fbHead = fbLines[0].split("`");
const fbData = fbLines.slice(2).filter((l) => l.trim()).map((l) => l.split("`"));
const mtCol = fbHead.indexOf("mainType");
const ccCol = fbHead.indexOf("challengeCount");
const jdCol = fbHead.indexOf("isTeamJdbyBuff");
const mainTypeRows = fbData.filter((r) => Number(String(r[mtCol] ?? "").trim() || 0) !== 0);
eq("721 行数 == FubenConfig 里 mainType 非 0 的行数（配表驱动，不写死）", tfRows721.length, mainTypeRows.length);
eq("721 行数 = 50（v115：26 组队 T_f* + 24 双倍 T_syf*）", tfRows721.length, 50);
eq("721 组队/双倍分组", [
  tfRows721.filter((r) => r.strValue.startsWith("T_f")).length,
  tfRows721.filter((r) => r.strValue.startsWith("T_syf")).length,
], [26, 24]);
ck("721 strValue 全部是 T_ 命名空间（客户端 getSingFuBenStatus 按 strValue==配置 id 匹配）", tfRows721.every((r) => r.strValue.startsWith("T_")));
ck("721 与 fubenIds()（fuben.json 单人副本命名空间）零重叠 —— 亲交 326/337/339 不受影响", (() => {
  const solo = new Set(Object.keys(JSON.parse(readFileSync(new URL("../server/data/fuben.json", import.meta.url), "utf8"))));
  return tfRows721.every((r) => !solo.has(r.strValue));
})());
ck("721 intValue == FubenConfig.challengeCount（逐行）", mainTypeRows.every((r) => {
  const hit = tfRows721.find((x) => x.strValue === String(r[0]).trim());
  return !!hit && hit.intValue === Number(String(r[ccCol] ?? "").trim() || 0);
}));
ck("721 intValue3 == FubenConfig.mainType（逐行）", mainTypeRows.every((r) => {
  const hit = tfRows721.find((x) => x.strValue === String(r[0]).trim());
  return !!hit && hit.intValue3 === Number(String(r[mtCol] ?? "").trim() || 0);
}));
ck("721 intValue2 == FubenConfig.isTeamJdbyBuff（低置信 inferred：该列当前恒 0，与官服一致）", mainTypeRows.every((r) => {
  const hit = tfRows721.find((x) => x.strValue === String(r[0]).trim());
  return !!hit && hit.intValue2 === Number(String(r[jdCol] ?? "").trim() || 0);
}) && tfRows721.every((r) => r.intValue2 === 0));
ck("721 intValue4 == TuanBenCengData 是否有该 mapId 的层行（24 有 / 26 无）", (() => {
  const tbLines = readFileSync(new URL("../server/data/config/TuanBenCengData.txt", import.meta.url), "utf8").replace(/\r\n/g, "\n").split("\n");
  const tbHead = tbLines[0].split("`");
  const mapCol = tbHead.indexOf("mapId");
  const maps = new Set(tbLines.slice(2).filter((l) => l.trim()).map((l) => l.split("`")[mapCol]).map((s) => String(s ?? "").trim()));
  return tfRows721.every((r) => r.intValue4 === (maps.has(r.strValue) ? 1 : 0))
    && tfRows721.filter((r) => r.intValue4 === 1).length === 24;
})());
ck("721 六个新增团本图（T_f1026~T_f1031）都在行集里且有层数据", ["T_f1026", "T_f1027", "T_f1028", "T_f1029", "T_f1030", "T_f1031"]
  .every((id) => { const hit = tfRows721.find((r) => r.strValue === id); return !!hit && hit.intValue4 === 1; }));
ck("teamFubenIds() 与行集同序同源", M.teamFubenIds().join(",") === tfRows721.map((r) => r.strValue).join(","));
ck("721 缺表：返回空数组不抛", (() => {
  M.ffPrimeTable("FubenConfig.txt", null);
  const v = M.teamFubenStatusRows();
  M.ffClearTables();
  return Array.isArray(v) && v.length === 0;
})());

/* ---------------------------------------------------------------- 配表降级总检 */
eq("ffParsePairs 正常", M.ffParsePairs("I0020002,1;10002,200"), [["I0020002", 1], ["10002", 200]]);
eq("ffParsePairs 全角分号/逗号", M.ffParsePairs("I0020002，1；10002，200"), [["I0020002", 1], ["10002", 200]]);
eq("ffParsePairs 丢弃空项与 0 数量", M.ffParsePairs("I0020002,0;;bad;10002,3"), [["10002", 3]]);
eq("ffParsePairs 非字符串入参", M.ffParsePairs(null).length, 0);
ck("FubenConfig 缺表：分组为空", (() => {
  M.ffPrimeTable("FubenConfig.txt", null);
  const g = M.ffZhanlingGroups();
  M.ffClearTables();
  return g.length === 0;
})());
ck("FubenConfig 缺表：mainType 返回 null", (() => {
  M.ffPrimeTable("FubenConfig.txt", null);
  const v = M.ffMainTypeOf("T_f1001");
  M.ffClearTables();
  return v === null;
})());
ck("FubenConfig 缺表：tickets 为空", (() => {
  M.ffPrimeTable("FubenConfig.txt", null);
  const v = M.ffFubenTickets("T_f1001");
  M.ffClearTables();
  return v.length === 0;
})());
ck("fundData 缺表：档位为空", (() => {
  M.ffPrimeTable("fundData.txt", null);
  const v = M.ffFundRows(3001);
  M.ffClearTables();
  return v.length === 0;
})());
ck("MapConfig 缺表：verNum 为 null", (() => {
  M.ffPrimeTable("MapConfig.txt", null);
  const v = M.ffMapVerNum("m1001");
  M.ffClearTables();
  return v === null;
})());
ck("缺列（只有 id 列）：不抛异常且返回空", (() => {
  M.ffPrimeTable("FubenConfig.txt", "id\nstring\nT_f1001\n");
  let ok = false;
  try {
    ok = M.ffZhanlingGroups().length === 0 && M.ffFubenTickets("T_f1001").length === 0;
  } catch {
    ok = false;
  }
  M.ffClearTables();
  return ok;
})());
ck("自造小表：fundData 只有 1 档", (() => {
  M.ffPrimeTable("fundData.txt", "id`type`conditionPara`rewards`superRewards`titleDisplay`type1\nnumber`number`number`string`string`string`number\n7`3001`5`I0020002,1`I0020002,5``\n");
  const rows = M.ffFundRows(3001);
  M.ffClearTables();
  return rows.length === 1 && rows[0].conditionPara === 5 && rows[0].rewards.length === 1;
})());

/* ---------------------------------------------------------------- 输出 */
let pass = 0;
for (const [name, v] of checks) {
  if (v) pass += 1;
  console.log((v ? "  ok " : "FAIL ") + name);
}
console.log("unit " + pass + "/" + checks.length);
console.log(pass === checks.length ? "PASS fubenflow-unit" : "FAIL fubenflow-unit");
process.exit(pass === checks.length ? 0 : 1);
