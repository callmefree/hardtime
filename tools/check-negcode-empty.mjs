// tools/check-negcode-empty.mjs — 第246轮 Wave1：负 code 带体帧空帧化防回归守门。
// 背景：verify-proto §8 item3 —— 9,327 帧 code<0 带自身响应体，客户端一律按 S2C_20=ErrorMsg
// 解、errorNum 缺省 0、showErrorByCode(0) 立即 return ⇒ 载荷静默丢弃；F91 已立样板（1210）。
// Wave1 把 8 个 id / 9 处纯空壳拒绝帧的 body 从「空壳对象」改成 null，code=-1 与成功帧不动。
// 本守门用静态字面量锁住：①每处 -1 帧 body=null；②旧空壳串不复现；③同 id 成功帧仍在。
import { readFileSync } from 'node:fs';
const SRC = readFileSync('server/src/index.ts', 'utf8');
let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name); } };

// id -> [新 -1 帧字面量, 禁止复现的旧空壳字面量, code=0 成功帧必须存在的字面量]
const WAVE1 = [
  [566, 'ctx.send(566, null, -1, uuid)', 'ctx.send(566, { list: [] }, -1, uuid)', 'ctx.send(566, shengHenListPayload(p), 0, uuid)'],
  [568, 'ctx.send(568, null, -1, uuid)', 'ctx.send(568, { items: [] }, -1, uuid)', 'ctx.send(568, { items }, 0, uuid)'],
  [565, 'ctx.send(565, null, -1, uuid)', 'ctx.send(565, { items: [] }, -1, uuid)', 'ctx.send(565, { items }, 0, uuid)'],
  [504, 'ctx.send(504, null, -1, uuid)', 'ctx.send(504, { goodOrders: [], orderInfos: [], leftRefreshCount: [] }, -1, uuid)', 'ctx.send(504, body, 0, uuid)'],
  [1910, 'ctx.send(1910, null, -1, uuid)', 'ctx.send(1910, { singleLog: [] }, -1, uuid)', 'ctx.send(1910, body, 0, uuid)'],
  [1917, 'ctx.send(1917, null, -1, uuid)', 'ctx.send(1917, { items: [] }, -1, uuid)', "ctx.send(1917, krPreviewPayload(p, String(d?.str ?? ''), world.allPlayers()), 0, uuid)"],
  [1789, "ctx.send(1789, null, -1, uuid)", "ctx.send(1789, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid)", 'ctx.send(1789, mzTeamPayload(p), ok ? 0 : -1, uuid)'],
  [974, 'ctx.send(974, null, -1, uuid)', 'ctx.send(974, { players: [] }, -1, uuid)', 'ctx.send(974, pkRosterPayload(), 0, uuid)'],
];
for (const [id, neu, old, okFrame] of WAVE1) {
  t(id + ' 拒绝帧 body=null', SRC.includes(neu));
  t(id + ' 旧空壳串不复现', !SRC.includes(old));
  t(id + ' 成功帧字面量仍在', SRC.includes(okFrame));
}
// 568 两处拒绝帧都已改（旧串计数 0 已覆盖），565 OLD 分支 ackCode 不动
t('565 OLD 分支仍走 ackCode', SRC.includes('else ackCode(ctx, 565, -1, uuid);'));
t('F91 样板 1210 未被波及', SRC.includes('ctx.send(1210, null, -1, uuid)'));
console.log('NEGCODE_EMPTY pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
