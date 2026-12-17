// 第 189 轮 Batch-C3：server/src/miscact.ts 单测探针
// 用法：node --experimental-strip-types tools/check-miscact.mjs --unit
// 覆盖 1011 收藏 / 2095+2097 伙伴方案 / 571–574 篝火 / 611+612 冒险 / 543 打断采集，
// 每个导出函数至少一条正常路径 + 一条非法输入路径。
const M = await import('../server/src/modules/shared/activity/miscact.ts');

const checks = [];
const ck = (name, cond) => checks.push([name, !!cond]);

// ---------------- 1011 收藏 ----------------
M.trReset();
ck('1011 trValidTeamId 正常', M.trValidTeamId('team-0001') === true);
ck('1011 trValidTeamId 非法(空/undefined)', M.trValidTeamId('') === false && M.trValidTeamId(undefined) === false);

const p1 = M.trParse({ intValue: 1, strValue: 'team-0001', strValue2: 'srv-1', strValue3: 'yb-9' });
ck('1011 trParse 收藏正常', p1.ok === true && p1.collect === 1 && p1.teamId === 'team-0001' && p1.serverId === 'srv-1' && p1.yongbingId === 'yb-9');
const p2 = M.trParse({ intValue: 0, strValue: 'team-0001' });
ck('1011 trParse 取消收藏正常', p2.ok === true && p2.collect === 0);
const p3 = M.trParse({ intValue: 1 });
ck('1011 trParse 非法(缺 teamId)', p3.ok === false && p3.reason === 'missing-teamId');
const p4 = M.trParse({ intValue: 5, strValue: 'team-0001' });
ck('1011 trParse 非法(intValue=5)', p4.ok === false && p4.collect === -1 && p4.reason === 'bad-intValue');

const s1 = M.trSetCollect('team-0001', 'pl-1', 1);
ck('1011 trSetCollect 正常(首次 changed)', s1.ok === true && s1.collect === 1 && s1.changed === true);
const s2 = M.trSetCollect('team-0001', 'pl-1', 1);
ck('1011 trSetCollect 幂等(changed=false)', s2.ok === true && s2.changed === false);
ck('1011 trRosterSize 计数', M.trRosterSize('team-0001') === 1);
ck('1010 trIsCollected 正常', M.trIsCollected('team-0001', 'pl-1') === true);
ck('1010 trIsCollected 非法(未收藏/空队)', M.trIsCollected('team-0001', 'pl-2') === false && M.trIsCollected('', 'pl-1') === false);
const s3 = M.trSetCollect('team-0001', 'pl-1', 0);
ck('1011 trSetCollect 取消收藏', s3.ok === true && s3.collect === 0 && s3.changed === true && M.trRosterSize('team-0001') === 0);
const s4 = M.trSetCollect('team-0001', 'pl-1', 2);
ck('1011 trSetCollect 非法 collect=2', s4.ok === false && s4.changed === false);

const pl = M.trPayload('team-0001', 1, 'srv-1', 'yb-9');
ck('1011 trPayload 正常', pl.strValue === 'team-0001' && pl.intValue === 1 && pl.strValue2 === 'srv-1' && pl.strValue3 === 'yb-9');
ck('1011 trPayload 非 1 归一为 0', M.trPayload('team-0001', 7).intValue === 0);

// ---------------- 2095 / 2097 HJZC 伙伴方案 ----------------
ck('2095/2097 HJ_SLAN_MAX', M.HJ_SLAN_MAX === 9);
const h1 = M.hjParseProgram({ intValue: 3, strValue: '10001' });
ck('2097 hjParseProgram 正常', h1.ok === true && h1.idx === 3 && h1.partnerId === '10001' && h1.reason === '');
const h2 = M.hjParseProgram({ intValue: 3 });
ck('2097 hjParseProgram 非法(缺伙伴)', h2.ok === false && h2.reason === 'missing-partner');
const h3 = M.hjParseProgram({ intValue: 10, strValue: '10001' });
ck('2097 hjParseProgram 非法(方案越界)', h3.ok === false && h3.reason === 'bad-idx');
const h4 = M.hjParseProgram({ intValue: -1, strValue: '10001' });
ck('2097 hjParseProgram 非法(负数方案)', h4.ok === false && h4.reason === 'bad-idx');

const j1 = M.hjParseJoin({ intValue: 0, strValue: '10001', strValue2: 'fhjzc10001' });
ck('2095 hjParseJoin 正常', j1.ok === true && j1.idx === 0 && j1.mapId === 'fhjzc10001');
const j2 = M.hjParseJoin({ intValue: 0, strValue: '10001' });
ck('2095 hjParseJoin 非法(缺副本)', j2.ok === false && j2.reason === 'missing-map');
const j3 = M.hjParseJoin({ intValue: 0, strValue2: 'fhjzc10001' });
ck('2095 hjParseJoin 非法(缺伙伴)', j3.ok === false && j3.reason === 'missing-partner');

ck('2095 hjValidMap 正常', M.hjValidMap('fhjzc10001') === true);
ck('2095 hjValidMap 非法', M.hjValidMap('mota-1') === false && M.hjValidMap('') === false);

const b1 = M.hjProgramBody(3, '10001');
ck('2097 hjProgramBody 正常', b1.intValue === 3 && b1.strValue === '10001' && b1.intValue2 === 0);
const b2 = M.hjProgramBody(3, '10001', 2);
ck('2097 hjProgramBody scene 透传', b2.intValue2 === 2);

// ---------------- 571–574 篝火 ----------------
M.gouReset();
const u1 = M.gouParseUpgrade({ it: 1 });
ck('571 gouParseUpgrade 正常(HOT 页)', u1.ok === true && u1.ver === 1);
const u2 = M.gouParseUpgrade({ it: 0 });
ck('571 gouParseUpgrade 正常(经典页)', u2.ok === true && u2.ver === 0);
const u3 = M.gouParseUpgrade({ it: 5 });
ck('571 gouParseUpgrade 非法(ver=5)', u3.ok === false && u3.ver === 0);

const gs = M.gouStateOf('pl-1');
ck('571 gouStateOf 两页惰性初始化', gs.size === 2 && gs.get(0).lv === 1 && gs.get(0).exp === 0 && gs.get(1).lv === 1);

const gp0 = M.gouPayload('pl-1', 0);
ck('571 gouPayload players 非空', Array.isArray(gp0.players) && gp0.players.length >= 1);
ck('571 gouPayload gouhuoSkill 非空', Array.isArray(gp0.gouhuoSkill) && gp0.gouhuoSkill.length >= 1);
ck('571 gouPayload 字段完整', gp0.gouhuoLv === 1 && gp0.gouHuoExp === 0 && gp0.verNum === 0 && typeof gp0.gouhuoSkill[0].skillId === 'string');
const gp1 = M.gouPayload('pl-1', 1);
ck('571 gouPayload HOT 页 verNum=1', gp1.verNum === 1 && gp1.gouhuoSkill.every((s) => s.verNum === 1));

const gu1 = M.gouUpgrade('pl-1', 0);
ck('571 gouUpgrade 经验不足被拒', gu1.ok === false && gu1.reason === 'not-enough-exp');
const gu2 = M.gouUpgrade('pl-1', 5);
ck('571 gouUpgrade 非法 ver 被拒', gu2.ok === false && gu2.reason === 'bad-ver');

M.gouStateOf('pl-2').get(0).exp = 100000;
const gu3 = M.gouUpgrade('pl-2', 0);
ck('571 gouUpgrade 成功升级 lv=2', gu3.ok === true && gu3.state.lv === 2 && gu3.state.exp >= 0);
ck('571 gouUpgrade 解锁技能非空且 id 有效', Array.isArray(gu3.unlocked) && gu3.unlocked.length >= 1 && gu3.unlocked[0].skillId !== '');
const gp2 = M.gouPayload('pl-2', 0);
ck('571 gouPayload 升级后 lv 同步', gp2.gouhuoLv === 2 && gp2.gouhuoSkill.length >= 1);

const lp = M.gouLootPayload('10000', 5, 1);
ck('572 gouLootPayload 正常', lp.strValue === '10000' && lp.intValue === 5 && lp.intValue2 === 1);
ck('572 gouLootPayload 非法负数归一 0', M.gouLootPayload('10000', -3, 0).intValue === 0);
const ep = M.gouExpPayload(120, 1);
ck('573 gouExpPayload 正常', ep.it1 === 120 && ep.it2 === 1);
ck('573 gouExpPayload 非数字归零', M.gouExpPayload(NaN, 0).it1 === 0);
const sp = M.gouSkillPayload('10000', 2, 3, 0);
ck('574 gouSkillPayload 正常', sp.skillId === '10000' && sp.skillLv === 2 && sp.loot === 3 && sp.verNum === 0);

// ---------------- 611 / 612 冒险 ----------------
M.mxReset();
const cfg = M.mxConfigRows();
ck('611 mxConfigRows 读到表', Array.isArray(cfg) && cfg.length > 0 && typeof cfg[0].id === 'string');
const bl = M.mxBuLuoConfigRows();
ck('611 mxBuLuoConfigRows 读到表', Array.isArray(bl) && bl.length > 0);

const t0 = cfg[0];
ck('611 mxTaskInMap 正常', M.mxTaskInMap(t0.id, t0.affiliation) === true);
ck('611 mxTaskInMap 非法(错误地图)', M.mxTaskInMap(t0.id, 'no-such-map') === false && M.mxTaskInMap('', '') === false);
ck('611 mxTarget 正常', M.mxTarget(t0.id) === 10);
ck('611 mxTarget 未知任务返回 0', M.mxTarget('MX-NOT-EXIST') === 0);

const aw = M.mxConfigRows().find((r) => r.awards && r.awards.length > 0);
if (aw) {
  const list = M.mxAwardList(aw.id);
  ck('611 mxAwardList 正常', list.length >= 1 && typeof list[0].tempId === 'string' && list[0].count > 0);
} else {
  ck('611 mxAwardList 正常', false);
}
ck('611 mxAwardList 未知任务返回空', M.mxAwardList('MX-NOT-EXIST').length === 0);

// batch60：mxStateOf/mxClaim 改为按 finishCondition 实时复算进度 + p.mxClaimed 落档（旧 mxAdvance 内存推进已移除）。
const tKill = cfg.find((r) => r.finishCondition === 'F_KillMonsterMType' && String(r.finishConditionPars).startsWith('10001,'));
const tDec = cfg.find((r) => r.finishCondition === 'F_Decompose');
const mk = (extra = {}) => ({ id: 'pl-1', items: [], cards: {}, doneTasks: [], zhanQian: { mtypeAll: {}, killsAll: {}, qualityAll: {} }, ...extra });
const st0 = M.mxStateOf(mk(), t0.id);
ck('612 mxStateOf 未知条件(status1/progress0)', st0.status === 1 && st0.progress === 0);
ck('612 目标行存在 F_KillMonsterMType 10001', !!tKill && !!tDec);
const stMid = M.mxStateOf(mk({ zhanQian: { mtypeAll: { '10001': 25 }, killsAll: {}, qualityAll: {} } }), tKill.id);
ck('612 击杀 25/50 进度=25 status=1', stMid.progress === 25 && stMid.status === 1);
const plKill = mk({ zhanQian: { mtypeAll: { '10001': 50 }, killsAll: {}, qualityAll: {} } });
const stKill = M.mxStateOf(plKill, tKill.id);
ck('612 击杀 50/50 进度=50 status=2(可领)', stKill.progress === 50 && stKill.status === 2);
ck('612 分解 0/1 未达标 status=1', M.mxStateOf(mk(), tDec.id).status === 1);
ck('612 分解 1/1 达标 status=2', M.mxStateOf(mk({ decomposeTotal: 1 }), tDec.id).status === 2);

const c1 = M.mxClaim(mk({ zhanQian: { mtypeAll: { '10001': 25 }, killsAll: {}, qualityAll: {} } }), tKill.id);
ck('611 mxClaim 进度不足被拒 code=-2', c1.ok === false && c1.code === -2);
const c2 = M.mxClaim(plKill, 'MX-NOT-EXIST');
ck('611 mxClaim 未知任务 code=-1', c2.ok === false && c2.code === -1);
const c3 = M.mxClaim(plKill, tKill.id);
ck('611 mxClaim 满进度成功 code=0 且发奖', c3.ok === true && c3.code === 0 && Array.isArray(c3.awards));
ck('611 mxClaim 成功后置 status=3', M.mxStateOf(plKill, tKill.id).status === 3);
const c4 = M.mxClaim(plKill, tKill.id);
ck('611 mxClaim 重复领取被拒 code=-2', c4.ok === false && c4.code === -2);

const tp1 = M.mxTaskPayload(t0.id, 2, 10);
ck('612 mxTaskPayload list 恒 1 行', Array.isArray(tp1.list) && tp1.list.length === 1 && tp1.list[0].it2 === 10 && tp1.id === t0.id && tp1.status === 2);
const tp2 = M.mxTaskPayload(t0.id, 3, 10);
ck('612 mxTaskPayload 完成标记 it1=1', tp2.list[0].it1 === 1);
const tp3 = M.mxTaskPayload(t0.id, 1, 0);
ck('612 mxTaskPayload 未完成 it1=0', tp3.list[0].it1 === 0);

const snap = M.mxSnapshotPayload(mk({ zhanQian: { mtypeAll: { '10001': 50 }, killsAll: {}, qualityAll: {} } }), [t0.id, tKill.id]);
ck('612 mxSnapshotPayload 逐条构造', Array.isArray(snap) && snap.length === 2 && snap[0].id === t0.id && snap[1].status === 2);

// ---------------- 543 打断采集 ----------------
const bc1 = M.bcParse({ str: 'men-1001' });
ck('543 bcParse 正常', bc1.ok === true && bc1.thingId === 'men-1001');
const bc2 = M.bcParse({});
ck('543 bcParse 非法(缺 thingId)', bc2.ok === false && bc2.thingId === '');
const bc3 = M.bcParse(undefined);
ck('543 bcParse 非法(undefined)', bc3.ok === false);

// ---------------- 汇总 ----------------
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok  ' : 'FAIL  ') + n);
console.log('unit ' + pass + '/' + checks.length);
const allOk = pass === checks.length;
console.log(allOk ? 'PASS miscact-unit' : 'FAIL miscact-unit');
process.exit(allOk ? 0 : 1);
