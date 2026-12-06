// r362 Batch 18B（P0）：开局不弹付费礼包 + 技能装配引导恢复。
//
// 依据 /workspace/.tmp/b17b/report.md §A/§B 与 /workspace/.tmp/b18b/probe-assert.json（隔离服实测）：
//   ① 旧实现 tgNormalPayload/tgSpecialPayload 把 limitNormalGifData / limitSpecialGifData **全表**下发，
//      不读 triggerCondition / triggerConditionPars ⇒ lv1 新号收到 lv≥5 + 时间窗的 timeGift1004/1006，
//      进图 ~1s 弹全屏付费礼包压住 welcome 与引导手指；
//   ② setskill 引导的唯一入口是 `0==skillQuickMap.size`（client-hot/PlayerControl.ts onFrame），
//      而 S2C_196 在存档栏位为空时兜底一格 [{index:0,skillId:'10004'}]，客户端
//      skillOrderUseResp → QuickBarManager.initSkillQuickData 会 clear 后重灌 ⇒ 首登 0.8s 后 size=1，
//      引导永不触发。
// 本文件钉四件事：新号零礼包（含 601/602 补推）、首登栏位为空、196 不再兜底、坏样本必须变红。
//
// 数据纪律：server/data/config 是 gitignore 的本地/线上表，CI 干净 checkout 没有它。
// 因此核心断言一律用合成 TgRow（直接验 tgCondMet 的求值语义），不依赖具体表才有行。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const TG_URL = pathToFileURL(path.join(ROOT, 'server/src/modules/recharge_gift/timegift.ts')).href;
const RA_URL = pathToFileURL(path.join(ROOT, 'server/src/modules/shared/activity/returnactivity.ts')).href;
const tg = await import(TG_URL);
const ra = await import(RA_URL);

/** 最小 PlayerRecord 夹具（只带礼包/门槛判定用到的字段）。 */
const player = (extra = {}) => ({
  id: 'p-b18b', accountId: 'a-b18b', name: 'b18b', race: 1, vocation: 1, sex: 1,
  lv: 1, exp: 0, mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0,
  items: [], tasks: [], acceptable: [], doneTasks: [], skills: [{ id: '10000', lv: 1 }],
  ...extra,
});

/** 合成行：与 limitNormalGifData 的 timeGift1004 同形（F_PlayerLv;F_Timestamp，5;窗口）。 */
const SYN = { id: 'timeGift1004', cond: 'F_PlayerLv;F_Timestamp', condPars: [[5], [1767196800, 1767283199]], pars: [] };
const IN_WIN = 1767200000000;

test('b18b :: lv1 新号 S2C_4 登录载荷不含任何礼包（尤其 timeGift1004/1006）', () => {
  const payload = tg.tgLoginPayloads(player(), Date.now());
  assert.deepEqual(Object.keys(payload), [], '新号不应带 normalGiftInfo/specialGiftInfo：' + JSON.stringify(payload));
  // 窗口内也一样：新号硬门槛先于条件求值（lv<5 一律不发）。
  const winPayload = tg.tgLoginPayloads(player(), IN_WIN);
  assert.deepEqual(Object.keys(winPayload), [], '窗口内 lv1 也不得下发：' + JSON.stringify(winPayload));
});

test('b18b :: lv1 新号 601/602 补推载荷为空（不弹全屏礼包）', () => {
  const nu = tg.tgNormalPayload(player());
  const sp = tg.tgSpecialPayload(player());
  assert.equal(nu.gift.length, 0, '普通礼包：' + JSON.stringify(nu.gift));
  assert.equal(sp.gift.length, 0, '特殊礼包：' + JSON.stringify(sp.gift));
  const ids = [...nu.gift, ...sp.gift].map((g) => g.id);
  assert.ok(!ids.includes('timeGift1004'), 'timeGift1004 不该出现在新号 601 里');
  assert.ok(!ids.includes('timeGift1006'), 'timeGift1006 不该出现在新号 601 里');
});

test('b18b :: triggerCondition 求值：F_PlayerLv / F_Timestamp / 区间 / F_ActivateCard / 未知族', () => {
  assert.equal(tg.tgCondMet(SYN, player({ lv: 10 }), IN_WIN), true, 'lv10 + 窗口内应命中');
  assert.equal(tg.tgCondMet(SYN, player({ lv: 4 }), IN_WIN), false, 'lv4 不满足 F_PlayerLv 5');
  assert.equal(tg.tgCondMet(SYN, player({ lv: 10 }), Date.now()), false, '窗口外不命中 F_Timestamp');
  // 时间参数单位是秒，不能当成毫秒（否则所有窗口都过期）。
  assert.equal(tg.tgCondMet(SYN, player({ lv: 10 }), IN_WIN + 1000), true);
  assert.equal(tg.tgCondMet(SYN, player({ lv: 10 }), IN_WIN + 90000 * 1000), false);
  // F_ChenShanLevelPlayerLv 1,18 = 等级区间；F_ActivateCard 无台账 ⇒ 恒 false；未知一律 false。
  assert.equal(tg.tgCondMet({ cond: 'F_ChenShanLevelPlayerLv', condPars: [[1, 18]], pars: [] }, player({ lv: 10 })), true);
  assert.equal(tg.tgCondMet({ cond: 'F_ChenShanLevelPlayerLv', condPars: [[1, 18]], pars: [] }, player({ lv: 52 })), false);
  assert.equal(tg.tgCondMet({ cond: 'F_ActivateCard', condPars: [], pars: [] }, player({ lv: 99 })), false);
  assert.equal(tg.tgCondMet({ cond: 'F_NotExist', condPars: [], pars: [] }, player({ lv: 99 })), false);
});

test('b18b :: 新号硬门槛先于条件：即使合成行条件全满足，lv1 仍零礼包', () => {
  assert.equal(tg.tgCondMet(SYN, player(), IN_WIN), false, 'lv1 本身不满足 F_PlayerLv');
  assert.equal(tg.tgNewRole(player()), true);
  assert.equal(tg.tgNewRole(player({ lv: 5 })), false, 'lv5 起不算新号');
  assert.equal(tg.tgNewRole(null), false, '无玩家快照不误判为新号');
});

test('b18b :: 坏样本：把 lv 抬到 5 以上、窗口内，条件必须变绿（证明断言不恒假）', () => {
  assert.equal(tg.tgCondMet(SYN, player({ lv: 1 }), IN_WIN), false);
  assert.equal(tg.tgCondMet(SYN, player({ lv: 6 }), IN_WIN), true, 'lv6 窗口内必须命中（否则条件求值根本没跑）');
  assert.equal(tg.tgCondMet(SYN, player({ lv: 6 }), IN_WIN + 90000 * 1000), false, '窗口外必须变红');
  // 通关样本：tgNewRole 反向翻转，也不会恒真。
  assert.equal(tg.tgNewRole(player({ lv: 1 })), true);
  assert.equal(tg.tgNewRole(player({ lv: 6 })), false);
});

test('b18b :: 回归活动对新号隐藏（1331 intValue=0），老号保持原有双态', () => {
  const n = ra.hgStatePayload(Date.now(), false, player());
  assert.equal(n.intValue, 0, '新号 1331 应为 0（客户端 MainUI 判 0!=startActType 才显示入口）');
  assert.equal(n.strValue, '0');
  assert.equal(n.strValue2, '0');
  const o = ra.hgStatePayload(Date.now(), false, player({ lv: 52 }));
  assert.ok([1, 2].includes(o.intValue), '老号仍走 1/2 双态基线：' + JSON.stringify(o));
  // 不传玩家（旧调用形态）不改变既有口径
  assert.ok([1, 2].includes(ra.hgStatePayload(Date.now()).intValue));
});

test('b18b :: 首登 skillQuick 为空：登录载荷空数组 + 服务端不再 seed', () => {
  const src = read('server/src/modules/shared/auth/loginbatch.ts');
  assert.ok(src.includes('skillQuick: p.skillQuick ?? []'), '登录载荷必须带 skillQuick 字段（客户端 initSkillQuick 依赖）');
  assert.ok(src.includes("NEW_ROLE_SEED_QUICK ?? '0'"), 'seed 默认值必须是 0（fail-safe：漏配 env 也要放行引导）');
  assert.ok(!src.includes("NEW_ROLE_SEED_QUICK ?? '1'"), '默认值不得回到 1');
});

test('b18b :: 196 不再为空栏兜底（否则首登 0.8s 后 skillQuickMap.size>0，setskill 引导永不触发）', () => {
  const src = read('server/src/index.ts');
  assert.ok(!src.includes(": [{ index: 0, skillId: '10004' }]"), '196 空栏兜底必须删除');
  assert.ok(src.includes('SKILLQUICK PUSH 196 skip-empty'), '空栏应走 skip-empty 分支（不发 196）');
});

// client-hot/ 是 gitignore 的逆向产物，GitHub CI 的干净 checkout 没有它；本地有则钉住前提，没有则跳过。
const guideAnchor = 'client-hot/PlayerControl.ts';
const guideTest = existsSync(path.join(ROOT, guideAnchor)) ? test : test.skip;
guideTest('b18b :: 本地有 client-hot 时，引导入口仍依赖空栏（防止服务端单方面改契约）', () => {
  const pc = read(guideAnchor);
  assert.ok(pc.includes('0==D.playerData.skillQuickMap.size'), 'client-hot/PlayerControl.ts onFrame 的空栏判据变了，本批结论需重验');
  assert.ok(pc.includes('manualTriggerGuide("setskill"'), 'setskill 引导入口变了，本批结论需重验');
});
