// tools/check-hexfield.mjs — 第 133 轮跨服矿场 Hex 战场核心族验证（只读、可复跑）
// 覆盖 C2S/S2C：1994 / 2000 / 2009 / 2010 / 2019 / 2020 / 2021 / 2025 / 2026
// 用法：
//   node tools/check-hexfield.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r133/world.json node tools/check-hexfield.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const H = await import('../server/src/modules/hex/hexfield.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = { id: 'p1', name: '测试', lv: 51, hexfield: {} };
  const iso = (s) => /^\d+$/.test(String(s)) && Number(s) > 1e12;

  // ---- 配置与阶段 ----
  ck('体力上限 100', H.hexTiliMax() === 100);
  const ph = H.hexPhases();
  ck('阶段四段 1/2/3/4', ph.map((x) => x.stage).join(',') === '1,2,3,4');
  ck('阶段时长 35/8/22/5 分钟', ph.map((x) => x.ms).join(',') === '2100000,480000,1320000,300000');
  ck('复活冷却 15000ms', H.hexReliveMs() === 15000);
  ck('战斗耗体力 10', H.hexBattleCostTili() === 10);
  ck('标记上限 20', H.hexMarkLimit() === 20);
  ck('复活道具 I0020141', H.hexReliveItem().tempId === 'I0020141');
  const now = 1794999999000;
  const st = H.hexStageAt(now);
  ck('当前阶段在 1..4', st.stage >= 1 && st.stage <= 4);
  ck('阶段区间包住 now', st.start <= now && now < st.end);
  ck('区间末尾仍属本阶段', H.hexStageAt(st.end - 1).stage === st.stage);
  ck('下个区间起点对齐', H.hexStageAt(st.end).start === st.end);
  ck('阶段剩余 <= 本段时长', st.end - now <= ph.find((x) => x.stage === st.stage).ms);
  ck('技能池 6 个非空 id', H.hexPoolIds().length === 6 && H.hexPoolIds().every((x) => !!x));
  ck('面板候选槽 3 个', H.hexSkillSlots() === 3);

  // ---- 1994 个人通用信息 ----
  const ci = H.hexCommonInfoPayload(fake, now);
  ck('1994 curTili 满体 100', ci.curTili === 100);
  ck('1994 reliveEndTime 0', ci.reliveEndTime === 0);
  ck('1994 order/exitCount/deathCount 0', ci.order === 0 && ci.exitCount === 0 && ci.deathCount === 0);
  ck('1994 buzhenList 是数组', Array.isArray(ci.buzhenList));
  ck('1994 buzhenList 至少 1 行（空=观战且客户端读 .length 会 TypeError）', ci.buzhenList.length >= 1);
  ck('1994 六字段齐全', ['deathCount', 'reliveEndTime', 'buzhenList', 'curTili', 'order', 'exitCount'].every((k) => k in ci));

  // ---- 2010 地图阶段 ----
  const mi = H.hexMapInfoPayload(fake, now);
  ck('2010 stage 合法', mi.stage >= 1 && mi.stage <= 4);
  ck('2010 stageRemainTime 毫秒串', iso(mi.stageRemainTime));
  ck('2010 stageRemainTime 等于阶段结束', Number(mi.stageRemainTime) === st.end);
  ck('2010 skillIds.strs 6 个', mi.skillIds.strs.length === 6);
  ck('2010 skillRefTime 字符串', typeof mi.skillRefTime === 'string');

  // ---- 2019/2020 技能 ----
  const sk = H.hexSkillPayload(fake, now);
  ck('2019 mySkills.strs 非空（客户端不判空）', sk.mySkills.strs.length >= 1);
  ck('2019 skillInfos 3 行', sk.skillInfos.length === 3);
  ck('2019 skillCount 对齐', sk.skillCount === 3);
  ck('2019 time 毫秒串', iso(sk.time));
  ck('2019 初始三槽都可换 isChange=1', sk.skillInfos.every((x) => Number(x.isChange) === 1));
  const cur3 = sk.skillInfos.map((x) => x.skillId);
  const chg = H.hexChangeSkill(fake, 1, cur3);
  ck('2020 重掷第 2 槽成功', chg.ok === true && chg.reason === 'ok');
  ck('2020 重掷后换成池内新技能', !!chg.skillId && cur3.includes(chg.skillId) === false && H.hexPoolIds().includes(chg.skillId));
  ck('2020 重掷后该槽 isChange 归 0', Number(fake.hexfield.skillInfos[1].isChange) === 0);
  ck('2020 其余槽 isChange 不变', Number(fake.hexfield.skillInfos[0].isChange) === 1 && Number(fake.hexfield.skillInfos[2].isChange) === 1);
  ck('2020 客户端避让集合生效', (() => {
    const s2 = H.hexChangeSkill(fake, 2, ['kc_week_1', 'kc_week_4', 'kc_week_3']);
    return s2.ok === true && s2.reason === 'ok' && ['kc_week_1', 'kc_week_3', 'kc_week_4'].includes(String(s2.skillId)) === false;
  })());
  ck('2020 越界返回失败', H.hexChangeSkill(fake, 9).ok === false);
  const pool = H.hexPoolIds();
  const firstSel = H.hexSelectSkill(fake, pool[0]);
  ck('2021 重复选择幂等', firstSel.ok === true && firstSel.reason === 'dup');
  const addSel = H.hexSelectSkill(fake, pool[1]);
  ck('2021 新增技能', addSel.ok === true && addSel.reason === 'ok' && fake.hexfield.mySkills.includes(pool[1]));
  ck('2021 未知技能拒绝', H.hexSelectSkill(fake, 'kc_bogus').ok === false);

  // ---- 2025/2026 标记 ----
  const ml0 = H.hexMarkListPayload(fake);
  ck('2025 marks 是数组', Array.isArray(ml0.marks));
  const add = H.hexMarkOp(fake, 1, '', '打这里', '3', 'build-a');
  const m0 = H.hexMarkListPayload(fake).marks;
  ck('2026 新增成功', add.ok === true && m0.length === 1);
  ck('2026 markId 形如 hex-mark-N', /^hex-mark-\d+$/.test(m0[0].markId));
  ck('2026 坐标在 0..15', m0[0].buildX >= 0 && m0[0].buildX <= 15 && m0[0].buildY >= 0 && m0[0].buildY <= 15);
  ck('2026 同建筑重复新增幂等', H.hexMarkOp(fake, 1, '', 'x', '1', 'build-a').reason === 'dup' && H.hexMarkListPayload(fake).marks.length === 1);
  ck('2026 无 buildId 拒绝', H.hexMarkOp(fake, 1, '', 'x', '1', '').reason === 'no-build');
  ck('2026 改标成功', H.hexMarkOp(fake, 3, m0[0].markId, '改过', '5', '').ok === true && H.hexMarkListPayload(fake).marks[0].markText === '改过');
  ck('2026 删除成功', H.hexMarkOp(fake, 2, m0[0].markId, '', '', '').ok === true && H.hexMarkListPayload(fake).marks.length === 0);
  ck('2026 删除不存在的标记失败', H.hexMarkOp(fake, 2, 'hex-mark-999', '', '', '').reason === 'no-mark');

  // ---- 2000 开战 / 2009 动作 ----
  const bs = H.hexBattleStart(fake, 0, 'build-b', '', now);
  ck('2000 攻城开战成功', bs.ok === true && bs.payload.intValue === 0 && bs.payload.strValue === 'build-b');
  ck('2000 回包 endTime 毫秒串', iso(bs.payload.strValue2) && Number(bs.payload.strValue2) > now);
  ck('2000 扣体力 10', fake.hexfield.curTili === 90);
  ck('2000 打队伍缺 teamId 拒绝', H.hexBattleStart(fake, 1, 'build-b', '', now).reason === 'no-team');
  ck('2000 无建筑拒绝', H.hexBattleStart(fake, 0, '', '', now).reason === 'no-building');
  fake.hexfield.curTili = 5; fake.hexfield.tiliAt = now;
  ck('2000 体力不足拒绝', H.hexBattleStart(fake, 0, 'build-b', '', now).reason === 'tili');
  fake.hexfield.curTili = 100; fake.hexfield.tiliAt = now;
  fake.hexfield.order = 2;
  ck('2000 已淘汰拒绝开战', H.hexBattleStart(fake, 0, 'build-b', '', now).reason === 'out');
  fake.hexfield.order = 0;
  const r1 = H.hexAction(fake, 0, now);
  ck('2009 撤退计数 +1', r1.ok === true && r1.reason === 'retreat' && fake.hexfield.exitCount === 1);
  fake.hexfield.reliveEndTime = now + 5000;
  ck('2009 冷却未到拒绝复活', H.hexAction(fake, 1, now).reason === 'not-yet');
  fake.hexfield.reliveEndTime = now - 1000;
  const r2 = H.hexAction(fake, 1, now);
  ck('2009 冷却到点复活成功', r2.ok === true && r2.reason === 'relive' && fake.hexfield.reliveEndTime === 0);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS hexfield-unit' : 'FAIL hexfield-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL hexfield (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1994, 2000, 2009, 2010, 2019, 2020, 2021, 2025, 2026]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 5100; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const anyCode = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid);
const iso = (s) => /^\d+$/.test(String(s)) && Number(s) > 1e12;

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL hexfield (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);

// 清场：把上一轮残留的标记删掉，保证探针可复跑
a.clear();
let u = await a.send(2025, null);
await sleep(700);
const leftovers = a.got.filter((f) => f.id === 2025 && f.code === 0);
for (const f of leftovers) {
  for (const m of (f.d?.marks ?? [])) await a.send(2026, { intValue: 2, strValue: m.markId });
}
if (leftovers.length) await sleep(400);

// ---- 1994 个人通用信息 ----
a.clear(); u = await a.send(1994, null); let f = await waitF(() => resp(a, 1994, u));
ck('1994 code=0', !!f);
ck('1994 curTili 0..100', Number(f?.d?.curTili ?? 0) >= 0 && Number(f?.d?.curTili ?? 0) <= 100);
ck('1994 order 为 0/缺省', !f?.d?.order);
ck('1994 exitCount 数值', Number.isFinite(Number(f?.d?.exitCount ?? 0)));
ck('1994 buzhenList 至少 1 行', Array.isArray(f?.d?.buzhenList) && f.d.buzhenList.length >= 1);
ck('1994 buzhenList 行含 intValue/strValue', f?.d?.buzhenList?.every((x) => 'intValue' in x && typeof x.strValue === 'string') === true);

// ---- 2010 地图阶段 ----
a.clear(); u = await a.send(2010, null); f = await waitF(() => resp(a, 2010, u));
ck('2010 code=0', !!f);
ck('2010 stage 1..4', Number(f?.d?.stage ?? 0) >= 1 && Number(f?.d?.stage ?? 0) <= 4);
ck('2010 stageRemainTime 毫秒串', iso(f?.d?.stageRemainTime));
ck('2010 skillIds.strs 6 个', (f?.d?.skillIds?.strs ?? []).length === 6);
ck('2010 skillRefTime 字符串', typeof f?.d?.skillRefTime === 'string');

// ---- 2019 技能 ----
a.clear(); u = await a.send(2019, { str: '' }); f = await waitF(() => resp(a, 2019, u));
ck('2019 code=0', !!f);
ck('2019 mySkills.strs 非空', (f?.d?.mySkills?.strs ?? []).length >= 1);
ck('2019 skillInfos 3 行', (f?.d?.skillInfos ?? []).length === 3);
ck('2019 skillCount 3', Number(f?.d?.skillCount ?? 0) === 3);
ck('2019 time 毫秒串', iso(f?.d?.time));
const cur3 = (f?.d?.skillInfos ?? []).map((x) => x.skillId);
ck('2019 三个候选 id 非空', cur3.length === 3 && cur3.every((x) => !!x));

// ---- 2020 换技能（客户端 button_change 会把当前三个 id 放在 strValue2..4 发上来）----
a.clear(); u = await a.send(2020, { intValue: 1, strValue: 'kc_week_1', strValue2: cur3[0], strValue3: cur3[1], strValue4: cur3[2] });
f = await waitF(() => resp(a, 2020, u));
ck('2020 code=0', !!f);
ck('2020 第 2 槽重掷成新技能', !!f?.d?.skillInfos?.[1]?.skillId && cur3.includes(String(f.d.skillInfos[1].skillId)) === false);
ck('2020 第 2 槽 isChange 归 0', Number(f?.d?.skillInfos?.[1]?.isChange ?? 9) === 0);
ck('2020 重掷后仍 3 行', (f?.d?.skillInfos ?? []).length === 3);
a.clear(); u = await a.send(2020, { intValue: 9, strValue: '' });
f = await waitF(() => anyCode(a, 2020, u));
ck('2020 越界回 -1', f?.code === -1);

// ---- 2021 选技能（无 resp 类型，只看 code 帧）----
a.clear(); u = await a.send(2021, { str1: '', str2: 'kc_week_2' });
f = await waitF(() => anyCode(a, 2021, u));
ck('2021 回 code=0 帧', f?.code === 0);
a.clear(); u = await a.send(2019, { str: '' }); f = await waitF(() => resp(a, 2019, u));
ck('2021 后 2019 含 kc_week_2', (f?.d?.mySkills?.strs ?? []).includes('kc_week_2'));
a.clear(); u = await a.send(2021, { str1: '', str2: 'kc_bogus' });
f = await waitF(() => anyCode(a, 2021, u));
ck('2021 未知技能回 -1', f?.code === -1);

// ---- 2025 空列表：不下发任何帧（客户端 for 循环不判空）----
a.clear(); await a.send(2025, null); await sleep(800);
ck('2025 无标记时不下发帧', a.got.filter((x) => x.id === 2025).length === 0);

// ---- 2026 新增标记 -> 推 2026 + 2025 ----
a.clear(); u = await a.send(2026, { intValue: 1, strValue: '', strValue2: '集火这里', strValue3: '3', strValue4: 'hex-build-1' });
const f26 = await waitF(() => anyCode(a, 2026, u));
ck('2026 code=0', f26?.code === 0);
const push25 = await waitF(() => a.got.find((x) => x.id === 2025 && x.code === 0));
ck('2026 后推 2025', !!push25);
ck('2025 marks 1 行', (push25?.d?.marks ?? []).length === 1);
const mk = (push25?.d?.marks ?? [])[0];
ck('2025 markId 非空', String(mk?.markId ?? '') !== '');
ck('2025 markText 对齐', String(mk?.markText ?? '') === '集火这里');
ck('2025 坐标 0..15', Number(mk?.buildX ?? -1) >= 0 && Number(mk?.buildX ?? -1) <= 15);
ck('2025 buildId 对齐', String(mk?.buildId ?? '') === 'hex-build-1');

// ---- 2026 改标 ----
a.clear(); u = await a.send(2026, { intValue: 3, strValue: mk?.markId ?? '', strValue2: '改标成功', strValue3: '5', strValue4: '' });
const f26b = await waitF(() => anyCode(a, 2026, u));
ck('2026 改标 code=0', f26b?.code === 0);
const push25b = await waitF(() => a.got.find((x) => x.id === 2025 && x.code === 0));
ck('改标后 markText 更新', String((push25b?.d?.marks ?? [])[0]?.markText ?? '') === '改标成功');

// ---- 2000 开战 ----
a.clear(); u = await a.send(2000, { intValue: 0, strValue: 'hex-build-1' }); f = await waitF(() => anyCode(a, 2000, u));
ck('2000 攻城 code=0', f?.code === 0);
ck('2000 intValue 回 battleType 0', Number(f?.d?.intValue ?? -1) === 0);
ck('2000 strValue 回建筑 id', String(f?.d?.strValue ?? '') === 'hex-build-1');
ck('2000 strValue2 回毫秒 endTime', iso(f?.d?.strValue2));
ck('2000 endTime 在未来', Number(f?.d?.strValue2 ?? 0) > Date.now() - 60000);
a.clear(); u = await a.send(2000, { intValue: 1, strValue: 'hex-build-1' }); f = await waitF(() => anyCode(a, 2000, u));
ck('2000 打队伍缺 teamId 回 -1', f?.code === -1);

// ---- 2009 撤退 / 复活 ----
a.clear(); u = await a.send(2009, { it: 0 });
f = await waitF(() => anyCode(a, 2009, u));
ck('2009 撤退 code=0', f?.code === 0);
const push94 = await waitF(() => a.got.find((x) => x.id === 1994 && x.code === 0 && x.uuid === 0));
ck('2009 后推 1994', !!push94);
ck('2009 后 exitCount>=1', Number(push94?.d?.exitCount ?? 0) >= 1);
a.clear(); u = await a.send(2009, { it: 1 });
f = await waitF(() => anyCode(a, 2009, u));
ck('2009 复活 code=0', f?.code === 0);

// ---- 清理：删除标记（列表回到 0 行且不再下发 2025）----
a.clear(); u = await a.send(2026, { intValue: 2, strValue: mk?.markId ?? '' });
const f26c = await waitF(() => anyCode(a, 2026, u));
ck('2026 删除 code=0', f26c?.code === 0);
a.clear(); await a.send(2025, null); await sleep(800);
ck('删除后 2025 不再下发空帧', a.got.filter((x) => x.id === 2025 && x.code === 0).length === 0);
a.clear(); u = await a.send(2026, { intValue: 2, strValue: mk?.markId ?? '' });
const f26d = await waitF(() => anyCode(a, 2026, u));
ck('2026 删除不存在的标记回 -1', f26d?.code === -1);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS hexfield' : 'FAIL hexfield');
try { a.ws.close(); } catch (e) { /* ignore */ }
process.exit(pass === checks.length ? 0 : 1);
