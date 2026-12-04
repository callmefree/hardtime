// tools/check-motaprehurt.mjs - 第 204 轮：1412 魔塔预伤害提示（纯逻辑）
// 用法：node --experimental-strip-types tools/check-motaprehurt.mjs --unit
// 依据：客户端 GuildMoTaManager S2C_1412 → showDlg(GuildMoTaPreHurtDlg,e)；
//   GuildMoTaPreHurtDlg.refresh 用 lbHurt.string = t.strValue（累计伤害），
//   t.intValue>0 时 timerComp.startTimer(t.intValue) 秒倒计时，到点 onQuit 发 C2S_1415。
// 口径：strValue = 本阶段在魔塔层图内的真实 C2S_111 扣血累计；intValue = MotaState.phaseEndsAt 剩余秒数。
const m = await import('../server/src/modules/shared/guild/mota.ts');

const checks = [];
const ck = (name, cond) => checks.push([name, !!cond]);

// ---- motaPreHurtPayload 归一化 ----
let b = m.motaPreHurtPayload(1234, 567);
ck('payload 正常：strValue 是伤害字符串', b.strValue === '1234');
ck('payload 正常：intValue 是剩余秒', b.intValue === 567);
ck('payload 负数伤害夹 0', m.motaPreHurtPayload(-5, 10).strValue === '0');
ck('payload 负数秒夹 0', m.motaPreHurtPayload(10, -30).intValue === 0);
ck('payload NaN 一律 0', m.motaPreHurtPayload(NaN, NaN).strValue === '0' && m.motaPreHurtPayload(NaN, NaN).intValue === 0);
ck('payload 小数截断', m.motaPreHurtPayload(12.9, 60.7).strValue === '12' && m.motaPreHurtPayload(12.9, 60.7).intValue === 60);
ck('payload 字符串数字可用', m.motaPreHurtPayload('88', '42').strValue === '88' && m.motaPreHurtPayload('88', '42').intValue === 42);
ck('payload 只有 strValue/intValue 两个字段', Object.keys(m.motaPreHurtPayload(1, 1)).sort().join(',') === 'intValue,strValue');

// ---- motaPreHurtTouch：阶段键变化即整份重置 ----
const NOW = 1_800_000_000_000;
const KEY = NOW + 600_000; // 阶段还剩 10 分钟
const p1 = {};
const left1 = m.motaPreHurtTouch(p1, 'fzmtzs_001', NOW, KEY);
ck('touch 首次创建 preHurt', !!p1.preHurt && p1.preHurt.mapId === 'fzmtzs_001');
ck('touch 首次伤害归零', p1.preHurt.damage === 0);
ck('touch 首次剩余秒 = 阶段剩余', left1 === 600);
ck('touch 把剩余秒写回标记', p1.preHurt.left === 600);
ck('touch 记录阶段键', p1.preHurt.key === KEY);

m.motaPreHurtAdd(p1, 75);
ck('add 累计伤害', p1.preHurt.damage === 75);
const left2 = m.motaPreHurtTouch(p1, 'fzmtzs_002', NOW + 60_000, KEY);
ck('同阶段换层不重置伤害', p1.preHurt.damage === 75);
ck('同阶段换层更新 mapId', p1.preHurt.mapId === 'fzmtzs_002');
ck('同阶段剩余秒随时间递减', left2 === 540);

const left3 = m.motaPreHurtTouch(p1, 'fzmtzs_001', NOW + 120_000, KEY + 300_000);
ck('阶段推进后伤害重置', p1.preHurt.damage === 0);
ck('阶段推进后键更新', p1.preHurt.key === KEY + 300_000);
ck('阶段推进后剩余秒重算', left3 === 780);

const pPast = {};
ck('阶段已过期剩余秒为 0', m.motaPreHurtTouch(pPast, 'fzmtzs_001', NOW, NOW - 5000) === 0);
ck('阶段已过期仍创建标记', !!pPast.preHurt);

const pNoKey = {};
ck('无阶段键剩余秒为 0', m.motaPreHurtTouch(pNoKey, 'fzmtzs_001', NOW, 0) === 0);
ck('无阶段键不崩溃', pNoKey.preHurt.key === 0);

// ---- motaPreHurtAdd 边界 ----
const p2 = {};
ck('无标记时 add 返回 0', m.motaPreHurtAdd(p2, 100) === 0);
ck('无标记时 add 不创建字段', !p2.preHurt);
m.motaPreHurtTouch(p2, 'fzmtzs_001', NOW, KEY);
ck('add 返回值是累计值', m.motaPreHurtAdd(p2, 30) === 30 && m.motaPreHurtAdd(p2, 45) === 75);
ck('add 负数被忽略', m.motaPreHurtAdd(p2, -100) === 75);
ck('add NaN 被忽略', m.motaPreHurtAdd(p2, NaN) === 75);
ck('add 小数截断', m.motaPreHurtAdd(p2, 10.9) === 85);
ck('add 空对象不崩溃', m.motaPreHurtAdd(null, 10) === 0 && m.motaPreHurtAdd(undefined, 10) === 0);

// ---- 与 isMoTaMap 的配合：只有层图才记账（调用方口径） ----
ck('fzmtzs_001 属魔塔图', m.isMoTaMap('fzmtzs_001') === true);
ck('fzmt001 预选赛也属魔塔图', m.isMoTaMap('fzmt001') === true);
ck('普通图不属魔塔图', m.isMoTaMap('m1001') === false);

const pass = checks.filter((x) => x[1]).length;
for (const [name, ok] of checks) if (!ok) console.log('FAIL ' + name);
console.log('PASS ' + pass + '/' + checks.length + ' motaprehurt-unit');
if (pass !== checks.length) process.exit(1);
