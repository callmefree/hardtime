// tools/check-actpush7.mjs - 第 189 轮 Batch-A7：14 个 S2C 缺口（572/573/1419/1144/1158/952/1640/1820/928/753/915/925/1796/1342）
// 用法：
//   node --experimental-strip-types tools/check-actpush7.mjs --unit   # 纯逻辑单测（不启服务器、不连端口）
// 说明：本探针只核对载荷契约（字段名 / 单位 / 绝对值语义 / repeated 非空 / 未知数据被拒），
//       端到端联调需先在 server/src/index.ts 按 .tmp/r189/impl-a7-wiring.md 接线后再另跑。
// 断言里的每个坑都对应 client-hot 的一行真实消费代码，注释里给出对照。
const UNIT = process.argv.includes('--unit');
if (!UNIT) {
  console.log('check-actpush7: unit-only probe, pass --unit (no server, no port)');
  process.exit(0);
}

import { readFileSync } from 'node:fs';

const G = await import('../server/src/modules/shared/activity/actpush7.ts');
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const SEP = String.fromCharCode(96);

/** 直接读配置表（探针自己的口径，用于和模块内部 lazy cache 交叉核对，不 import 私有函数）。 */
function readTable(name) {
  const text = readFileSync(new URL('../server/data/config/' + name + '.txt', import.meta.url), 'utf8')
    .replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = text.split('\n').filter((l) => l.length > 0);
  const head = (lines[0] || '').split(SEP);
  return lines.slice(2).map((line) => {
    const cells = line.split(SEP);
    const row = {};
    for (let i = 0; i < head.length; i += 1) row[head[i]] = cells[i] === undefined ? '' : cells[i];
    return row;
  });
}

const hasUndefined = (v) => {
  if (v === undefined) return true;
  if (v === null) return false;
  if (Array.isArray(v)) return v.some(hasUndefined);
  if (typeof v === 'object') return Object.keys(v).some((k) => hasUndefined(v[k]));
  return false;
};
/** 只有 ok:true 才算成功，且 body 里不许出现任何 undefined（protobufjs 会静默丢掉，客户端读成 undefined 就崩）。 */
const good = (r) => !!(r && r.ok === true && r.body && typeof r.body === 'object' && !hasUndefined(r.body));
const reasonOf = (r) => (r && r.ok === false ? r.reason : 'ok:' + JSON.stringify(r && r.body));

// ---- 0. 号段与常量 ----
const WANT = [572, 573, 1419, 1144, 1158, 952, 1640, 1820, 928, 753, 915, 925, 1796, 1342];
ck('A7_IDS 覆盖 14 个号', WANT.every((i) => G.A7_IDS.includes(i)) && G.A7_IDS.length === WANT.length);
ck('A7_IDS 无重复', new Set(G.A7_IDS).size === G.A7_IDS.length);
ck('1640/1820 共用 dealMsg_1640（同一 builder 覆盖两号）', G.A7_GUILD_LONG_POP_IDS.length === 2 && G.A7_GUILD_LONG_POP_IDS.includes(1640) && G.A7_GUILD_LONG_POP_IDS.includes(1820));
ck('活动关闭号段映射到 3 个活动窗口 id', G.A7_ACTIVITY_CLOSED_IDS[753] === 'chunjie_huodong' && G.A7_ACTIVITY_CLOSED_IDS[915] === 'aprilFools_huodong' && G.A7_ACTIVITY_CLOSED_IDS[925] === 'wuYi_huodong');

// ---- 1. 572 篝火掉率：绝对值，不是增量 ----
{
  const r = G.a7GouLootPayload('10101', 55, 1);
  ck('572 正常路径三项齐全', good(r) && r.body.strValue === '10101' && r.body.intValue === 55 && r.body.intValue2 === 1);
  // 客户端篝火只有 ver 0/1 两页（miscact normVer），其他值归一成 0，别把 3 当成第三页发出去。
  ck('572 verNum 只保留 0/1 两页（其他值归一成 0）', G.a7GouLootPayload('10101', 55, 7).body.intValue2 === 0 && G.a7GouLootPayload('10101', 55, 0).body.intValue2 === 0);
  ck('572 字段名对齐 Int2StrMsg（strValue/intValue2/intValue）', Object.keys(r.body).sort().join(',') === 'intValue,intValue2,strValue');
  // 客户端 updateBonFireData 的 else 分支是 n.loot = e.intValue（覆盖赋值）：
  // 同一绝对值连发两次必须完全一致；若 builder 内部做了累加，第二次就会变成 110。
  const a = G.a7GouLootPayload('10101', 55, 3);
  const b = G.a7GouLootPayload('10101', 55, 3);
  ck('572 绝对值语义：同值重发不叠加（覆盖而非增量）', a.body.intValue === 55 && b.body.intValue === 55);
  ck('572 掉率 0 也照发（1 级技能真实掉率）', good(G.a7GouLootPayload('10101', 0, 3)) && G.a7GouLootPayload('10101', 0, 3).body.intValue === 0);
  ck('572 负掉率被 miscact 夹到 0', G.a7GouLootPayload('10101', -9, 3).body.intValue === 0);
  ck('572 空技能 id 拒绝', reasonOf(G.a7GouLootPayload('   ', 10, 1)) === 'empty-skill');
  ck('572 缺技能 id 拒绝', reasonOf(G.a7GouLootPayload(null, 10, 1)) === 'empty-skill');
}

// ---- 2. 573 篝火经验：it1 绝对值 ----
{
  const r = G.a7GouExpPayload(880, 1);
  ck('573 正常路径 it1/it2', good(r) && r.body.it1 === 880 && r.body.it2 === 1);
  ck('573 verNum 同样只保留 0/1 两页', G.a7GouExpPayload(880, 5).body.it2 === 0);
  ck('573 字段名对齐 Int2Msg（it1/it2）', Object.keys(r.body).sort().join(',') === 'it1,it2');
  const a = G.a7GouExpPayload(880, 3);
  const b = G.a7GouExpPayload(880, 3);
  ck('573 绝对值语义：同值重发不叠加（覆盖而非增量）', a.body.it1 === 880 && b.body.it1 === 880);
  // 客户端 if(e.it1) 是 falsy 判断：0 会整支跳过。本模块不拦 0，只在注释里说明，探针把这条契约钉住。
  const z = G.a7GouExpPayload(0, 3);
  ck('573 经验 0 仍返回合法体（客户端 falsy 跳过，属已知行为）', good(z) && z.body.it1 === 0);
  ck('573 小数被截断成整数', G.a7GouExpPayload(87.9, 3).body.it1 === 87);
}

// ---- 3. 1419 纷争魔塔踢人 ----
{
  const r = G.a7MotaKickPayload('p10086');
  ck('1419 IdMsg 只有一个 str', good(r) && Object.keys(r.body).join(',') === 'str' && r.body.str === 'p10086');
  ck('1419 首尾空格被裁掉（否则客户端 e.str==selfId 对不上）', G.a7MotaKickPayload('  p10086  ').body.str === 'p10086');
  ck('1419 空 playerId 拒绝', reasonOf(G.a7MotaKickPayload('')) === 'empty-player');
  ck('1419 undefined 拒绝', reasonOf(G.a7MotaKickPayload(undefined)) === 'empty-player');
}

// ---- 4. 1144 战场公告 ----
{
  const collect = readTable('CollectData');
  const realId = collect[0].id;
  ck('CollectData 有真实据点 id（1144 type3/4 的校验源）', /^Cj/.test(realId));
  const r1 = G.a7BfNoticePayload(1, '', 0);
  ck('1144 type=1 红方（只读 type）', good(r1) && r1.body.type === 1);
  const r2 = G.a7BfNoticePayload(2, '', 0);
  ck('1144 type=2 蓝方（只读 type）', good(r2) && r2.body.type === 2);
  const r3 = G.a7BfNoticePayload(3, realId, 2);
  ck('1144 type=3 据点被占领带 tempId+team', good(r3) && r3.body.type === 3 && r3.body.tempId === realId && r3.body.team === 2);
  const r4 = G.a7BfNoticePayload(4, realId, 1);
  ck('1144 type=4 据点失去', good(r4) && r4.body.type === 4 && r4.body.tempId === realId);
  ck('1144 字段名对齐 BattlefrontNotice（type/tempId/team）', Object.keys(r3.body).sort().join(',') === 'team,tempId,type');
  // 客户端 S.getData(CollectData, e.tempId).name：查不到直接崩，所以非法 tempId 必须不发。
  ck('1144 未知 tempId 拒绝（客户端 .name 会崩）', reasonOf(G.a7BfNoticePayload(3, 'Cj00000000', 1)) === 'unknown-temp-id');
  ck('1144 type3 空 tempId 拒绝', reasonOf(G.a7BfNoticePayload(3, '  ', 1)) === 'unknown-temp-id');
  ck('1144 非法 type 拒绝', reasonOf(G.a7BfNoticePayload(5, realId, 1)) === 'bad-type');
  ck('1144 type=0 拒绝', reasonOf(G.a7BfNoticePayload(0, realId, 1)) === 'bad-type');
}

// ---- 5. 1158 战场匹配失败 ----
{
  const cases = [[1, '匹配超时'], [2, '准备超时'], [3, '静默收窗']];
  for (const [it, label] of cases) {
    const r = G.a7BfMatchEndPayload(it);
    ck('1158 it=' + it + '（' + label + '）', good(r) && r.body.it === it && Object.keys(r.body).join(',') === 'it');
  }
  ck('1158 字符串 it 被强转成数字', G.a7BfMatchEndPayload('2').body.it === 2);
  ck('1158 it=0 拒绝', reasonOf(G.a7BfMatchEndPayload(0)) === 'bad-it');
  ck('1158 it=4 拒绝', reasonOf(G.a7BfMatchEndPayload(4)) === 'bad-it');
  ck('1158 undefined 拒绝', reasonOf(G.a7BfMatchEndPayload(undefined)) === 'bad-it');
}

// ---- 6. 952 幻境结算 ----
{
  const rows = (await import('../server/src/modules/fuben_room/huanjing.ts')).hjRows();
  ck('HuanjingPassRewardData 有 type=1 层行（952 校验源）', rows.length > 0);
  const row = rows[0];
  const r = G.a7HjSettlePayload(row.type, row.ceng, true, false);
  ck('952 正常路径四字段齐全', good(r) && r.body.intValue === row.type && r.body.intValue2 === row.ceng && r.body.intValue3 === 1 && r.body.strValue === '0');
  ck('952 字段名对齐 Int3StrMsg（intValue/intValue2/intValue3/strValue）', Object.keys(r.body).sort().join(',') === 'intValue,intValue2,intValue3,strValue');
  ck('952 胜利=intValue3:1', G.a7HjSettlePayload(row.type, row.ceng, true).body.intValue3 === 1);
  ck('952 失败=intValue3:0', G.a7HjSettlePayload(row.type, row.ceng, false).body.intValue3 === 0);
  ck('952 满层 strValue 是字符串 1', G.a7HjSettlePayload(row.type, row.ceng, true, true).body.strValue === '1');
  ck('952 strValue 恒为字符串（客户端 "1"==t.strValue 严格比）', typeof G.a7HjSettlePayload(row.type, row.ceng, true, true).body.strValue === 'string');
  // 客户端用 type_ceng 当键查 HuanjingPassRewardData：配不上的层必崩，必须拒发。
  ck('952 未知层拒绝（客户端 getHuanjingFirstClearReward 会 undefined 崩）', reasonOf(G.a7HjSettlePayload(1, 999999, true)) === 'unknown-floor');
  ck('952 ceng=0 拒绝', reasonOf(G.a7HjSettlePayload(1, 0, true)) === 'unknown-floor');
  ck('952 type=0 拒绝', reasonOf(G.a7HjSettlePayload(0, 1, true)) === 'unknown-floor');
  const rr = G.a7HjSettleRowPayload(row, true);
  ck('952 行入口与层入口结果一致', good(rr) && rr.body.intValue2 === row.ceng && rr.body.intValue === row.type);
  ck('952 行入口吃 null 拒绝', reasonOf(G.a7HjSettleRowPayload(null, true)) === 'unknown-floor');
  const last = rows[rows.length - 1];
  ck('952 末层（最大 ceng）同样可发', good(G.a7HjSettlePayload(last.type, last.ceng, true, true)));
}

// ---- 7. 1640 / 1820 公会伤害飘字（一个 builder 服务两个号） ----
{
  const a = G.a7GuildLongPopPayload(1234);
  ck('1640 正常路径只带 strValue', good(a) && Object.keys(a.body).join(',') === 'strValue' && a.body.strValue === '1234');
  ck('1820 与 1640 走同一 builder（同一入参产出完全一致）', JSON.stringify(G.a7GuildLongPopPayload(1234).body) === JSON.stringify(a.body));
  ck('伤害是字符串数字（客户端 formatNum 按串处理）', typeof a.body.strValue === 'string');
  ck('字符串伤害被接受', G.a7GuildLongPopPayload(' 98765 ').body.strValue === '98765');
  ck('0 伤害也照发（本场未出手但确实结算过）', G.a7GuildLongPopPayload(0).body.strValue === '0');
  ck('小数伤害被截断', G.a7GuildLongPopPayload(12.7).body.strValue === '12');
  // 服务端没有真实伤害台账时绝不能编造：负值 / NaN / undefined 全部拒发。
  ck('负伤害拒绝（no-damage 而不是取绝对值）', reasonOf(G.a7GuildLongPopPayload(-1)) === 'no-damage');
  ck('NaN 拒绝', reasonOf(G.a7GuildLongPopPayload(NaN)) === 'no-damage');
  ck('undefined 拒绝', reasonOf(G.a7GuildLongPopPayload(undefined)) === 'no-damage');
  ck('非数字串拒绝', reasonOf(G.a7GuildLongPopPayload('abc')) === 'no-damage');
}

// ---- 8. 928 五一寻宝十连（TanBaoInfo） ----
{
  const rounds = readTable('LabourDayXunBaoData');
  const jackpots = readTable('LabourDayJackpotData');
  ck('LabourDayXunBaoData 有轮次行', rounds.length > 0 && rounds[0].roundNum === '1');
  ck('LabourDayJackpotData 有奖池行', jackpots.length > 0);
  const r = G.a7TanBaoPayload({});
  ck('928 正常路径可发', good(r));
  // 客户端 showTenReward 直接 showDlg(LabourDayShowRewardView, e.items) + rewardList.push(t.items[0])：
  // 空 repeated 在 defaults:false 下解成 undefined -> .length / [0] 直接崩。
  ck('928 items 至少 1 行（空数组会让客户端 .length/[0] 崩）', Array.isArray(r.body.items) && r.body.items.length >= 1);
  ck('928 items[0] 有 tempId 与 count', typeof r.body.items[0].tempId === 'string' && r.body.items[0].tempId.length > 0 && r.body.items[0].count >= 1);
  ck('928 items[0].mainAttr 是数组（repeated 不能是 undefined）', Array.isArray(r.body.items[0].mainAttr));
  ck('928 tanBaoJiangChi 非空且每项 intValue 是数字、strValue 是串', Array.isArray(r.body.tanBaoJiangChi) && r.body.tanBaoJiangChi.length >= 1 && r.body.tanBaoJiangChi.every((x) => typeof x.intValue === 'number' && typeof x.strValue === 'string'));
  const realRounds = new Set(rounds.map((x) => Number(x.roundNum)));
  ck('928 tanBaoLunCi 命中真实 roundNum（客户端 find 后直接读字段）', realRounds.has(r.body.tanBaoLunCi));
  const realJackpotIds = new Set(jackpots.map((x) => Number(x.id)));
  ck('928 tanBaoJiangChi[].intValue 全是真实奖池 id（客户端 findIndex 不判 -1）', r.body.tanBaoJiangChi.every((x) => realJackpotIds.has(x.intValue)));
  ck('928 字段名对齐 TanBaoInfo', ['tanBaoLunCi', 'tanBaoCount', 'tanBaoJiangChi', 'items', 'tanBaoSumCount'].every((k) => r.body[k] !== undefined));
  // items 来自奖池 reward（specificReward 实测全空，不能当来源）
  const firstJackpot = jackpots.filter((x) => Number(x.treasureType) === Number(rounds[0].treasureType))[0] || jackpots[0];
  const wantTemp = firstJackpot.reward.split(',')[0].trim();
  ck('928 items[0].tempId 来自奖池 reward 首段', r.body.items[0].tempId === wantTemp);
  ck('928 指定轮次生效', G.a7TanBaoPayload({ roundNum: 2 }).body.tanBaoLunCi === 2);
  ck('928 未知轮次拒绝', reasonOf(G.a7TanBaoPayload({ roundNum: 99999 })) === 'unknown-round');
  ck('928 未知奖池拒绝', reasonOf(G.a7TanBaoPayload({ jackpotId: 'nope' })) === 'unknown-jackpot');
  ck('928 count/sumCount 原样透传', G.a7TanBaoPayload({ count: 3, sumCount: 17 }).body.tanBaoCount === 3 && G.a7TanBaoPayload({ count: 3, sumCount: 17 }).body.tanBaoSumCount === 17);
  const withCounts = G.a7TanBaoPayload({ nowCountOf: (id) => (id === String(firstJackpot.id) ? 7 : null) });
  ck('928 nowCountOf 命中项写真实计数、缺省项写 0', withCounts.body.tanBaoJiangChi.some((x) => x.intValue === Number(firstJackpot.id) && x.strValue === '7') && withCounts.body.tanBaoJiangChi.every((x) => x.strValue === '7' || x.strValue === '0'));
  ck('928 负 count 被夹到 0', G.a7TanBaoPayload({ count: -5 }).body.tanBaoCount === 0);
}

// ---- 9. 753 / 915 / 925 活动已关闭通知 + 窗口闸门 ----
{
  const p = G.a7ActivityClosedPayload();
  ck('753/915/925 载荷是 IntMsg{it:0}（客户端回调完全不读 e）', good(p) && Object.keys(p.body).join(',') === 'it' && p.body.it === 0);
  const acts = readTable('activityOpenTimeData');
  const w = (id) => acts.filter((r) => r.id.trim() === id)[0];
  ck('activityOpenTimeData 有 3 个活动窗口行', !!w('chunjie_huodong') && !!w('aprilFools_huodong') && !!w('wuYi_huodong'));
  const g753 = G.a7ActivityClosedGate(753);
  ck('753 闸门能定位窗口并给出毫秒区间', good(g753) && g753.body.endMs === Number(w('chunjie_huodong').endtime) * 1000);
  const endMs = Number(w('chunjie_huodong').endtime) * 1000;
  ck('2026-11 当前时间下 753 窗口已过期 -> closed:true（真实状态，可推关闭）', G.a7ActivityClosedGate(753, endMs + 1000).body.closed === true);
  ck('窗口结束前 1 秒 -> closed:false（绝不提前推关闭）', G.a7ActivityClosedGate(753, endMs - 1000).body.closed === false);
  const openMs = Number(w('chunjie_huodong').opentime) * 1000;
  ck('窗口未开场（now<openMs）也 closed:false', G.a7ActivityClosedGate(753, openMs - 1000).body.closed === false);
  ck('915 闸门同样可用', G.a7ActivityClosedGate(915).ok === true);
  ck('925 闸门同样可用', G.a7ActivityClosedGate(925).ok === true);
  ck('未登记的号拒绝（未知活动）', reasonOf(G.a7ActivityClosedGate(572)) === 'unknown-id');
  ck('缺省 now 走 Date.now()（不抛异常）', typeof G.a7ActivityClosedGate(753).body.closed === 'boolean');
}

// ---- 9b. 733 春节大红包通用窗口（a7ActivityWindow，不绑 msgId） ----
{
  const hbActs = readTable('activityOpenTimeData');
  const hb = hbActs.filter((r) => r.id.trim() === 'chunjie_bigHongBao')[0];
  ck('activityOpenTimeData 有春节大红包窗口行', !!hb);
  const hbEnd = Number(hb.endtime) * 1000;
  const hbOpen = Number(hb.opentime) * 1000;
  const win = G.a7ActivityWindow('chunjie_bigHongBao');
  ck('733 窗口能定位并给出毫秒区间', good(win) && win.body.openMs === hbOpen && win.body.endMs === hbEnd);
  ck('733 窗口结束前 1 秒 -> closed:false', G.a7ActivityWindow('chunjie_bigHongBao', hbEnd - 1000).body.closed === false);
  ck('733 窗口结束时刻 -> closed:true', G.a7ActivityWindow('chunjie_bigHongBao', hbEnd).body.closed === true);
  ck('733 活动 id 前后空白被 trim', good(G.a7ActivityWindow(' chunjie_bigHongBao ')));
  ck('733 空 id 拒绝 unknown-id', reasonOf(G.a7ActivityWindow('')) === 'unknown-id');
  ck('733 未登记的活动拒绝 no-table', reasonOf(G.a7ActivityWindow('nope')) === 'no-table');
}

// ---- 10. 1796 副本结束时间（必须是 13 位毫秒） ----
{
  const r = G.a7FubenEndTimePayload(1795000000000);
  ck('1796 毫秒可发且字段是 str', good(r) && Object.keys(r.body).join(',') === 'str' && r.body.str === '1795000000000');
  ck('1796 str 是 13 位（客户端 Number(str) - 1e3*svrSec）', r.body.str.length === 13);
  ck('1796 字符串毫秒被接受', G.a7FubenEndTimePayload(' 1795000000000 ').body.str === '1795000000000');
  ck('1796 秒级时间戳被拒（not-ms，避免客户端倒计时放大 1000 倍）', reasonOf(G.a7FubenEndTimePayload(1795000000)) === 'not-ms');
  ck('1796 0 被拒', reasonOf(G.a7FubenEndTimePayload(0)) === 'not-ms');
  ck('1796 负数被拒', reasonOf(G.a7FubenEndTimePayload(-1)) === 'not-ms');
  ck('1796 undefined 被拒', reasonOf(G.a7FubenEndTimePayload(undefined)) === 'no-data');
  ck('1796 非数字串被拒', reasonOf(G.a7FubenEndTimePayload('abc')) === 'no-data');
}

// ---- 11. 1342 回归任务进度（Accepttask） ----
{
  const rows = readTable('HuiGuiActRWData');
  ck('HuiGuiActRWData 有任务行', rows.length > 0);
  const r = G.a7HgTaskPayload('1');
  ck('1342 正常路径三字段齐全', good(r) && r.body.id === '1' && r.body.status === 1 && Array.isArray(r.body.list) && r.body.list.length === 1);
  ck('1342 字段名对齐 Accepttask（id/status/list）', ['id', 'status', 'list'].every((k) => r.body[k] !== undefined) && Object.keys(r.body).length === 3);
  // ReturnActivityRWView.renderItem 用 r.list[0].it2 当当前进度：list 为空直接崩。
  ck('1342 list[0] 必须存在且 it2 是数字', r.body.list[0] && typeof r.body.list[0].it2 === 'number');
  ck('1342 list[0].it1 也存在（repeated 行内不留 undefined）', typeof r.body.list[0].it1 === 'number');
  ck('1342 零进度 status=1', G.a7HgTaskPayload('1').body.status === 1);
  const done = G.a7HgTaskPayload('1', (row) => Number(row.maxCount) || 1);
  ck('1342 进度达标 status=2（可领）', done.body.status === 2 && done.body.list[0].it2 === (Number(rows[0].maxCount) || 1));
  ck('1342 进度超上限被夹到 maxCount', G.a7HgTaskPayload('1', () => 999999).body.list[0].it2 === (Number(rows[0].maxCount) || 1));
  ck('1342 进度为 null -> no-progress（没有台账就不发假帧）', reasonOf(G.a7HgTaskPayload('1', () => null)) === 'no-progress');
  ck('1342 未知任务 id 拒绝', reasonOf(G.a7HgTaskPayload('nope')) === 'unknown-id');
  ck('1342 缺省取首行', G.a7HgTaskPayload().body.id === rows[0].ID.trim());
  const all = G.a7HgTaskPayloads();
  ck('1342 全量：行数与配置一致（客户端 renderItem 对每行都 find，缺行即崩）', good(all) && all.body.length === rows.length);
  ck('1342 全量：每行都有 list[0] 且 id 唯一', all.body.every((b) => Array.isArray(b.list) && b.list.length === 1) && new Set(all.body.map((b) => b.id)).size === all.body.length);
  ck('1342 全量：id 全是配置表里的真实 ID', all.body.every((b) => rows.some((x) => x.ID.trim() === b.id)));
  ck('1342 全量：任一行没进度就整体 no-progress', reasonOf(G.a7HgTaskPayloads((row) => (row.ID.trim() === '2' ? null : 0))) === 'no-progress');
}

// ---- 12. 交叉核对：14 号在 HOT 表里都有 resp 定义（否则 ctx.send 会 encode 失败） ----
{
  const hot = JSON.parse(readFileSync(new URL('../proto/hot/msgmap.json', import.meta.url), 'utf8'));
  const old = JSON.parse(readFileSync(new URL('../proto/msgmap.json', import.meta.url), 'utf8'));
  const hotMissing = WANT.filter((id) => !hot.resp[id]);
  const oldMissing = WANT.filter((id) => !old.resp[id]);
  ck('HOT 表 14 号都有 resp 类型', hotMissing.length === 0);
  // 旧表只有 572/573/753 有 resp，其余 11 号必须 isHot() 守卫后才能发（接线文档的硬约束）。
  ck('旧表缺口号正是 11 个 HOT-only 号', oldMissing.length === 11 && [572, 573, 753].every((id) => old.resp[id]));
  ck('572 HOT/OLD 类型不同（Int2StrMsg vs IntStrMsg）', hot.resp['572'] === 'Int2StrMsg' && old.resp['572'] === 'IntStrMsg');
  ck('573 HOT/OLD 类型不同（Int2Msg vs IntMsg）', hot.resp['573'] === 'Int2Msg' && old.resp['573'] === 'IntMsg');
  ck('753 两表同为 IntMsg', hot.resp['753'] === 'IntMsg' && old.resp['753'] === 'IntMsg');
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('unit ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS actpush7-unit' : 'FAIL actpush7-unit');
process.exit(pass === checks.length ? 0 : 1);
