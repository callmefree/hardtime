#!/usr/bin/env node
/**
 * Batch-A6 unit 探针：server/src/actpush.ts（13 个纯 S2C 号）
 *   node --experimental-strip-types tools/check-actpush.mjs --unit
 * 断言覆盖：表规模实测值 / 正常路径 / 非法输入 / “客户端会直接读的字段必须非空”不变量。
 * 不联网、不连端口、不起服务：纯函数调用。
 */
import { pathToFileURL } from 'node:url';
import { serverSources } from './lib/server-src.mjs';

// ── 定位：按 rel 后缀在 server/src 全树里找，不写死路径（6E 根目录下沉实测假红）──────────
// 先精确后缀（当前布局），找不到再退到 basename（文件再下沉/改名目录时仍能命中）；
// 两种都命中不到 / 命中多个 ⇒ 直接红，绝不静默跳过（旧版 readFileSync 硬路径在搬家后抛 ENOENT 或读错文件）。
const ACTPUSH_REL = 'modules/shared/activity/actpush.ts';
const ACTPUSH_BASE = '/actpush.ts';
function locateActpush(sources) {
  const exact = sources.filter((s) => s.rel.endsWith(ACTPUSH_REL));
  if (exact.length === 1) return exact[0];
  const byBase = sources.filter((s) => s.rel.endsWith(ACTPUSH_BASE));
  if (byBase.length === 1) return byBase[0];
  return null;
}
const actpushFile = locateActpush(serverSources());
if (!actpushFile) {
  console.log('FAIL actpush-unit: server/src 下无法唯一定位 actpush.ts（rel 后缀 / basename 均未命中）');
  process.exit(1);
}
const m = await import(pathToFileURL(actpushFile.file).href);

const rows = [];
const ck = (name, cond) => rows.push([name, !!cond]);
const eq = (name, got, want) => rows.push([name, JSON.stringify(got) === JSON.stringify(want) ? true : 'got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)]);

const NOW_CLOSED = Date.parse('2026-11-19T00:00:00+08:00'); // 系统当前时间：外域活动窗口已过
const NOW_OPEN = Date.parse('2025-12-01T00:00:00+08:00'); // 落在 yuanzhengwaiyu_huodong 的 2025-11-14 → 2026-06-15 内

// ── A. 表规模与元信息（实测值，钉死配置表） ──────────────────────────────
const sizes = m.apTableSizes();
ck('A01 AP_MSG_IDS 长度 = 13', m.AP_MSG_IDS.length === 13);
ck('A02 AP_MSG_IDS 恰为 13 个目标号', [475, 478, 479, 1612, 1575, 1580, 1584, 1586, 1703, 1761, 1864, 1889, 1908].every((i) => m.AP_MSG_IDS.includes(i)));
ck('A03 AP_HOT_ONLY 长度 = 10', m.AP_HOT_ONLY.length === 10);
ck('A04 475/478/479 不在 AP_HOT_ONLY（两表都有 resp）', ![475, 478, 479].some((i) => m.AP_HOT_ONLY.includes(i)));
ck('A05 apNeedsHot(475) === false', m.apNeedsHot(475) === false);
ck('A06 apNeedsHot(1575) === true', m.apNeedsHot(1575) === true);
ck('A07 apNeedsHot(1612) === true', m.apNeedsHot(1612) === true);
ck('A08 GiftData 数据行 = 432', sizes.giftData === 432);
ck('A09 GiftData type=4 行数 = 3', sizes.giftShouChong === 3);
ck('A10 GiftData type=38 行数 = 3', sizes.giftTbcShouChong === 3);
ck('A11 RechargeData 数据行 = 496', sizes.rechargeData === 496);
ck('A12 RechargeData magicPars 非空 = 60', sizes.rechargeDiscount === 60);
ck('A13 WYHDAdventureData 数据行 = 71', sizes.advAll === 71);
ck('A14 WYHDAdventureData 非 ignore 行 = 67', sizes.advVisible === 67);
ck('A15 WYHDAdventureData affiliation 去重 = 5 张图', sizes.advMaps === 5);
ck('A16 WYHDDailyDayData = 14', sizes.dailyDay === 14);
ck('A17 WYHDDailyWeekData = 5', sizes.dailyWeek === 5);
ck('A18 LeiChongData = 6', sizes.leiChong === 6);
ck('A19 LabourDayGift3Data = 16', sizes.labourGift3 === 16);
ck('A20 actRobotPayload(apr) 行数 = 3', sizes.aprRobot === 3);
ck('A21 actRobotPayload(hy) 行数 = 3', sizes.hyRobot === 3);
ck('A22 外域窗口 opentime(秒) = 1763136000', sizes.wyhdStartSec === 1763136000);
ck('A23 外域窗口 endtime(秒) = 1781539199', sizes.wyhdEndSec === 1781539199);
ck('A24 apGiftRowCount(4) === 3', m.apGiftRowCount(4) === 3);
ck('A25 apGiftRowCount(38) === 3', m.apGiftRowCount(38) === 3);
ck('A26 apRechargeDiscountIds() 长度 = 60 且全部非空', m.apRechargeDiscountIds().length === 60 && m.apRechargeDiscountIds().every((x) => x !== ''));

// ── B. 外域活动窗口（秒 → 毫秒，过期即关闭） ─────────────────────────────
const wClosed = m.apWyhdWindow(NOW_CLOSED);
const wOpen = m.apWyhdWindow(NOW_OPEN);
ck('B01 2026-11 窗口 open === false（过期即关闭，真实态）', wClosed.ok && wClosed.payload.open === false);
ck('B02 2025-12 窗口 open === true', wOpen.ok && wOpen.payload.open === true);
ck('B03 endMs 是绝对毫秒（> 1e12）', wOpen.ok && wOpen.payload.endMs === 1781539199000);
ck('B04 startMs = 1763136000000（秒 *1000）', wOpen.ok && wOpen.payload.startMs === 1763136000000);
const p1575c = m.apWyhdOpenPush(NOW_CLOSED);
const p1575o = m.apWyhdOpenPush(NOW_OPEN);
ck('B05 关闭态 1575 it1 === 0', p1575c.ok && p1575c.payload.it1 === 0);
ck('B06 开启态 1575 it1 === 1', p1575o.ok && p1575o.payload.it1 === 1);
ck('B07 1575 载荷只含 it1 且为数字', p1575o.ok && typeof p1575o.payload.it1 === 'number' && Object.keys(p1575o.payload).length === 1);

// ── C. 登录推送计划（1575 → 1586 → 1580，顺序敏感） ─────────────────────
const pushesClosed = m.apLoginPushes(undefined, NOW_CLOSED);
const pushesOpen = m.apLoginPushes({ wyhd: { adv: [], daily: [] } }, NOW_OPEN);
eq('C01 关闭态只推 1575 一帧', pushesClosed.map((x) => x.id), [1575]);
ck('C02 关闭态 1575 体 it1===0', pushesClosed[0].body.it1 === 0);
eq('C03 开启态顺序 1575→1586→1580', pushesOpen.map((x) => x.id), [1575, 1586, 1580]);
const snap = pushesOpen.find((x) => x.id === 1586);
ck('C04 1586 list 行数 = 67（非 ignore 全量）', snap && snap.body.list.length === 67);
ck('C05 1586 每行 id 非空字符串（客户端按 id 回表取 finishCondition）', snap && snap.body.list.every((r) => typeof r.id === 'string' && r.id.length > 0));
ck('C06 1586 每行 status ∈ {1,3}', snap && snap.body.list.every((r) => r.status === 1 || r.status === 3));
ck('C07 1586 每行 list 至少 1 行且 it2 是数字（进度显示读 list[0].it2）', snap && snap.body.list.every((r) => Array.isArray(r.list) && r.list.length >= 1 && typeof r.list[0].it2 === 'number'));
ck('C08 1586 list 非空（initMaoXian 尾部 0!=t.length 不判空）', snap && snap.body.list.length > 0);
ck('C09 1586 endTime = 1781539199000（毫秒，同 1579 口径）', snap && snap.body.endTime === 1781539199000);
ck('C10 1586 不含 ignore=1 行 WY00007a', snap && !snap.body.list.some((r) => r.id === 'WY00007a'));
ck('C11 1586 含配置行 WY00001（id 必须能在 WYHDAdventureData 查到）', snap && snap.body.list.some((r) => r.id === 'WY00001'));
ck('C12 1586 外层字段齐全 poolNum/weekIndex/shareWeekReward', snap && 'poolNum' in snap.body && 'weekIndex' in snap.body && 'shareWeekReward' in snap.body);
const snap2 = m.apWyhdAdvSnapshot({ wyhd: { adv: ['WY00001'] } }, NOW_OPEN);
ck('C13 已领行 status 变 3', snap2.ok && snap2.payload.list.find((r) => r.id === 'WY00001').status === 3);
ck('C14 未领行仍为 1', snap2.ok && snap2.payload.list.find((r) => r.id !== 'WY00001').status === 1);
const p1580 = pushesOpen.find((x) => x.id === 1580);
ck('C15 1580 id 非空（客户端 id 不判空，但空 id 是无意义帧）', p1580 && typeof p1580.body.id === 'string' && p1580.body.id.length > 0);
ck('C16 1580 status === 2（还有未领的每日任务 ⇒ 点亮红点）', p1580 && p1580.body.status === 2);

// ── D. 首充登录载荷（S2C_4 shouChongStatus / tbcShouChongStatus） ────────
const login = m.apShouChongLogin();
ck('D01 apShouChongLogin().ok', login.ok === true);
const sc = login.ok ? login.payload.shouChongStatus : [];
const tbc = login.ok ? login.payload.tbcShouChongStatus : [];
ck('D02 shouChongStatus 行数 = 3（= ShouChongDlg 的 3 个页签）', sc.length === 3);
ck('D03 tbcShouChongStatus 行数 = 3', tbc.length === 3);
ck('D04 每行 str 非空（客户端 getData(GiftData,str) 后直接读 .price）', sc.every((r) => typeof r.str === 'string' && r.str.length > 0) && tbc.every((r) => typeof r.str === 'string' && r.str.length > 0));
eq('D05 首充 str = 201/202/203', sc.map((r) => r.str), ['201', '202', '203']);
eq('D06 TBC 首充 str = 303000/303001/303002', tbc.map((r) => r.str), ['303000', '303001', '303002']);
ck('D07 每行 ints 长度 = 3（超出会 getChild(null) 抛错）', sc.every((r) => r.ints.length === 3) && tbc.every((r) => r.ints.length === 3));
ck('D08 ints 取值 ∈ {-1,0,1,2}', [...sc, ...tbc].every((r) => r.ints.every((v) => [-1, 0, 1, 2].includes(v))));
ck('D09 缺省全 -1（hasRecharge=false ⇒ 充值按钮隐藏）', sc.every((r) => r.ints.every((v) => v === -1)));
const led = m.apShouChongLogin({ slots: { '201': [1, 0, -1] } });
ck('D10 传入 slots 台账后生效', led.ok && JSON.stringify(led.payload.shouChongStatus[0].ints) === '[1,0,-1]');
const badLen = m.apShouChongRows(4, { slots: { '201': [1, 0] } });
ck('D11 非法：slots 长度 2 ⇒ bad-slot', badLen.ok === false && badLen.reason === 'bad-slot');
const badVal = m.apShouChongRows(4, { slots: { '201': [1, 0, 5] } });
ck('D12 非法：slots 值 5 ⇒ bad-slot', badVal.ok === false && badVal.reason === 'bad-slot');
const noType = m.apShouChongRows(4242, {});
ck('D14 非法：GiftData 无 type=4242 的行 ⇒ no-config', noType.ok === false && noType.reason === 'no-config');

// ── E. 475 IntStrMsg ────────────────────────────────────────────────────
const p475 = m.apRechargeOkPush(201);
ck('E01 475(201) ok', p475.ok === true);
ck('E02 475 intValue 是数字 201（客户端 p.getData(GiftData,a+"")）', p475.ok && p475.payload.intValue === 201 && typeof p475.payload.intValue === 'number');
ck('E03 475 strValue 非空且 = GiftData.id 串', p475.ok && p475.payload.strValue === '201');
const p475tbc = m.apRechargeOkPush(303000);
ck('E04 475(303000) type=38 也合法（TBC 首充）', p475tbc.ok === true && p475tbc.payload.intValue === 303000);
const p475zero = m.apRechargeOkPush(0);
ck('E05 475(0) 合法（0 = 不触发状态迁移）', p475zero.ok === true && p475zero.payload.intValue === 0);
const p475bad = m.apRechargeOkPush(1);
ck('E06 非法：475(1) GiftData.type=1 ⇒ bad-type（客户端两个分支都不命中）', p475bad.ok === false && p475bad.reason === 'bad-type');
const p475miss = m.apRechargeOkPush(999999);
ck('E07 非法：475(999999) 不在 GiftData ⇒ no-row（否则 t.type 抛 TypeError）', p475miss.ok === false && p475miss.reason === 'no-row');
const p475nan = m.apRechargeOkPush('abc');
ck('E08 非法：475("abc") ⇒ no-row', p475nan.ok === false && p475nan.reason === 'no-row');

// ── F. 478 / 1612 Int2StrMsg ────────────────────────────────────────────
const p478 = m.apShouChongSlotPush(201, 0, 1);
ck('F01 478(201,0,1) ok', p478.ok === true);
ck('F02 478 strValue === "201"（必须与登录行 str 逐字相等，否则静默丢弃）', p478.ok && p478.payload.strValue === '201');
ck('F03 478 intValue = 槽位 0，intValue2 = 1', p478.ok && p478.payload.intValue === 0 && p478.payload.intValue2 === 1);
const p1612 = m.apShouChongSlotPush(303000, 2, 2, true);
ck('F04 1612(303000,2,2,tbc) ok', p1612.ok === true && p1612.payload.intValue2 === 2);
const p478tbc = m.apShouChongSlotPush(303000, 0, 1, false);
ck('F05 非法：478 用 TBC 行（type 38）⇒ bad-type', p478tbc.ok === false && p478tbc.reason === 'bad-type');
const p1612sc = m.apShouChongSlotPush(201, 0, 1, true);
ck('F06 非法：1612 用首充行（type 4）⇒ bad-type', p1612sc.ok === false && p1612sc.reason === 'bad-type');
const slotHi = m.apShouChongSlotPush(201, 3, 1);
ck('F07 非法：槽位 3（超出 0..2）⇒ bad-slot', slotHi.ok === false && slotHi.reason === 'bad-slot');
const slotNeg = m.apShouChongSlotPush(201, -1, 1);
ck('F08 非法：槽位 -1 ⇒ bad-slot', slotNeg.ok === false && slotNeg.reason === 'bad-slot');
const valBad = m.apShouChongSlotPush(201, 0, 3);
ck('F09 非法：状态值 3（不在 -1/0/1/2）⇒ bad-value', valBad.ok === false && valBad.reason === 'bad-value');
const idMiss = m.apShouChongSlotPush(999999, 0, 1);
ck('F10 非法：id 不在 GiftData ⇒ no-row', idMiss.ok === false && idMiss.reason === 'no-row');

// ── G. 479 IdsMsg ───────────────────────────────────────────────────────
const p479 = m.apRechargeGiftStatePush(['2001']);
ck('G01 479(["2001"]) ok', p479.ok === true);
eq('G02 strs = ["2001"]（十进制串）', p479.ok ? p479.payload.strs : null, ['2001']);
const p479empty = m.apRechargeGiftStatePush();
ck('G03 479() 空列表合法（= 一次都没用过折扣）', p479empty.ok === true && p479empty.payload.strs.length === 0);
const p479dup = m.apRechargeGiftStatePush(['2001', '2001']);
ck('G04 479 重复 id 去重为 1 条', p479dup.ok === true && p479dup.payload.strs.length === 1);
const p479miss = m.apRechargeGiftStatePush(['12345']);
ck('G05 非法：id 不在 RechargeData ⇒ no-row', p479miss.ok === false && p479miss.reason === 'no-row');
const p479bad = m.apRechargeGiftStatePush(['99999']);
ck('G06 非法：magicPars 为空的行（99999）⇒ bad-row（推过去永远不命中角标）', p479bad.ok === false && p479bad.reason === 'bad-row');
ck('G07 479 strs 每个元素都是非空串', p479.ok && p479.payload.strs.every((x) => typeof x === 'string' && x.length > 0));

// ── H. 1580 外域每日红点 ────────────────────────────────────────────────
const red = m.apWyhdDailyRedPush({ wyhd: { daily: [] } });
ck('H01 1580 还有未领 ⇒ status === 2', red.ok && red.payload.status === 2);
ck('H02 1580 id 非空（Accepttask 行的身份）', red.ok && typeof red.payload.id === 'string' && red.payload.id.length > 0);
const allDaily = Array.from({ length: 14 }, (_, i) => 'WY' + String(i + 1).padStart(3, '0'));
const redDone = m.apWyhdDailyRedPush({ wyhd: { daily: allDaily } });
ck('H03 1580 14 个全领完 ⇒ status === 0（客户端 n=false 不点亮）', redDone.ok && redDone.payload.status === 0);
ck('H04 1580 list 是数组（Accepttask 字段类型稳定）', red.ok && Array.isArray(red.payload.list));

// ── I. 1584 单条探险行 ──────────────────────────────────────────────────
const r1584 = m.apWyhdAdvRowPush({ wyhd: { adv: ['WY00001'] } }, 'WY00001');
ck('I01 1584 已领行 status === 3', r1584.ok && r1584.payload.status === 3);
const r1584b = m.apWyhdAdvRowPush({}, 'WY00001');
ck('I02 1584 未领行 status === 1', r1584b.ok && r1584b.payload.status === 1);
ck('I03 1584 行 id 非空且 = 入参', r1584b.ok && r1584b.payload.id === 'WY00001');
ck('I04 1584 行 list 至少 1 行（renderBottomItem 读 list[0].it2）', r1584b.ok && r1584b.payload.list.length >= 1);
const r1584ign = m.apWyhdAdvRowPush({}, 'WY00007a');
ck('I05 非法：ignore=1 的行不下发 ⇒ no-row', r1584ign.ok === false && r1584ign.reason === 'no-row');
const r1584miss = m.apWyhdAdvRowPush({}, 'NOPE');
ck('I06 非法：未知 id ⇒ no-row（id 必须已在 maoxianInfo 里）', r1584miss.ok === false && r1584miss.reason === 'no-row');

// ── J. 1703 / 1761 / 1864 / 1889（Accepttask 单行） ─────────────────────
// 1703 读 MTLeiChongData（yjTaskRowOf('mt')），不是通用 LeiChongData（a001 那套）—— 旧版断 a001 是预存假红。
const mt = m.apMtLeiChongRow('1', 2);
ck('J01 1703("1",2) ok 且 id = MTLeiChongData.id', mt.ok && mt.payload.id === '1' && mt.payload.status === 2);
const mtMiss = m.apMtLeiChongRow('zzz', 2);
ck('J02 非法：1703("zzz") 不在 MTLeiChongData ⇒ no-row（findIndex -1 整帧丢弃）', mtMiss.ok === false && mtMiss.reason === 'no-row');
const mtStat = m.apMtLeiChongRow('1', 9);
ck('J03 非法：1703 status 9 ⇒ bad-status', mtStat.ok === false && mtStat.reason === 'bad-status');
const lb = m.apLabourGift3Row('1', 3);
ck('J04 1761("1",3) ok', lb.ok && lb.payload.id === '1' && lb.payload.status === 3);
const lbMiss = m.apLabourGift3Row('99', 1);
ck('J05 非法：1761("99") 超出 1..16 ⇒ no-row', lbMiss.ok === false && lbMiss.reason === 'no-row');
const apr = m.apAprYuanJingRow('apr-task-2', 2);
ck('J06 1864(apr-task-2,2) ok', apr.ok && apr.payload.id === 'apr-task-2' && apr.payload.status === 2);
const aprMiss = m.apAprYuanJingRow('apr-task-4', 2);
ck('J07 非法：1864 只有 apr-task-1..3 ⇒ no-row', aprMiss.ok === false && aprMiss.reason === 'no-row');
const hy = m.apHyYuanJingRow('hy-task-3', 1);
ck('J08 1889(hy-task-3,1) ok', hy.ok && hy.payload.id === 'hy-task-3');
const hyMiss = m.apHyYuanJingRow('apr-task-1', 2);
ck('J09 非法：1889 用 apr 的 id ⇒ no-row（camp 不混用）', hyMiss.ok === false && hyMiss.reason === 'no-row');
ck('J10 1703/1761/1864/1889 的 list 字段恒为数组', [mt, lb, apr, hy].every((r) => r.ok && Array.isArray(r.payload.list)));
ck('J11 Accepttask 行 id 恒为非空字符串', [mt, lb, apr, hy].every((r) => r.ok && typeof r.payload.id === 'string' && r.payload.id.length > 0));
ck('J12 非法：status 非数字 ⇒ bad-status', m.apAprYuanJingRow('apr-task-1', 'x').ok === false);

// ── K. 1908 CombatLogList（形状校验；不接线） ───────────────────────────
const c1908 = m.apCombatLogListPush(['p1']);
ck('K01 1908(["p1"]) ok', c1908.ok === true && c1908.payload.list.length === 1);
ck('K02 1908 playerId 非空', c1908.ok && c1908.payload.list[0].playerId === 'p1');
const c1908empty = m.apCombatLogListPush([]);
ck('K03 非法：空输入 ⇒ no-source（无日志源时不发，避免覆盖客户端 combatList）', c1908empty.ok === false && c1908empty.reason === 'no-source');
const c1908dup = m.apCombatLogListPush(['p1', 'p1']);
ck('K04 非法：重复 playerId ⇒ dup-id', c1908dup.ok === false && c1908dup.reason === 'dup-id');
const c1908blank = m.apCombatLogListPush(['']);
ck('K05 非法：空串 playerId ⇒ bad-id', c1908blank.ok === false && c1908blank.reason === 'bad-id');
ck('K06 1908 不伪造日志：list 内 CombatLog 数组恒空', c1908.ok && c1908.payload.list.every((p) => Array.isArray(p.list) && p.list.length === 0));

// ── L. 结构性不变量 ─────────────────────────────────────────────────────
// 源文本来自上面按 rel 后缀定位到的同一份文件（不再 readFileSync 硬路径）。
const src = actpushFile.src;
// 解析 import 语句取模块说明符：支持多行 import 与 import type。旧版按 ^import .*$ 逐行匹配：
// 多行 import 的首行「import {」必不命中白名单 ⇒ 假红；0 条 import 时 .every 恒真 ⇒ 假绿。
const importSpecs = [...src.matchAll(/^import\s+(?:type\s+)?(?:[^'";]*?\bfrom\s+)?'([^']+)'/gm)].map((x) => x[1]);
const ALLOWED_IMPORT = /^node:fs$|(?:^|\/)(wyhd|mt|labourday|activities|store)\.ts$/;
const badImports = importSpecs.filter((s) => !ALLOWED_IMPORT.test(s));
ck('L02a actpush.ts 至少 1 条 import（0 条 ⇒ 白名单断言恒真；专抓「搬成 re-export 空壳」）', importSpecs.length > 0);
ck('L01 actpush.ts 不 import index.ts（避免成环；前置 importSpecs 非空）', importSpecs.length > 0 && !importSpecs.some((s) => /(^|\/)index\.ts$/.test(s)));
ck('L02 actpush.ts 只 import node:fs 与既有纯逻辑模块（' + importSpecs.length + ' 条全部命中允许清单）', importSpecs.length > 0 && badImports.length === 0);
ck('L03 actpush.ts 无网络/端口调用（不 import node:net/ws/http）', !/node:(net|http|https)|\bnew WebSocket\b/.test(src));
ck('L04 所有构造器失败时返回 reason 而不是抛错', [m.apRechargeOkPush(1), m.apShouChongSlotPush(201, 9, 1), m.apRechargeGiftStatePush(['12345']), m.apCombatLogListPush([])].every((r) => r.ok === false && typeof r.reason === 'string'));
ck('L05 失败载荷不带 payload 字段（调用方不会误发）', [m.apRechargeOkPush(1), m.apCombatLogListPush([])].every((r) => !('payload' in r)));

// ── 汇总 ────────────────────────────────────────────────────────────────
let pass = 0;
const fails = [];
for (const [name, ok] of rows) {
  if (ok === true) pass++;
  else {
    fails.push(name + (typeof ok === 'string' ? ' [' + ok + ']' : ''));
    console.log('FAIL ' + name + (typeof ok === 'string' ? '  ' + ok : ''));
  }
}
const total = rows.length;
if (pass === total) {
  console.log('unit ' + pass + '/' + total + ' PASS actpush-unit');
  process.exit(0);
}
for (const f of fails) console.log('  - ' + f);
console.log('unit ' + pass + '/' + total + ' FAIL actpush-unit');
process.exit(1);
