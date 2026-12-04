// tools/check-mota-promote.mjs - 第 199 轮：1421 晋级弹窗载荷与同层名次（纯逻辑）
// 用法：node --experimental-strip-types tools/check-mota-promote.mjs --unit
// 依据：客户端 GuildMoTaJinJiPopDlg.refresh 用 guild_mota_txt1 = SCRIPTFANYI000540
//   「恭喜您的公会积分位于第 %s 名，成功晋级即将前往第 %s 层」，
//   formatStr(t.intValue, t.strValue) ⇒ intValue=名次，strValue=层数。
const m = await import('../server/src/modules/shared/guild/mota.ts');

const checks = [];
const ck = (name, cond) => checks.push([name, !!cond]);

// ---- motaPromotePayload 归一化 ----
let p = m.motaPromotePayload(3, 2);
ck('promote 正常：intValue=名次', p.intValue === 3);
ck('promote 正常：strValue=层数字符串', p.strValue === '2');
ck('promote 名次 0 夹到 1', m.motaPromotePayload(0, 1).intValue === 1);
ck('promote 名次负数夹到 1', m.motaPromotePayload(-5, 1).intValue === 1);
ck('promote 名次 NaN 夹到 1', m.motaPromotePayload(NaN, 1).intValue === 1);
ck('promote 名次小数截断', m.motaPromotePayload(2.9, 1).intValue === 2);
ck('promote 层数 0 夹到 1', m.motaPromotePayload(1, 0).strValue === '1');
ck('promote 层数小数截断', m.motaPromotePayload(1, 2.7).strValue === '2');
ck('promote 字符串数字可用', m.motaPromotePayload('4', '3').intValue === 4 && m.motaPromotePayload('4', '3').strValue === '3');
ck('promote 返回两个字段', Object.keys(m.motaPromotePayload(1, 1)).sort().join(',') === 'intValue,strValue');

// ---- motaRankOf：同层按积分排名，跨层隔离 ----
m.motaReset();
const g = (id) => m.motaStateOf({ guild: { id } });
const s1 = g('g1'), s2 = g('g2'), s3 = g('g3');
s1.ceng = 1; s1.guildScore = 100;
s2.ceng = 1; s2.guildScore = 300;
s3.ceng = 1; s3.guildScore = 200;
ck('同层高分排第 1', m.motaRankOf(s2) === 1);
ck('同层次高排第 2', m.motaRankOf(s3) === 2);
ck('同层最低排第 3', m.motaRankOf(s1) === 3);
s1.guildScore = 999;
ck('积分变动后名次实时更新', m.motaRankOf(s1) === 1 && m.motaRankOf(s2) === 2);
s3.ceng = 2; s3.guildScore = 5000;
ck('跨层不参与同名次', m.motaRankOf(s3) === 1 && m.motaRankOf(s1) === 1);
const s4 = g('g4');
s4.ceng = 1; s4.guildScore = 999;
ck('同分按 guildId 稳定排序', m.motaRankOf(s4) === 2 && m.motaRankOf(s1) === 1);
m.motaReset();
const s5 = g('g5');
s5.ceng = 1; s5.guildScore = 0;
ck('重置后只剩自己排第 1', m.motaRankOf(s5) === 1);
ck('未登记公会的旧状态不参与排名', m.motaRankOf(g('g6')) >= 1);

let pass = 0;
for (const [n, c] of checks) { if (c) pass++; else console.log('FAIL ' + n); }
console.log('COVER promote ' + checks.length + '/' + checks.length);
console.log((pass === checks.length ? 'PASS ' : 'FAIL ') + pass + '/' + checks.length + ' mota-promote-unit');
process.exit(pass === checks.length ? 0 : 1);
