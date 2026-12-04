// 第 194 轮：M1-a（31 陷阱台账 / 120 技能 CD / 429 猎人补给）单测（unit，不起服、不联网、不写盘）。
// 跑法：node --experimental-strip-types tools/check-m1a.mjs --unit
if (!process.argv.includes('--unit') && process.argv.length > 2) {
  console.log('check-m1a: 只提供 --unit 模式');
  process.exit(2);
}

const tp = await import('../server/src/modules/combat_scene/trappush.ts');
const sc = await import('../server/src/modules/skill_talent/skillcd.ts');
const ht = await import('../server/src/modules/activity/hunter.ts');
const checks = [];
const ck = (tag, name, cond) => checks.push([tag, name, !!cond]);

/* 31：TrapData 模板 = 'trap'+技能 realId */
ck('trap', 'trap70008001 命中（闪电图腾）', tp.tpTemplateOf('70008001') === 'trap70008001');
ck('trap', 'trap25041001 命中（地狱火）', tp.tpTemplateOf('25041001') === 'trap25041001');
ck('trap', '非陷阱技能 10004001 不命中', tp.tpTemplateOf('10004001') === null);
ck('trap', '空技能 id 不命中', tp.tpTemplateOf('') === null);

tp.tpResetForTest();
const a1 = tp.tpAdd('m1001', 'p1', '70008001', 12, -34, 2, 1000);
ck('trap', '真实施法点产出陷阱行', !!a1 && a1.templateId === 'trap70008001' && a1.x === 12 && a1.y === -34 && a1.dir === 2);
ck('trap', '陷阱行 id 非空且带地图', !!a1 && String(a1.id).indexOf('m1001') > 0);
ck('trap', '台账计数 1', tp.tpCount('m1001', 1000) === 1);
const a2 = tp.tpAdd('m1001', 'p1', '70008001', 13, -35, 3, 1000);
ck('trap', '重复施法产生新 id（客户端只认新 id）', !!a2 && a2.id !== a1.id);
ck('trap', '台账计数 2', tp.tpCount('m1001', 1000) === 2);
ck('trap', '快照保留两条', tp.tpList('m1001', 1000).length === 2);
ck('trap', '非陷阱技能不产行', tp.tpAdd('m1001', 'p1', '10004001', 0, 0, 0, 1000) === null);
ck('trap', '空地图不产行', tp.tpAdd('', 'p1', '70008001', 0, 0, 0, 1000) === null);

/* delayTime>0 的模板按时间过期（trap25041001 delayTime=3000） */
tp.tpAdd('m1002', 'p1', '25041001', 1, 2, 0, 1000);
const snap = tp.tpList('m1002', 1000)[0];
ck('trap', '快照剩余时间是数字', !!snap && Number(snap.lefttime) > 0);
ck('trap', '有限时陷阱在到期前可见', tp.tpList('m1002', 3999).length === 1);
ck('trap', '有限时陷阱到期后被剪掉', tp.tpList('m1002', 4001).length === 0);
tp.tpResetForTest();
ck('trap', '重置后台账为空', tp.tpCount('m1001', 1000) === 0);

/* 120：SkillData.cd 是毫秒，realId = id + pad3(lv) */
ck('cd', "scRealId('10004',1) = 10004001", sc.scRealId('10004', 1) === '10004001');
ck('cd', "scRealId('10004001',1) 原样返回", sc.scRealId('10004001', 1) === '10004001');
ck('cd', 'scRealId 空 id 返回空', sc.scRealId('', 1) === '');
ck('cd', '勇武挥击 10004001 cd=1000ms', sc.scRow('10004001')?.cd === 1000);
ck('cd', '闪电图腾 70008001 cd=24000ms', sc.scRow('70008001')?.cd === 24000);
ck('cd', '未知技能无行', sc.scRow('nope') === null);

const p = { id: 'cd-unit' };
ck('cd', '施法落账返回 CD 时长', sc.scOnCast(p, '10004001', 1000) === 1000);
ck('cd', '500ms 后剩余 500', sc.scRemaining(p, '10004', 1, 1500) === 500);
ck('cd', '到期后剩余 0', sc.scRemaining(p, '10004', 1, 2000) === 0);
ck('cd', '到期键被剪掉', Object.keys(p.skillCd ?? {}).length === 0);
ck('cd', '无 CD 技能不落账', sc.scOnCast(p, 'nope', 1000) === 0);
ck('cd', '无玩家施法返回 0', sc.scOnCast(null, '10004001', 1000) === 0);
ck('cd', '无玩家剩余 0', sc.scRemaining(null, '10004', 1, 1000) === 0);
sc.scOnCast(p, '10004001', 1000);
ck('cd', 'cdReset 清掉 1 条', sc.scReset(p) === 1 && Object.keys(p.skillCd ?? {}).length === 0);
sc.scSet(p, '10004', 1, 60000, 1000);
ck('cd', 'cdSet 写入 60s 剩余', sc.scRemaining(p, '10004', 1, 1000) === 60000);
ck('cd', 'cdSet 后 1s 剩余 59000', sc.scRemaining(p, '10004', 1, 2000) === 59000);
ck('cd', 'cdSet 未知技能返回 null', sc.scSet(p, 'nope', 1, 1000, 1000) === null);
ck('cd', 'cdSet 0 清掉台账', sc.scSet(p, '10004', 1, 0, 2000)?.until === 2000 && Object.keys(p.skillCd ?? {}).length === 0);

/* 429：lieRenConfigData 的窗口与等级门禁 */
const w = ht.htWindow();
ck('hunter', 'beginTime 秒转毫秒', w.beginMs === 1740017356000);
ck('hunter', 'endTime 秒转毫秒', w.endMs === 1740035356000);
ck('hunter', 'levelRequset=5', w.lvMin === 5);
const mid = 1740020000000;
ck('hunter', '窗口内且等级够 → 显示（intValue=0）', ht.htBanner({ lv: 10 }, mid).intValue === 0);
ck('hunter', '结束毫秒按字符串下发', ht.htBanner({ lv: 10 }, mid).strValue === '1740035356000');
ck('hunter', '窗口外 → 隐藏', ht.htBanner({ lv: 10 }, 1).intValue === 1);
ck('hunter', '等级不够 → 隐藏', ht.htBanner({ lv: 4 }, mid).intValue === 1);
ck('hunter', '无玩家 → 隐藏', ht.htBanner(null, mid).intValue === 1);
ck('hunter', '窗口结束时刻仍可见', ht.htBanner({ lv: 10 }, w.endMs).intValue === 0);
ck('hunter', '窗口结束后 1ms 隐藏', ht.htBanner({ lv: 10 }, w.endMs + 1).intValue === 1);

let pass = 0, fail = 0;
for (const [tag, name, ok] of checks) { if (ok) pass++; else { fail++; console.log('FAIL [' + tag + '] ' + name); } }
const tags = [...new Set(checks.map(([tag]) => tag))].map((tag) => tag + ' ' + checks.filter(([x]) => x === tag).filter(([, , ok]) => ok).length + '/' + checks.filter(([x]) => x === tag).length).join(' ');
console.log('PASS ' + pass + '/' + checks.length + ' m1a-unit :: ' + tags);
process.exit(fail ? 1 : 0);
