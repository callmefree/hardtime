#!/usr/bin/env node
// r318 Stage 2a：帮派捐献（C2S_239）单元门禁 —— 只读表 + 纯函数，不起服、不碰设备。
//
// 为什么单独立一条：r290 §5 P0-3 的三个断点（数值写死、无每日次数、无资金上限）全部是纯逻辑，
// 用 e2e 验一次只能覆盖「捐一次成功」，覆盖不到「第 11 次必须被拒」「跨日必须重置」「老档缺字段不能崩」
// 这几条最容易回归的分支。这里把 Familydonateitem / FamilyConstData.maxMoney 的每个字段都钉住。
//
// 判据：
//   ① 表口径：Familydonateitem 两行（10002 扣 500/贡献 50/资金 100/每日 10；10004 扣 50/贡献 250/资金 500/每日 8）；
//   ② 扣款与加资金严格等于表值（不再有写死的 1000/100）；
//   ③ 每日次数上限：第 everyCount+1 次必须 reason='day-limit'，且不扣钱不再加资金；
//   ④ 跨日重置：donateDay.dayKey 变化后次数归零、可再捐；
//   ⑤ 向后兼容：老档没有 donateDay（甚至没有 donate）时能正常工作，且不写坏老字段；
//   ⑥ 资金上限：FamilyConstData.maxMoney=6720000 时 guild.money 被夹住；
//   ⑦ TH008 联动：'donate' 事件键必须命中 TH008（服务端 dailyPush(ctx,'donate') 依赖它）。
//
// 用法：node --experimental-strip-types tools/check-guilddonate.mjs --unit
import { donateDayOf, donateRowOf, donateRows, familyMaxMoney, guildDonate } from '../server/src/modules/guild/guild.ts';
import { dailyDefs, dailyOnEvent } from '../server/src/modules/shared/task/dailytask.ts';

const fails = [];
let pass = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; return; }
  fails.push(name + (extra ? ' :: ' + extra : ''));
  console.log('FAIL ' + name + (extra ? ' :: ' + extra : ''));
};

const mkGuild = (over = {}) => ({
  id: 'g-test', name: '测试帮派', lv: 1, money: 0, notice: '', members: [{ id: 'pl1', name: 'A', lv: 16, vocation: 1, rank: 1, zhanli: 1000, weekCount: 0, tatalContributor: 0, gongXian: 0 }],
  ...over,
});
const mkPlayer = (over = {}) => ({ id: 'pl1', name: 'A', money: 100000, gold: 10000, guild: mkGuild(), ...over });

// ① 表口径
const rows = donateRows();
ok('Familydonateitem 读到 2 行', rows.length === 2, 'n=' + rows.length);
const r1 = donateRowOf(10002);
const r2 = donateRowOf(10004);
ok('绑金行 = 扣 500 / 贡献 50 / 资金 100 / 每日 10', !!r1 && r1.count === 500 && r1.contribute === 50 && r1.money === 100 && r1.everyCount === 10, JSON.stringify(r1));
ok('绑钻行 = 扣 50 / 贡献 250 / 资金 500 / 每日 8', !!r2 && r2.count === 50 && r2.contribute === 250 && r2.money === 500 && r2.everyCount === 8, JSON.stringify(r2));
ok('未知 type 无可捐行', donateRowOf(99999) === null);
ok('FamilyConstData.maxMoney = 6720000', familyMaxMoney() === 6720000, 'got=' + familyMaxMoney());

// ② 一次捐献：严格按表扣款/加资金/加贡献
const now = Date.now();
let p = mkPlayer();
const before = p.money;
const d1 = guildDonate(p, 10002, now);
ok('首次捐献成功', d1.ok === true, JSON.stringify(d1));
ok('扣款 = 表的 count(500)', p.money === before - 500, 'money=' + p.money + ' before=' + before);
ok('帮派资金 += 表的 money(100)', p.guild.money === 100, 'guildMoney=' + p.guild.money);
ok('贡献 += 表的 contribute(50)', (p.guild.members[0].gongXian ?? 0) === 50 && p.guild.members[0].tatalContributor === 50, JSON.stringify(p.guild.members[0]));
ok('当日次数记到 donateDay.counts["1"]=1', Number(d1.used) === 1 && Number(p.guild.donateDay?.counts?.['1']) === 1, JSON.stringify(p.guild.donateDay));
ok('老字段 donate.money 仍累加（240/258 读它）', Number(p.guild.donate?.money) === 1, JSON.stringify(p.guild.donate));

// ③ 每日次数上限
for (let i = 0; i < 9; i++) guildDonate(p, 10002, now);
const over = guildDonate(p, 10002, now);
ok('第 11 次捐献被拒（reason=day-limit）', over.ok === false && over.reason === 'day-limit', JSON.stringify(over));
ok('被拒时不再扣款', p.money === before - 500 * 10, 'money=' + p.money);
ok('被拒时不再加资金', p.guild.money === 100 * 10, 'guildMoney=' + p.guild.money);
ok('被拒时当日次数不再增长', Number(p.guild.donateDay?.counts?.['1']) === 10, JSON.stringify(p.guild.donateDay));

// 绑钻行独立计数（8 次上限，与绑金行互不影响）
let p2 = mkPlayer();
for (let i = 0; i < 8; i++) guildDonate(p2, 10004, now);
const g2 = guildDonate(p2, 10004, now);
ok('绑钻第 9 次被拒（上限 8，与绑金分开计）', g2.ok === false && g2.reason === 'day-limit', JSON.stringify(g2));
ok('绑钻 8 次后资金 += 500*8', p2.guild.money === 4000, 'guildMoney=' + p2.guild.money);

// ④ 跨日重置
const tomorrow = now + 86400000;
const nx = guildDonate(p, 10002, tomorrow);
ok('跨日后再捐成功（次数按本地日重置）', nx.ok === true, JSON.stringify(nx));
ok('跨日后 donateDay.dayKey 换新且计数从 1 起', p.guild.donateDay?.dayKey !== undefined && Number(p.guild.donateDay?.counts?.['1']) === 1, JSON.stringify(p.guild.donateDay));

// ⑤ 向后兼容（老 world.json：没有 donateDay，甚至没有 donate）
let legacy = mkPlayer({ guild: mkGuild({ donate: undefined, donateDay: undefined }) });
const lg = guildDonate(legacy, 10002, now);
ok('老档（无 donateDay/donate）首次捐献不崩且成功', lg.ok === true, JSON.stringify(lg));
ok('老档被惰性补上 donateDay', !!legacy.guild.donateDay && legacy.guild.donateDay.dayKey.length === 10, JSON.stringify(legacy.guild.donateDay));
ok('老档 donate 也被惰性补上', Number(legacy.guild.donate?.money) === 1, JSON.stringify(legacy.guild.donate));
let broken = mkPlayer({ guild: mkGuild({ donateDay: { dayKey: '', counts: null } }) });
ok('donateDay 形状坏掉（counts=null）也能自愈', guildDonate(broken, 10002, now).ok === true);
ok('donateDayOf 幂等（同一天多次调用不重置）', (() => {
  const g = mkGuild();
  donateDayOf(g, now); g.donateDay.counts['1'] = 3;
  donateDayOf(g, now);
  return Number(g.donateDay.counts['1']) === 3;
})());

// ⑥ 资金上限
const cap = familyMaxMoney();
let rich = mkPlayer({ guild: mkGuild({ money: cap - 50 }) });
const rc = guildDonate(rich, 10002, now);
ok('帮派资金夹在 maxMoney 上（不溢出）', rc.ok === true && rich.guild.money === cap, 'money=' + rich.guild.money + ' cap=' + cap);

// ⑦ TH008 联动：'donate' 事件键命中 TH008
const th8 = dailyDefs().find((d) => d.id === 'TH008');
ok('TH008 条件 = F_GuildJXCount', String(th8?.finishCondition) === 'F_GuildJXCount', String(th8?.finishCondition));
const fakeP = { daily: { dayKey: 'x', rows: {} } };
const evRows = dailyOnEvent(fakeP, 'donate', now);
ok("dailyOnEvent('donate') 命中 TH008（且只 1 行）", evRows.length === 1 && evRows[0].id === 'TH008', JSON.stringify(evRows));
ok('TH008 进度 it2=1（目标 1 次，一次捐献即完成）', (evRows[0]?.list?.[0]?.it2 ?? 0) === 1 && Number(evRows[0]?.status) === 2, JSON.stringify(evRows[0]));
ok('其它事件键不会误命中 TH008', dailyOnEvent({ daily: { dayKey: 'x', rows: {} } }, 'signin', now).every((r) => r.id !== 'TH008'));

// ⑧ 其余 5 条未接线日常的事件键 → 行映射（r318 Stage 2a 一次钉住，防止键名写错/dailyDefs 变化）
// P6-2：官方 1.0.486 把 TH009（dianjin）标成隐藏日常（lv=99999999）、换成 TH010 上线，
// 所以「dianjin 命中哪一行」改为从当前表里现查，而不是写死 1.0.482 的 TH009。
const expectKey = { TH001: 'signin', TH011: 'embassy', TH012: 'huozhan', TH013: 'forge' };
for (const [id, key] of Object.entries(expectKey)) {
  const got = dailyOnEvent({ daily: { dayKey: 'x', rows: {} } }, key, now).map((r) => r.id);
  ok(`事件键 ${key} 命中 ${id}`, got.includes(id) && got.length === 1, 'got=' + got.join(','));
}
// 1.0.486 里 dianjin 对应的上线日常从 TH009 换成 TH010（TH009 被标 lv=99999999 隐藏），
// 用 EVENT_BY_COND 同口径从 dailyDefs 里现找，不写死 id。
// 1.0.486 把唯一的 F_Dianjin 行 TH009 标成隐藏（lv=99999999），dianjin 日常本版不再上线：
// 上线就必须命中且只命中该行；不上线就必须一行都不命中（两种版本都有明确结论，不静默放行）。
const dianjinId = (dailyDefs().find((d) => String(d.raw?.finishCondition ?? d.finishCondition ?? '') === 'F_Dianjin') ?? {}).id ?? '';
const dianjinHit = dailyOnEvent({ daily: { dayKey: 'x', rows: {} } }, 'dianjin', now).map((r) => r.id).join(',');
ok(`事件键 dianjin ${dianjinId ? '命中上线日常 ' + dianjinId : '本版无上线日常（1.0.486 TH009 已隐藏）'}`,
  dianjinId ? dianjinHit === dianjinId : dianjinHit === '', 'got=' + dianjinHit);

console.log(fails.length ? 'GUILD_DONATE_UNIT FAIL pass=' + pass + ' fail=' + fails.length : 'GUILD_DONATE_UNIT OK pass=' + pass + ' fail=0');
process.exit(fails.length ? 1 : 0);
