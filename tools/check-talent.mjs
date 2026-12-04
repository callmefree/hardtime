#!/usr/bin/env node
/**
 * r322 Stage 2 门禁：技能升级（C2S_182 → S2C_193）与职业天赋（190/191/192 + S2C_4 tag14/15 + 20013）。
 *
 * 用法：
 *   node --experimental-strip-types tools/check-talent.mjs --unit          # 离线：表口径/加点/重置/计费
 *   bash tools/run-talent-e2e.sh                                           # 起隔离服 + 灌夹具后跑 e2e
 *   PORT=9354 ROLE=pm3test2 WORLD_FILE=/workspace/.tmp/r322/talent/world.json \
 *     node --experimental-strip-types tools/check-talent.mjs --e2e
 *
 * 判据（对应 docs/r322-plan.md §五）：
 *   T01-08 天赋点曲线 / 加点校验（未知 id、职业不符、满级、前置天赋、needPoint 门槛、职业等级门槛、点数耗尽）
 *   T09-13 重置（公式 2×max(spent−20,0)、上限 resetTianfu_Cost、扣绑金、归零、无可重置）
 *   T14-16 talentListOf（只发已学、exp=等级、id 是字符串）/ 方案清单与默认方案
 *   T17-21 技能升级计费（SkillData 每级行 / 货币 10002 / 满级 / roleLv 门槛 / 未知技能）
 *   E01-12 端到端（真服真帧）：S2C_3 的 20013 = 等级×1、S2C_4 tag14/15、191 落库与回包、192 扣费归零、
 *          182 真扣绑金 + S2C_193 新等级、杀端重登后 vTalents 与 currSkillIndex 仍在
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T = (rel) => path.join(HERE, '..', rel);
const MODE = process.argv.includes('--e2e') ? 'e2e' : 'unit';
const checks = [];
const ck = (n, c, extra = '') => checks.push([n, !!c, extra]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TL = await import(T('server/src/modules/skill_talent/talent.ts'));
const SU = await import(T('server/src/modules/skill_talent/skillup.ts'));

if (MODE === 'unit') {
  /* ── 天赋点与表口径 ─────────────────────────────────────────── */
  ck('T01 点数曲线 = 等级 × 1（lv1=1 / lv30=30）+ GM 追加', TL.talentPointsTotal({ lv: 1 }) === 1
    && TL.talentPointsTotal({ lv: 30 }) === 30
    && TL.talentPointsTotal({ lv: 30, talentExtra: 5 }) === 35);
  ck('T02 解锁等级取 ConstantData.TalentUnlockLevel = 10', TL.talentUnlockLevel() === 10, String(TL.talentUnlockLevel()));
  ck('T03 重置上限取 ConstantData.resetTianfu_Cost = 50', TL.talentResetMaxCost() === 50, String(TL.talentResetMaxCost()));
  ck('T04 战士天赋树 47 个节点且每点都有 maxLv', TL.talentRoots(1).length === 47 && TL.talentRoots(1).every((r) => r.maxLv > 0),
    `roots=${TL.talentRoots(1).length}`);
  ck('T05 方案清单带 openLv（1 / 16 / 999）', JSON.stringify(TL.talentOpenAscriptions(1)) === JSON.stringify([
    { ascription: 1, openLv: 1 }, { ascription: 3, openLv: 16 }, { ascription: 2, openLv: 999 },
  ]), JSON.stringify(TL.talentOpenAscriptions(1)));

  /* ── 加点校验 ──────────────────────────────────────────────── */
  const p = { lv: 30, vocation: 1, money: 1000, talents: {}, talentExtra: 0 };
  ck('T06 未知天赋 id 拒绝', TL.talentAdd(p, 999999).reason === 'unknown-talent');
  ck('T07 别的职业的天赋 id 拒绝', (() => {
    const other = TL.talentRows().find((r) => r.lv === 1 && r.profession !== 1);
    return !!other && TL.talentAdd(p, other.id).reason === 'vocation-mismatch';
  })());
  const a1 = TL.talentAdd(p, 1000);
  const a2 = TL.talentAdd(p, 1000);
  const a3 = TL.talentAdd(p, 1000);
  const a4 = TL.talentAdd(p, 1000);
  ck('T08 加点逐级 +1 且封顶 maxLv=3', a1.ok && a1.lv === 1 && a2.lv === 2 && a3.lv === 3 && !a4.ok && a4.reason === 'max-level',
    `1..3 ok, 4th=${a4.reason}`);
  ck('T09 前置天赋未满拒绝（1004 需 1001≥1）', TL.talentAdd(p, 1004).reason === 'pre-talent');
  p.talents['1001'] = 1;
  ck('T10 needPoint 门槛（1004 需该树投入≥5）', TL.talentAdd(p, 1004).reason === 'need-point');
  p.talents['1001'] = 5;
  ck('T11 门槛满足后可加', TL.talentAdd(p, 1004).ok === true);
  ck('T12 职业等级 10 以下锁定', TL.talentAdd({ ...p, lv: 9 }, 1011).reason === 'level-locked');
  const poor = { lv: 10, vocation: 1, money: 0, talents: {}, talentExtra: 0 };
  ck('T13 点数耗尽拒绝（lv10 只有 10 点，投满后第 11 点被拒）', (() => {
    let n = 0;
    for (const r of TL.talentRoots(1).filter((x) => x.ascription === 1)) {
      for (let i = 0; i < r.maxLv; i++) if (TL.talentAdd(poor, r.id).ok) n += 1;
      if (n > 10) break;
    }
    return n === 10 && TL.talentSpentIn(poor, 1) === 10;
  })(), `spent=${TL.talentSpentIn(poor, 1)}`);

  /* ── 重置 ─────────────────────────────────────────────────── */
  const r = { lv: 40, vocation: 1, money: 1000, talents: { 1000: 3, 1001: 5 } , talentExtra: 0 };
  const r0 = TL.talentReset(r, 1);
  ck('T14 重置花费 = 2×max(spent−20,0) 且扣绑金', r0.ok && r0.spent === 8 && r0.cost === 0 && r.money === 1000,
    `spent=${r0.spent} cost=${r0.cost}`);
  const r2 = { lv: 40, vocation: 1, money: 1000, talents: { 1000: 3, 1001: 5 }, talentExtra: 60 };
  // spent=8 不够 20 ⇒ 先把树点满到 30 再重置，验证 cap 与归零
  const tree = TL.talentRoots(1).filter((x) => x.ascription === 1);
  let spent = 8;
  for (const row of tree) {
    for (let i = Number(r2.talents[row.id] ?? 0); i < row.maxLv && spent < 30; i++) { r2.talents[row.id] = i + 1; spent += 1; }
    if (spent >= 30) break;
  }
  const r1 = TL.talentReset(r2, 1);
  ck('T15 重置扣费 2×(30−20)=20 并全部归零', r1.ok && r1.cost === 20 && r2.money === 980
    && TL.talentRoots(1).filter((x) => x.ascription === 1).every((x) => Number(r2.talents[x.id] ?? 0) === 0),
    `cost=${r1.cost} money=${r2.money}`);
  ck('T16 空树重置拒绝 nothing-to-reset', TL.talentReset({ lv: 40, vocation: 1, money: 1000, talents: {} }, 1).reason === 'nothing-to-reset');
  ck('T17 钱不够拒绝 no-money（投入 30 ⇒ 需 20 绑金，只有 5）', (() => {
    const poor2 = { lv: 40, vocation: 1, money: 5, talents: {}, talentExtra: 60 };
    let n = 0;
    for (const row of tree) {
      for (let i = 0; i < row.maxLv && n < 30; i++) { poor2.talents[row.id] = i + 1; n += 1; }
      if (n >= 30) break;
    }
    const res = TL.talentReset(poor2, 1);
    return res.reason === 'no-money' && poor2.money === 5;
  })());

  /* ── 下发形状 ─────────────────────────────────────────────── */
  const lv = TL.talentListOf({ lv: 30, vocation: 1, talents: { 1000: 2, 1001: 0, 1004: 1 } });
  ck('T18 vTalents 只发已学节点（exp=等级、id 字符串）', lv.length === 2
    && lv.every((x) => Number(x.exp) > 0 && typeof x.id === 'string')
    && lv.some((x) => x.id === '1000' && x.exp === 2) && lv.some((x) => x.id === '1004' && x.exp === 1), JSON.stringify(lv));
  ck('T19 未学天赋 vTalents 为空数组', TL.talentListOf({ lv: 30, vocation: 1, talents: {} }).length === 0);
  ck('T20 默认方案 = TalentOpenData.sort 首档（战士 = 1）', TL.talentDefaultIndex({ vocation: 1 }) === 1);

  /* ── 技能升级计费 ─────────────────────────────────────────── */
  ck('T21 SkillData 行可读（10004 lv1 → roleLv 7 / 250 绑金）', (() => {
    const row = SU.skillRowAt('10004', 1);
    const plan = SU.skillUpPlan('10004', 1, 10);
    return row?.roleLv === 7 && plan.ok && plan.amount === 250 && plan.currency === 10002 && plan.nextLv === 2;
  })());
  ck('T22 满级拒绝', SU.skillUpPlan('10004', 10, 99).reason === 'max-level');
  ck('T23 roleLv 不够拒绝', SU.skillUpPlan('10004', 1, 1).reason === 'role-lv');
  ck('T24 未知技能拒绝', SU.skillUpPlan('99999999', 1, 99).reason === 'no-row');
  ck('T25 花费逐级递增（lv2 = 500）', (() => { const q = SU.skillUpPlan('10004', 2, 99); return q.ok && q.amount === 500; })());
} else {
  /* ── 端到端 ───────────────────────────────────────────────── */
  const PORT = Number(process.env.PORT ?? 9354);
  const HOST = process.env.HOST ?? '127.0.0.1';
  const ACC = process.env.ACC ?? 'test2';
  const ROLE = process.env.ROLE ?? 'pm3test2';
  const WORLD = process.env.WORLD_FILE ?? '/workspace/.tmp/r322/talent/world.json';

  const protobuf = (await import('protobufjs')).default;
  const WebSocket = (await import('ws')).default;
  const root = protobuf.loadSync(T('proto/hot/gamepb.proto'));
  const map = JSON.parse(readFileSync(T('proto/hot/msgmap.json'), 'utf8'));

  const got = [];
  const ws = new WebSocket(`ws://${HOST}:${PORT}`);
  ws.on('message', (buf) => {
    const b = Buffer.from(buf);
    const id = b.readInt16LE(6);
    const name = map.resp[String(id)];
    let d = null;
    if (name && b.length > 14) {
      try { const t = root.lookupType(name); d = t.toObject(t.decode(b.subarray(14)), { defaults: false, arrays: true }); } catch { /* 断言层处理 */ }
    }
    got.push({ id, d });
  });
  const send = (id, o) => {
    const name = map.req[String(id)];
    let body = Buffer.alloc(0);
    if (name && o) { const t = root.lookupType(name); body = Buffer.from(t.encode(t.fromObject(o)).finish()); }
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(0, 6);
    body.copy(b, 8);
    ws.send(b);
  };
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  const worldOf = () => JSON.parse(readFileSync(WORLD, 'utf8'));
  const me = () => (worldOf().players ?? []).find((x) => x.id === ROLE);
  const waitFor = async (pred, timeoutMs = 5000) => {
    const t0 = Date.now();
    for (;;) {
      if (pred(me())) return true;
      if (Date.now() - t0 > timeoutMs) return false;
      await sleep(120);
    }
  };
  const lastOf = (id, from = 0) => [...got.slice(from)].reverse().find((f) => f.id === id) ?? null;
  const attrOf = (d, key) => (d?.attrs ?? []).find((a) => Number(a.key) === key)?.value;

  const login = async () => { send(1, { accId: ACC }); await sleep(250); send(3, { str: ROLE }); await sleep(1400); };

  await login();
  const p0 = me();
  const from0 = got.length;
  ck('E01 夹具角色存在且等级 ≥ 10', !!p0 && Number(p0.lv) >= 10, `${ROLE} lv=${p0?.lv}`);
  const s4 = lastOf(4);
  ck('E02 S2C_4 带 tag14 currSkillIndex = 默认方案 1', Number(s4?.d?.currSkillIndex) === 1, JSON.stringify(s4?.d?.currSkillIndex));
  ck('E03 S2C_4 带 tag15 vTalents（初始为空数组/未下发）', Array.isArray(s4?.d?.vTalents) ? s4.d.vTalents.length === 0 : true,
    JSON.stringify(s4?.d?.vTalents));
  const s3 = lastOf(3);
  ck('E04 S2C_3 的 20013 = 等级 × 1（总点数）', String(attrOf(s3?.d, 20013)) === String(Number(p0.lv) * 1),
    `20013=${attrOf(s3?.d, 20013)} lv=${p0?.lv}`);

  // 191 加点：客户端 VocationTalentDlgUI 原样 {strValue:talentId,intValue:0}
  let from = got.length;
  send(191, { intValue: 0, strValue: '1000' });
  await sleep(700);
  const up1 = lastOf(191, from);
  ck('E05 191 回包 strValue=talentId 且 intValue=0（TalentManager.talentUpgrade 认它）',
    String(up1?.d?.strValue ?? '') === '1000' && Number(up1?.d?.intValue ?? 0) === 0, JSON.stringify(up1?.d));
  await waitFor((q) => Number(q.talents?.['1000'] ?? 0) === 1);
  ck('E06 加点落库 p.talents[1000]=1', Number(me()?.talents?.['1000'] ?? 0) === 1, JSON.stringify(me()?.talents));

  // 满级拦截：1000 maxLv=3，再加两次到 3，第 4 次不涨
  send(191, { intValue: 0, strValue: '1000' });
  send(191, { intValue: 0, strValue: '1000' });
  await sleep(700);
  send(191, { intValue: 0, strValue: '1000' });
  await sleep(700);
  ck('E07 加点封顶 maxLv=3（第 4 次不涨）', Number(me()?.talents?.['1000'] ?? 0) === 3, `lv=${me()?.talents?.['1000']}`);

  // 前置未满 ⇒ 1004 拒绝
  from = got.length;
  send(191, { intValue: 0, strValue: '1004' });
  await sleep(600);
  ck('E08 前置天赋未满时 1004 不加（仍回包同 id 不崩 UI）', Number(me()?.talents?.['1004'] ?? 0) === 0
    && String(lastOf(191, from)?.d?.strValue ?? '') === '1004');

  // 190 切换方案（ascription 3 需 lv16；夹具 lv≥16 才应落库）
  const lvNow = Number(me()?.lv ?? 0);
  from = got.length;
  send(190, { it: lvNow >= 16 ? 3 : 2 });
  await sleep(700);
  const wantIdx = lvNow >= 16 ? 3 : 2;
  // 落盘是异步 flush（store.flush）⇒ 内存态比磁盘早一拍，必须轮询到条件成立再断言。
  await waitFor((q) => Number(q.talentIndex ?? 0) === wantIdx);
  ck('E09 190 回显 it 且合法档位落库 talentIndex', Number(lastOf(190, from)?.d?.it) === wantIdx
    && Number(me()?.talentIndex ?? 0) === wantIdx, `talentIndex=${me()?.talentIndex}`);

  // 192 重置：spent=3 < 20 ⇒ 免费；回包 {it1,it2:0}；节点归零
  from = got.length;
  send(192, { it1: 1, it2: 0 });
  await sleep(700);
  const rst = lastOf(192, from);
  await waitFor((q) => Number(q.talents?.['1000'] ?? 0) === 0);
  ck('E10 192 回包 it1/it2 且该方案全部归零', Number(rst?.d?.it1 ?? -1) === 1 && Number(rst?.d?.it2 ?? -1) === 0
    && Number(me()?.talents?.['1000'] ?? 0) === 0, JSON.stringify(rst?.d));

  // 182 技能升级：真扣绑金 + S2C_193 新等级
  const moneyBefore = Number(me()?.money ?? 0);
  const skills0 = me()?.skills ?? [];
  const sid = String(skills0.find((s) => String(s.id) !== '10000')?.id ?? '10004');
  const lvBefore = Number(skills0.find((s) => String(s.id) === sid)?.lv ?? 1);
  const plan = SU.skillUpPlan(sid, lvBefore, Number(me()?.lv ?? 0));
  from = got.length;
  send(182, { str: sid });
  await sleep(900);
  const s193 = lastOf(193, from);
  const row193 = (s193?.d?.skillList ?? []).find((x) => String(x.id) === sid);
  await waitFor((q) => Number((q.skills ?? []).find((s) => String(s.id) === sid)?.lv ?? 0) === lvBefore + 1);
  const moneyAfter = Number(me()?.money ?? 0);
  ck('E11 182 真扣绑金（SkillData 行额）', plan.ok && moneyBefore - moneyAfter === plan.amount,
    `delta=${moneyBefore - moneyAfter} want=${plan.ok ? plan.amount : 'n/a'}`);
  ck('E12 S2C_193 回推新等级', Number(row193?.lv ?? 0) === lvBefore + 1, `lv=${lvBefore}->${row193?.lv}`);

  // 重登：vTalents 持久化（砍掉重连后重新加一点，再杀端重登验证 tag15 回填）
  send(191, { intValue: 0, strValue: '1001' });
  await sleep(700);
  await waitFor((q) => Number(q.talents?.['1001'] ?? 0) >= 1);
  const lvKeep = Number(me()?.talents?.['1001'] ?? 0);
  ck('E13 第二条天赋加点落库（1001）', lvKeep >= 1, `1001=${lvKeep}`);
  ws.close();
  await sleep(300);
  const ws2 = new WebSocket(`ws://${HOST}:${PORT}`);
  const got2 = [];
  ws2.on('message', (buf) => {
    const b = Buffer.from(buf);
    const id = b.readInt16LE(6);
    const name = map.resp[String(id)];
    let d = null;
    if (name && b.length > 14) {
      try { const t = root.lookupType(name); d = t.toObject(t.decode(b.subarray(14)), { defaults: false, arrays: true }); } catch { /* ignore */ }
    }
    got2.push({ id, d });
  });
  await new Promise((res, rej) => { ws2.on('open', res); ws2.on('error', rej); });
  const send2 = (id, o) => {
    const name = map.req[String(id)];
    let body = Buffer.alloc(0);
    if (name && o) { const t = root.lookupType(name); body = Buffer.from(t.encode(t.fromObject(o)).finish()); }
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(0, 6);
    body.copy(b, 8);
    ws2.send(b);
  };
  send2(1, { accId: ACC }); await sleep(250);
  send2(3, { str: ROLE }); await sleep(1500);
  const s4b = [...got2].reverse().find((f) => f.id === 4)?.d;
  const vt = s4b?.vTalents ?? [];
  ck('E14 重登后 vTalents 带已学天赋（exp = 等级）', vt.some((x) => String(x.id) === '1001' && Number(x.exp) === lvKeep),
    JSON.stringify(vt));
  ck('E15 重登后 currSkillIndex 保持切换后的方案', Number(s4b?.currSkillIndex) === wantIdx, `currSkillIndex=${s4b?.currSkillIndex}`);
  ck('E16 重登后技能等级仍是升级后的值', Number((me()?.skills ?? []).find((s) => String(s.id) === sid)?.lv ?? 0) === lvBefore + 1
    && Number((s4b?.skills ?? []).find((s) => String(s.id) === sid)?.lv ?? 0) === lvBefore + 1);
  ws2.close();
}

const ok = checks.every((c) => c[1]);
for (const [n, c, extra] of checks) console.log((c ? 'ok   ' : 'FAIL ') + n + (extra ? ' :: ' + extra : ''));
console.log((ok ? 'PASS' : 'FAIL') + ` talent-${MODE} n=${checks.length}`);
process.exit(ok ? 0 : 1);
