// r379 Batch 19Q：用 **客户端自己那份 SkillManager 真实 JS** 验证 S2C_112 的效果。
//
// 19M 诊断（/workspace/.tmp/19m2/report.md §①）指出：客户端只有 S2C_112 会写 buffSkillId，
// 而 buffSkillCanUse() 读的就是这张 Map。但 buffSkillId 是客户端私有状态、探针读不到，
// 所以「补了 buff 帧到底有没有用」在 19M 只能靠重放间隔反证。
//
// 本文件换一种更硬的证明：不抄客户端逻辑，而是把 client-hot/SkillManager.ts 里
// onBuffSkillUsed / buffSkillCanUse / getSkill 三个函数的**函数体逐字抽出来**在 Node 里跑，
// 喂服务端真实产出的 S2C_112 payload（由 server/src/index.ts 的 pushBuff() 真函数生成）。
// 断言链：
//   ① 服务端对 60002001 产出的 payload 形如官服 20005001（skillId=基础 id 60002）；
//   ② 把该 payload 喂给客户端 onBuffSkillUsed ⇒ buffSkillCanUse(60002) 在 120s 内为 false；
//   ③ letfTime 到期（svrCurTime 推过 endTime）⇒ buffSkillCanUse 回到 true；
//   ④ type=1 移除帧 ⇒ 立即回到 true（官服到期发的就是这条）；
//   ⑤ 反证：把 skillId 填成 realId 60002001（19Q 之前「照抄 realId」的错误口径），
//      buffSkillCanUse(60002) 必须仍为 true —— 这就是「填错字段症状不变」的机器证明。
//
// 依赖 client-hot/（gitignored）：干净树里 skip。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
// 从 bundle 文本里按名字抽一个函数（含参数表与函数体），花括号配平。
// 这里自带一份而不是 import 兄弟批次的 _clientjs.mjs —— 本文件必须能单独提交（19Q 只改 buff 相关文件）。
function extractFn(src, name, kind = 'instance') {
  const pat = kind === 'static'
    ? new RegExp('static ' + name + '\\s*\\(', 'g')
    : new RegExp('(?<![.\\w$])' + name + '\\s*\\(', 'g');
  let m;
  while ((m = pat.exec(src))) {
    const start = src.indexOf('{', m.index + m[0].length);
    if (start < 0) continue;
    let depth = 0;
    let i = start;
    for (; i < src.length; i += 1) {
      const c = src[i];
      if (c === '{') depth += 1;
      else if (c === '}') { depth -= 1; if (depth === 0) break; }
    }
    if (depth !== 0) continue;
    return { head: src.slice(m.index, start).trim(), body: src.slice(start, i + 1) };
  }
  throw new Error('client fn not found: ' + name + ' (' + kind + ')');
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLIENT = path.join(ROOT, 'client-hot/SkillManager.ts');
const SKIP = existsSync(CLIENT) ? false : '缺少 client-hot/（gitignored 的官方客户端解包）';

/** 抽一个函数并编译成可调用函数；`deps` 提供函数体里的外部符号，`ctx` 是 this。 */
/** 去掉参数表里的 TS 类型标注（服务端函数带 `ctx: Ctx` 这类注解，new Function 不认）。 */
function stripTypes(params) {
  return params.replace(/:\s*[A-Za-z_$][\w$]*(?:<[^>]*>)?(?:\[\])?(?:\s*\|\s*[A-Za-z_$][\w$]*(?:<[^>]*>)?(?:\[\])?)*\s*(?=[,)=])/g, '');
}

function compile(src, name, kind, deps, ctx) {
  const { head, body } = extractFn(src, name, kind);
  const params = stripTypes(head.slice(head.indexOf('(') + 1, head.lastIndexOf(')')).trim());
  const names = Object.keys(deps);
  // 函数体里也可能有 TS 语法（`as` 断言 / `new Map<K,V>()` 泛型实参），去掉后才是合法 JS。
  const jsBody = body
    .replace(/\s+as\s+[A-Za-z_$][\w$]*(?:<[^>]*>)?/g, '')
    .replace(/new (Map|Set|WeakMap|WeakSet)<[^>]*>\(\)/g, 'new $1()');
  // eslint-disable-next-line no-new-func
  const maker = new Function(...names, 'return function ' + name + '(' + params + ')' + jsBody + ';');
  const fn = maker(...names.map((k) => deps[k]));
  return ctx ? fn.bind(ctx) : fn;
}

/**
 * 搭一个最小客户端环境：只提供 onBuffSkillUsed / buffSkillCanUse 真正用到的符号。
 * - `I.instance.getThing(id)` 必须返回 type===THING_SELF(999) 的对象（否则整个分支不进）；
 * - `O.getSkill(id)` = `playerData.skillInfo[id]`（客户端 static getSkill 的实现）；
 * - `M.getData(BuffData,tId)` 返回 buff 行（`buffSkill` 为空 ⇒ 不触发优先级技能分支）；
 * - `x.svrCurTime` 是客户端认为的服务器时间（用来判 letfTime 到期）。
 */
function makeClient(src) {
  const skillInfo = Object.create(null);
  // 60002/60003 是「自身增益型」技能：model.onlySpell=1（SkillData.txt 第 967/973 行）。
  skillInfo['60002'] = { id: 60002, model: { id: 60002, onlySpell: 1, cd: 3000 } };
  skillInfo['60003'] = { id: 60003, model: { id: 60003, onlySpell: 1, cd: 10000 } };
  // 20005 是对照组（官服本来就通）。
  skillInfo['20005'] = { id: 20005, model: { id: 20005, onlySpell: 1, cd: 10000 } };
  const clock = { svrCurTime: 1_800_000_000_000 };
  const deps = {
    I: { instance: { getThing: (id) => (String(id) === 'self' ? { type: 999 } : null) } },
    p: { THING_SELF: 999 },
    O: {
      getSkill: (id) => skillInfo[String(id)],
      getInstance: () => ({ updatePrioritySkill: () => {} }),
    },
    x: clock,
    M: { getData: (_tbl, _tid) => ({ buffSkill: '' }) },
    E: { BuffData: 'BuffData' },
    C: { playerData: { autoSkillList: [60002, 60003, 20005] } },
  };
  const ctx = { buffSkillId: new Map() };
  ctx.onBuffSkillUsed = compile(src, 'onBuffSkillUsed', 'instance', deps, ctx);
  ctx.buffSkillCanUse = compile(src, 'buffSkillCanUse', 'instance', deps, ctx);
  return { ctx, clock, skillInfo };
}

const CLIENT_SRC = SKIP ? '' : readFileSync(CLIENT, 'utf8');

test('b19q :: 客户端真实 JS —— S2C_112 后 buffSkillCanUse(60002) 在 120s 内为 false，到期后为 true', { skip: SKIP }, () => {
  const { ctx, clock } = makeClient(CLIENT_SRC);
  const T0 = clock.svrCurTime;
  // 服务端 pushBuff 产出的 payload 形态（见下方服务端侧断言）：letfTime='120100'，skillId='60002'。
  ctx.onBuffSkillUsed({ id: 'self', buffs: [{ layer: 1, uuid: 'b-sszf-1', tId: 'sszf', letfTime: '120100', type: 0, skillId: '60002', releaserId: 'self', skillUUID: '60002001', skillEffectId: '' }] });
  assert.equal(ctx.buffSkillCanUse(60002), false, '收到 add 帧后必须判定「已有 buff、别重放」');
  assert.equal(ctx.buffSkillCanUse(60002, true), false);
  // 默认参数 t=true 时同样生效（客户端 getAutoUseSkillId 就是不带第二参调用）。
  assert.equal(ctx.buffSkillCanUse(60003), true, '没放过的技能仍可放（不能一放就把整个技能栏锁死）');
  // 120s 内：buff 仍在，仍为 false。
  clock.svrCurTime = T0 + 119_000;
  assert.equal(ctx.buffSkillCanUse(60002), false, '119s 时仍在 buff 内');
  // 到期（> letfTime=120100ms）：客户端 checkResetBuffs 之外，buffSkillCanUse 本身也会因 endTime 过期而放行？
  // 实测客户端实现是 `!this.buffSkillId.get(e)` —— 只判 Map 有没有条目，不看 endTime。
  // 所以「到期后为 true」必须由**服务端 type=1 移除帧**驱动（官服 20261124-s1 #16 就是这么做的）。
  clock.svrCurTime = T0 + 120_500;
  assert.equal(ctx.buffSkillCanUse(60002), false, '仅时间流逝不会自动清 Map —— 必须靠移除帧');
  ctx.onBuffSkillUsed({ id: 'self', buffs: [{ layer: 1, uuid: 'b-sszf-1', tId: 'sszf', type: 1, skillId: '60002', releaserId: 'self', skillUUID: '60002001', skillEffectId: '' }] });
  assert.equal(ctx.buffSkillCanUse(60002), true, '收到 type=1 移除帧后必须恢复可放（= 到期重放，间隔 ≈120s）');
});

test('b19q :: 客户端真实 JS —— 反证：skillId 填 realId(60002001) 时闸门完全不生效', { skip: SKIP }, () => {
  const { ctx } = makeClient(CLIENT_SRC);
  // 19Q 之前「照抄 realId」的错误口径：getSkill(60002001) 在 skillInfo 里没有 ⇒ onlySpell 判定不成立 ⇒ Map 不写。
  ctx.onBuffSkillUsed({ id: 'self', buffs: [{ layer: 1, uuid: 'b-1', tId: 'sszf', letfTime: '120100', type: 0, skillId: '60002001', releaserId: 'self', skillUUID: '60002001', skillEffectId: '' }] });
  assert.equal(ctx.buffSkillCanUse(60002), true, '填 realId ⇒ buffSkillId 写不进 ⇒ 客户端照旧按 CD 重放（症状不变）');
  // 正面：同一帧只把 skillId 换成基础 id，闸门立刻生效 —— 两帧只差这一个字段。
  ctx.onBuffSkillUsed({ id: 'self', buffs: [{ layer: 1, uuid: 'b-2', tId: 'sszf', letfTime: '120100', type: 0, skillId: '60002', releaserId: 'self', skillUUID: '60002001', skillEffectId: '' }] });
  assert.equal(ctx.buffSkillCanUse(60002), false, 'skillId=基础 id ⇒ 生效');
});

test('b19q :: 客户端真实 JS —— 非 onlySpell 技能不收 buff 闸门（不得误锁普攻/伤害技能）', { skip: SKIP }, () => {
  const { ctx, skillInfo } = makeClient(CLIENT_SRC);
  // 普攻 60000001：model 里没有 onlySpell ⇒ 客户端不写 Map。
  skillInfo['60000'] = { id: 60000, model: { id: 60000, cd: 1000 } };
  ctx.onBuffSkillUsed({ id: 'self', buffs: [{ layer: 1, uuid: 'b-3', tId: 'sszf', letfTime: '120100', type: 0, skillId: '60000', releaserId: 'self', skillUUID: '60000001', skillEffectId: '' }] });
  assert.equal(ctx.buffSkillCanUse(60000), true, 'onlySpell 为空 ⇒ 不写 buffSkillId（普攻永不被锁）');
});

test('b19q :: 客户端真实 JS —— 别人放的 buff 不锁自己（releaserId 必须是自己）', { skip: SKIP }, () => {
  const { ctx } = makeClient(CLIENT_SRC);
  // getThing('other') 返回 null ⇒ 分支不进 ⇒ Map 不写。
  ctx.onBuffSkillUsed({ id: 'self', buffs: [{ layer: 1, uuid: 'b-4', tId: 'sszf', letfTime: '120100', type: 0, skillId: '60002', releaserId: 'other', skillUUID: '60002001', skillEffectId: '' }] });
  assert.equal(ctx.buffSkillCanUse(60002), true);
});

// ── 服务端真 payload → 客户端真 JS（同一根链条，不手写帧）───────────────────
// 上面几条用的是手写的帧字面量；这一段改成「服务端真函数产出什么，客户端就吃什么」：
//   resolveSkillBuff()（core/skillbuff.ts，与 skillBuffInfo 同一实现）
//   → pushBuff()（server/src/index.ts 里逐字抽出的真函数）→ ctx.send(112, payload)
//   → 客户端 onBuffSkillUsed（client-hot 真 JS）。
import { applyBuffStack, buildBuffIndex, buildSkillIndex, resolveSkillBuff } from '../../server/src/core/skillbuff.ts';

const SERVER_SRC = readFileSync(path.join(ROOT, 'server/src/index.ts'), 'utf8');

/** 把服务端 pushBuff 真函数编译出来，ctx.send 收集 112 帧。 */
function makeServer() {
  const playerBuffs = new WeakMap();
  const sent = [];
  const ctx = {
    player: { id: 'self' },
    send: (msgId, body) => sent.push({ msgId, body }),
    log: () => {},
  };
  const pushBuff = compile(SERVER_SRC, 'pushBuff', 'instance', { playerBuffs, applyBuffStack, buffTableIndex: () => null }, null);
  return { pushBuff, sent, ctx };
}

/** 与 combat_scene 调用点同一口径：wireMs = durationMs+100，timerMs = wireMs/TIME_SCALE。 */
const wireOf = (durationMs) => (durationMs > 0 ? durationMs + 100 : 120100);

const HAS_TABLES = existsSync(path.join(ROOT, 'server/data/config/BuffData.txt'))
  && existsSync(path.join(ROOT, 'server/data/config/SkillData.txt'));
const TABLE_SKIP = HAS_TABLES ? false : '缺少 server/data/config';
const BOTH_SKIP = SKIP || TABLE_SKIP;

const buffIdx = HAS_TABLES ? buildBuffIndex(readFileSync(path.join(ROOT, 'server/data/config/BuffData.txt'), 'utf8')) : null;
const skillIdx = HAS_TABLES ? buildSkillIndex(readFileSync(path.join(ROOT, 'server/data/config/SkillData.txt'), 'utf8')) : null;

test('b19q :: 端到端 —— 服务端 pushBuff 真产出 → 客户端真 JS ⇒ 60002 被锁 120s', { skip: BOTH_SKIP }, () => {
  const { pushBuff, sent, ctx } = makeServer();
  const sbf = resolveSkillBuff('60002001', buffIdx, skillIdx);
  assert.ok(sbf, '60002001 必须解析出自身 buff');
  assert.equal(sbf.tId, 'sszf');
  assert.equal(sbf.baseSkillId, '60002');
  const wireMs = wireOf(sbf.durationMs);
  assert.equal(wireMs, 120100, '与官服 letfTime=120100 对齐');
  // timerMs=0：不让 pushBuff 里的 120s setTimeout 拖住 node --test（到期帧单独构造，见下）。
  pushBuff(ctx, sbf.tId, wireMs, sbf.baseSkillId, '60002001', 0);
  assert.equal(sent.length, 1, '必须产出恰好一帧');
  const frame = sent[0];
  assert.equal(frame.msgId, 112, '帧号必须是 S2C_112');
  // 逐字段对齐官服 20261124-s1 #1 的 add 帧。
  const b = frame.body.buffs[0];
  assert.equal(frame.body.id, 'self');
  assert.equal(b.layer, 1);
  assert.equal(b.tId, 'sszf');
  assert.equal(b.letfTime, '120100');
  assert.equal(b.type, 0);
  assert.equal(b.skillId, '60002', 'skillId 必须是基础 id（官服 20005 同形）');
  assert.equal(b.skillUUID, '60002001', 'skillUUID 是 realId');
  assert.equal(b.releaserId, 'self');
  assert.equal(b.skillEffectId, '');
  // 把这条**服务端真 payload** 原样喂给客户端真 JS。
  const { ctx: cli } = makeClient(CLIENT_SRC);
  cli.onBuffSkillUsed(frame.body);
  assert.equal(cli.buffSkillCanUse(60002), false, '服务端真 payload 必须让客户端判定「已有 buff」');
  // 到期：服务端 setTimeout 发的是 type=1 同形帧（官服 #16）。这里直接构造同形帧喂客户端。
  const removeBody = { id: 'self', buffs: [{ layer: 1, uuid: b.uuid, tId: 'sszf', type: 1, skillId: '60002', releaserId: 'self', skillUUID: '60002001', skillEffectId: '' }] };
  cli.onBuffSkillUsed(removeBody);
  assert.equal(cli.buffSkillCanUse(60002), true, '移除帧后恢复可放');
});

test('b19q :: 端到端 —— 王者圣印 60003001 同样走通（第二条圣骑士 buff）', { skip: BOTH_SKIP }, () => {
  const { pushBuff, sent, ctx } = makeServer();
  const sbf = resolveSkillBuff('60003001', buffIdx, skillIdx);
  // r399 Batch 21E：返回值多 selfBuff（发帧层据此对带怪目标的施法也发 112）。
  assert.deepEqual(sbf, { tId: 'wzsy', baseSkillId: '60003', durationMs: 120000, selfBuff: true });
  pushBuff(ctx, sbf.tId, wireOf(sbf.durationMs), sbf.baseSkillId, '60003001', 0);
  const b = sent[0].body.buffs[0];
  assert.equal(b.tId, 'wzsy');
  assert.equal(b.skillId, '60003');
  assert.equal(b.letfTime, '120100');
  const { ctx: cli } = makeClient(CLIENT_SRC);
  cli.onBuffSkillUsed(sent[0].body);
  assert.equal(cli.buffSkillCanUse(60003), false);
});

test('b19q :: 端到端 —— 官方已登记技能 20005001 行为不变（不回归）', { skip: BOTH_SKIP }, () => {
  const { pushBuff, sent, ctx } = makeServer();
  const sbf = resolveSkillBuff('20005001', buffIdx, skillIdx);
  assert.deepEqual(sbf, { tId: 'aszh', baseSkillId: '20005', durationMs: 120000, selfBuff: true });
  pushBuff(ctx, sbf.tId, wireOf(sbf.durationMs), sbf.baseSkillId, '20005001', 0);
  const b = sent[0].body.buffs[0];
  // 官服 20261124-s1 #1 实测：tId=aszh / skillId=20005 / skillUUID=20005001 / letfTime=120100。
  assert.equal(b.tId, 'aszh');
  assert.equal(b.skillId, '20005');
  assert.equal(b.skillUUID, '20005001');
  assert.equal(b.letfTime, '120100');
  assert.equal(b.type, 0);
  const { ctx: cli } = makeClient(CLIENT_SRC);
  cli.onBuffSkillUsed(sent[0].body);
  assert.equal(cli.buffSkillCanUse(20005), false);
});

test('b19q :: 端到端 —— 未映射技能（无同名）不得产出任何 buff 帧', { skip: BOTH_SKIP }, () => {
  const { pushBuff, sent, ctx } = makeServer();
  for (const realId of ['10011001', '10017001', '40002001', '20002001']) {
    const sbf = resolveSkillBuff(realId, buffIdx, skillIdx);
    assert.equal(sbf, null, realId + ' 不该命中（无同名/多同名/非自身增益）');
  }
  assert.equal(sent.length, 0, '一条帧都不该发');
  void pushBuff; void ctx;
});

test('b19q :: 端到端 —— 到期移除帧由服务端真 setTimeout 产出，且与官服 #16 同形', { skip: BOTH_SKIP }, async () => {
  const { pushBuff, sent, ctx } = makeServer();
  const sbf = resolveSkillBuff('60002001', buffIdx, skillIdx);
  // timerMs=60ms：把 120s 的到期压缩成 60ms，验证的仍是**同一段真代码**（setTimeout 里的 type=1 分支）。
  pushBuff(ctx, sbf.tId, wireOf(sbf.durationMs), sbf.baseSkillId, '60002001', 60);
  assert.equal(sent.length, 1, '先是 add 帧');
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(sent.length, 2, '到期必须补一条移除帧');
  const rm = sent[1];
  assert.equal(rm.msgId, 112);
  const b = rm.body.buffs[0];
  // 官服 20261124-s1 #16：{layer:1,uuid,tId:'aszh',type:1,skillId:'20005',releaserId,skillUUID:'20005001',skillEffectId:''}
  // 关键：移除帧**不带 letfTime**（带了会把客户端 buffEnd 续期）。
  assert.equal(b.type, 1);
  assert.equal(b.tId, 'sszf');
  assert.equal(b.skillId, '60002');
  assert.equal(b.skillUUID, '60002001');
  assert.equal(b.uuid, sent[0].body.buffs[0].uuid, '移除帧必须复用 add 帧的 uuid（客户端按 tId 索引）');
  assert.equal('letfTime' in b, false, '移除帧不得带 letfTime');
  // 喂客户端：add 后锁、remove 后放。
  const { ctx: cli } = makeClient(CLIENT_SRC);
  cli.onBuffSkillUsed(sent[0].body);
  assert.equal(cli.buffSkillCanUse(60002), false);
  cli.onBuffSkillUsed(rm.body);
  assert.equal(cli.buffSkillCanUse(60002), true);
});
