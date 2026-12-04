// 第 198 轮：1416 纷争魔塔跑马灯 —— 纯逻辑单元探针（不起服）
//
// 覆盖两件事：
//  ① motaNoticePayload 的字段口径（type=1 才带毫秒串，其余必须空串）；
//  ② 1416 的两类阶段事件确实来自 motaTick 的真实跃迁（MATCH→REST 发 type1、REST→SIGN 发 type2）。
import {
  motaNoticePayload, motaEmptyState, motaTick,
  MOTA_NOTICE_REMIND, MOTA_NOTICE_SIGN_OPEN, MOTA_NOTICE_JOIN_OK,
  MOTA_NOTICE_JOIN_REJECT, MOTA_NOTICE_JOIN_REMOVE,
  MOTA_SIGN, MOTA_PRE, MOTA_MATCH, MOTA_REST, MOTA_READY,
} from '../server/src/modules/shared/guild/mota.ts';

const checks = [];
const ck = (tag, name, cond) => checks.push({ tag, name, ok: !!cond });

// ---- ① 常量 ----
ck('const', '五类编号 1..5', MOTA_NOTICE_REMIND === 1 && MOTA_NOTICE_SIGN_OPEN === 2
  && MOTA_NOTICE_JOIN_OK === 3 && MOTA_NOTICE_JOIN_REJECT === 4 && MOTA_NOTICE_JOIN_REMOVE === 5);

// ---- ② payload ----
const p1 = motaNoticePayload(MOTA_NOTICE_REMIND, 120000);
ck('payload', 'type=1 带毫秒串', p1.intValue === 1 && p1.strValue === '120000');
ck('payload', 'type=1 负数夹 0', motaNoticePayload(1, -5).strValue === '0');
ck('payload', 'type=1 NaN 夹 0', motaNoticePayload(1, NaN).strValue === '0');
ck('payload', 'type=1 小数截断', motaNoticePayload(1, 1234.9).strValue === '1234');
ck('payload', 'type=1 缺省 0', motaNoticePayload(1).strValue === '0');
for (const k of [MOTA_NOTICE_SIGN_OPEN, MOTA_NOTICE_JOIN_OK, MOTA_NOTICE_JOIN_REJECT, MOTA_NOTICE_JOIN_REMOVE]) {
  const b = motaNoticePayload(k, 90000);
  ck('payload', 'type=' + k + ' 只读 intValue、strValue 空串', b.intValue === k && b.strValue === '');
}
ck('payload', '未知 kind 原样回传、空串', (() => { const b = motaNoticePayload(99, 5); return b.intValue === 99 && b.strValue === ''; })());
ck('payload', 'kind 字符串归一化', motaNoticePayload('2', 5).intValue === 2);
ck('payload', 'body 不是 null（客户端直接读 intValue）', typeof motaNoticePayload(3) === 'object');

// ---- ③ 阶段跃迁：MATCH → REST 发 type=1，且 leftMs 是剩余毫秒 ----
const NOW = Date.UTC(2026, 10, 19, 12, 0, 0);
const st = motaEmptyState();
st.phase = MOTA_MATCH;
st.ceng = 2;
st.phaseEndsAt = NOW - 1;
ck('tick', '到期返回 true', motaTick(st, NOW) === true);
ck('tick', 'MATCH 结束进 REST', st.phase === MOTA_REST);
ck('tick', 'MATCH 结束 matchCount+1', st.matchCount === 1);
ck('tick', 'MATCH 结束层号 2→3', st.ceng === 3);
const restLeft = Math.max(0, st.phaseEndsAt - NOW);
ck('tick', '进入 REST 的剩余毫秒 >0', restLeft > 0);
const restNotice = motaNoticePayload(MOTA_NOTICE_REMIND, restLeft);
ck('tick', 'REST 事件 = type1 + 剩余毫秒串',
  restNotice.intValue === MOTA_NOTICE_REMIND && restNotice.strValue === String(restLeft));
ck('tick', 'REST 剩余毫秒整除 60000 = 5 分钟（默认 MOTA_REST_MS）',
  Math.round(restLeft / 60000) === 5);

// 未到期不推进
const st2 = motaEmptyState();
st2.phase = MOTA_REST;
st2.phaseEndsAt = NOW + 60000;
ck('tick', '未到期返回 false 且阶段不变', motaTick(st2, NOW) === false && st2.phase === MOTA_REST);

// ---- ④ REST → SIGN 发 type=2（报名开启），并清空报名态 ----
const st3 = motaEmptyState();
st3.guildId = 'g1';
st3.phase = MOTA_REST;
st3.phaseEndsAt = NOW - 1;
st3.guildSign = true;
st3.signPlayers = ['p1', 'p2'];
ck('tick', 'REST 到期返回 true', motaTick(st3, NOW) === true);
ck('tick', 'REST 结束进 SIGN（报名开启）', st3.phase === MOTA_SIGN);
ck('tick', '进 SIGN 清公会报名标记', st3.guildSign === false);
ck('tick', '进 SIGN 清报名名单', st3.signPlayers.length === 0);
ck('tick', 'SIGN 事件 = type2 空串', motaNoticePayload(MOTA_NOTICE_SIGN_OPEN, 0).strValue === '');

// ---- ⑤ 层号回绕 3→1 与阶段顺序 ----
const st4 = motaEmptyState();
st4.phase = MOTA_MATCH;
st4.ceng = 3;
st4.collected = ['flag1'];
st4.phaseEndsAt = NOW - 1;
motaTick(st4, NOW);
ck('tick', '第 3 层打完回绕到第 1 层', st4.ceng === 1);
ck('tick', 'MATCH 结束清战利品', st4.collected.length === 0);

const ORDER = [MOTA_SIGN, MOTA_PRE, MOTA_READY, MOTA_MATCH, MOTA_REST];
const st5 = motaEmptyState();
st5.phase = MOTA_SIGN;
st5.phaseEndsAt = NOW - 1;
const seen = [];
for (let i = 0; i < 5; i++) {
  motaTick(st5, NOW);
  seen.push(st5.phase);
  st5.phaseEndsAt = NOW - 1;
}
ck('tick', '阶段顺序 SIGN→PRE→READY→MATCH→REST',
  seen.join(',') === [MOTA_PRE, MOTA_READY, MOTA_MATCH, MOTA_REST, MOTA_SIGN].join(','));

// ---- ⑥ 汇总 ----
const tags = [...new Set(checks.map((c) => c.tag))];
let pass = 0;
for (const c of checks) {
  if (c.ok) pass++;
  else console.log('FAIL [' + c.tag + '] ' + c.name);
}
const detail = tags.map((t) => t + ' ' + checks.filter((c) => c.tag === t && c.ok).length + '/' + checks.filter((c) => c.tag === t).length).join(' ');
console.log('COVER ' + detail);
console.log((pass === checks.length ? 'PASS ' : 'FAIL ') + pass + '/' + checks.length + ' mota-notice-unit');
process.exit(pass === checks.length ? 0 : 1);
