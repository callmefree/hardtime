// tools/check-guildskill.mjs - 第 189 轮 Batch-B5：帮派 231/254/262/282/283
// 用法：
//   node --experimental-strip-types tools/check-guildskill.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/world.json node tools/check-guildskill.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r189/world-old.json node tools/check-guildskill.mjs
// 断言依据（均来自 client-hot 消费点）：
//   231 IdMsg{str:帮派名}：两表 resp 都没有 → 只 ack；GuildCreateDlg 收到 code==0 才关面板再发 233。
//   254 IntStrMsg{intValue:1 同意/0 拒绝,strValue:帮派id}：两表 resp 都没有 → 只 ack。
//   262 IdMsg{str:技能id} → IntStrMsg{strValue:技能id,intValue:新等级}；花费取 FamilySkillCfg 当前等级行。
//   282 IntMsg{it:筛选下标}：HOT-only；ConstantData.oneKeyGuildFliter=20,40,60,80,100,120,140,-1。
//   283 IdMsg{str:技能id} → IntStrMsg{strValue:技能id,intValue:新品阶}：HOT-only。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const G = await import('../server/src/modules/guild/guildskill.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const sz = G.gsTableSizes();
  ck('FamilySkillCfg 有 10 个技能 id', sz.skillIds === 10);
  ck('FamilySkillCfg 共 1510 行', sz.skillRows === 1510);
  ck('FamilyData 10 行', sz.guildLvRows === 10);
  ck('GuildSkillUpGradeData 15 行', sz.gradeRows === 15);
  ck('oneKeyGuildFliter 末位是 -1（不限）', sz.oneKeyLevels[sz.oneKeyLevels.length - 1] === -1);
  ck('createCost=200 且 createLv=1', sz.createCost === 200 && sz.createLv === 1);
  ck('等级不足时门槛拒绝', G.gsCreateGate(0, 99999).reason === 'lv');
  ck('钻石不足时门槛拒绝', G.gsCreateGate(50, 10).reason === 'gold');
  ck('门槛通过', G.gsCreateGate(50, 5000).ok === true);
  ck('名字空被拒', G.gsNameCheck('   ', 8).reason === 'empty');
  ck('名字超 8 字被拒', G.gsNameCheck('一二三四五六七八九', 8).reason === 'too-long');
  ck('名字 8 字通过', G.gsNameCheck('一二三四五六七八', 8).ok === true);
  ck('254 只认 1/0', G.gsInviteAnswer(1) === 'accept' && G.gsInviteAnswer(0) === 'reject' && G.gsInviteAnswer(2) === null);
  ck('技能 10000 存在、99999 不存在', G.gsSkillKnown('10000') && !G.gsSkillKnown('99999'));
  const p0 = G.gsSkillUpgradePlan('10000', 0, 3);
  ck('lv0 升 1 级花费 50 贡献', p0.ok === true && p0.nextLv === 1 && p0.contribute === 50);
  const p10 = G.gsSkillUpgradePlan('10000', 10, 3);
  ck('lv10 升 11 级花费 300 贡献', p10.ok === true && p10.nextLv === 11 && p10.contribute === 300);
  // needLv 与 maxLv 同源（needLv = floor(lv/10)+1，maxLv = 10*帮派等级），
  // 因此「未到上限时 needLv 恒满足」是表结构事实：真正卡住的是 maxLv。全表扫描确认无 guild-lv 分支。
  ck('帮派等级上限 skilllv=10 时 lv10 已满', G.gsSkillUpgradePlan('10000', 10, 1).maxLv === 10);
  ck('扫描 lv0..150 × 帮派 1..10 无 guild-lv 拒绝（needLv 恒被 maxLv 覆盖）', (() => {
    for (let gl = 1; gl <= 10; gl++) for (let lv = 0; lv <= 150; lv++) if (G.gsSkillUpgradePlan('10000', lv, gl).reason === 'guild-lv') return false;
    return true;
  })());
  ck('lv150 已满级', G.gsSkillUpgradePlan('10000', 150, 10).reason === 'max-lv');
  ck('262 回包 strValue 是技能 id、intValue 是新等级', (() => { const r = G.gsSkillUpPayload('10000', 11); return r.strValue === '10000' && r.intValue === 11; })());
  const g1 = G.gsGradePlan(0, 11);
  ck('1 阶门槛 skillLv=10、花费 I0030097x100 + 10002x1000', g1.ok === true && g1.nextGrade === 1 && g1.needSkillLv === 10 && g1.items.length === 2 && g1.items[0].tempId === 'I0030097' && g1.items[0].count === 100 && g1.items[1].count === 1000);
  ck('技能等级不足时升阶被拒', G.gsGradePlan(1, 11).reason === 'skill-lv');
  ck('15 阶已满', G.gsGradePlan(15, 150).reason === 'max-grade');
  ck('283 回包 strValue 是技能 id、intValue 是新品阶', (() => { const r = G.gsGradePayload('10000', 1); return r.strValue === '10000' && r.intValue === 1; })());
  ck('282 下标 0 阈值 20、末位不限', G.gsOneKeyThresholdOf(0) === 20 && G.gsOneKeyThresholdOf(7) === 0 && G.gsOneKeyThresholdOf(99) === 0);
  ck('装备等级可查（E01020001=20 / ET01070020=140）', G.gsEquipLevel('E01020001') === 20 && G.gsEquipLevel('ET01070020') === 140);
  const pick = G.gsOneKeyPick([{ uuid: 'a', tempId: 'E01020001' }, { uuid: 'b', tempId: 'ET01070020' }, { uuid: 'c', tempId: 'I0030097' }], 20);
  ck('一键取回只挑 itemLv<=阈值，非装备保留', pick.pick.length === 1 && pick.pick[0].uuid === 'a' && pick.keep.length === 2);
  const pickAll = G.gsOneKeyPick([{ uuid: 'a', tempId: 'E01020001' }, { uuid: 'b', tempId: 'ET01070020' }], 0);
  ck('阈值 0 表示不限、全取', pickAll.pick.length === 2 && pickAll.keep.length === 0);
  ck('cost 串解析（分号 + 逗号）', (() => { const r = G.gsParseCost('I0030097,100;10002,1000'); return r.length === 2 && r[1].count === 1000; })());
  ck('贡献属性帧 key=20001', (() => { const r = G.gsContributionAttr('p1', 4700); return r.id === 'p1' && r.attrs[0].key === 20001 && r.attrs[0].value === '4700'; })());
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildskill-unit' : 'FAIL guildskill-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const w0 = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = w0.players.find((p) => p.accountId === 'test1');
const p2 = w0.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL guildskill (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
const WATCH = new Set([1, 3, 4, 10, 11, 15, 20, 231, 233, 240, 254, 262, 266, 270, 282, 283]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; } };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 740; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(48); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const clear = () => { got.length = 0; };
  const close = () => { try { ws.close(); } catch {} };
  return { ws, send, clear, got, opened, netError: () => netError, waitLast, close };
}

const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL guildskill (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const b = client();
await b.opened;
await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await sleep(700);
await b.send(1, { accId: 'test2' });
await b.send(3, { str: p2.id });
await sleep(700);

// 第 189 轮 Batch-B5：服务端把 world 常驻内存，探针跑一次就会改状态（贡献、技能等级、品阶、仓库）。
// 因此 e2e 一律「先读 live 状态 → 按表算期望 → 再断言」，重复跑仍然有意义。
const G = await import('../server/src/modules/guild/guildskill.ts');
const attrsOfFrame = (c, sid) => c.got.filter((x) => x.id === sid).flatMap((x) => x.d?.attrs ?? []);
const findAttr = (c, key, sid = 11) => attrsOfFrame(c, sid).find((x) => Number(x.key) === key);
// 登录时 20001 随 S2C_3 的 attrs 下发（不是 S2C_11），之后变化才走 pushAttrs。
const findAttrAny = (c, key) => findAttr(c, key, 3) ?? findAttr(c, key, 11);
// 10001/10002/10003/10004/10023 是 CURRENCY_KEYS，pushAttrs 把它们分流到 S2C_15（不是 11）。
const attrPollGold = async (c, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = findAttr(c, 10003, 15);
    if (hit) return String(hit.value);
    await sleep(40);
  }
  return null;
};
const attrPoll = async (c, key, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = findAttr(c, key);
    if (hit) return hit;
    await sleep(40);
  }
  return null;
};
const frames = (c, id) => c.got.filter((x) => x.id === id);
const lastOf = (c, id) => { const f = frames(c, id); return f.length ? f[f.length - 1] : null; };

// 两个分支都要先拿到 233（帮派信息）与 266（技能面板）做 live 快照。
const snap = async (c) => {
  c.clear();
  await c.send(233, {});
  await c.send(266, {});
  const info = await c.waitLast(233);
  const sk = await c.waitLast(266);
  const rows = sk?.d?.partnerIds ?? sk?.d?.list ?? [];
  const r10000 = rows.find((r) => String(r.strValue) === '10000');
  return {
    inGuild: String(info?.d?.bangpaiName ?? '') !== '',
    guildLv: Number(info?.d?.lv ?? 0),
    lv: Number(r10000?.intValue ?? 0),
    grade: Number(r10000?.intValue2 ?? 0),
  };
};

if (TABLE === 'hot') {
  // 贡献必须在 snap() 之前取：snap 会 clear() 掉登录时推的 11 号属性帧。
  const contrib0 = Number(String(findAttrAny(a, 20001)?.value ?? '0'));
  const s0 = await snap(a);
  ck('HOT 预置：test1 在 B5预置团 里', s0.inGuild === true);
  ck('HOT 预置：技能 10000 等级 >= 10', s0.lv >= 10);

  // ---- 266：10000 行必须存在，且等级与 live 快照一致 ----
  ck('266 带 10000 技能行', s0.lv > 0);

  // ---- 262 升级技能 10000：按 live 等级算期望分支 ----
  const plan262 = G.gsSkillUpgradePlan('10000', s0.lv, s0.guildLv);
  a.clear();
  await a.send(262, { str: '10000' });
  const up1 = await a.waitLast(262);
  if (plan262.ok && contrib0 >= plan262.contribute) {
    ck('262 code=0 且 intValue=live+1', up1?.code === 0 && Number(up1?.d?.intValue ?? -1) === plan262.nextLv);
    ck('262 回包 strValue 是技能 id', String(up1?.d?.strValue ?? '') === '10000');
    const c1 = await attrPoll(a, 20001);
    ck('262 后推 20001 = 旧贡献-花费', String(c1?.value ?? '') === String(contrib0 - plan262.contribute));
    const s1 = await snap(a);
    ck('262 后重拉 266 等级 +1', s1.lv === plan262.nextLv);
  } else {
    // 已满级或贡献不足：如实拒绝，且不改账本
    ck('262 已满级/贡献不足时被拒 -1', up1?.code === -1);
    const s1 = await snap(a);
    ck('262 拒绝后等级不变', s1.lv === s0.lv);
  }
  a.clear();
  await a.send(262, { str: '99999' });
  const upBad = await a.waitLast(262);
  ck('262 未知技能 id 被拒 -1', upBad?.code === -1);

  // ---- 283 升阶：按 live 品阶 + 技能等级算期望分支 ----
  const s2 = await snap(a);
  const plan283 = G.gsGradePlan(s2.grade, s2.lv);
  a.clear();
  await a.send(283, { str: '10000' });
  const gr1 = await a.waitLast(283);
  const gradeOk = gr1?.code === 0;
  if (gradeOk) {
    ck('283 code=0 且 intValue=下一品阶', Number(gr1?.d?.intValue ?? -1) === plan283.nextGrade);
    ck('283 回包 strValue 是技能 id', String(gr1?.d?.strValue ?? '') === '10000');
  } else {
    ck('283 拒绝时给出 -1', gr1?.code === -1);
  }
  const s3 = await snap(a);
  ck('283 后重拉 266 品阶与结果一致', s3.grade === (gradeOk ? plan283.nextGrade : s2.grade));
  a.clear();
  await a.send(283, { str: '10000' });
  const gr2 = await a.waitLast(283);
  ck('283 重复升阶：要么再上一阶、要么被拒（不跳阶）', (gr2?.code === 0 && Number(gr2?.d?.intValue ?? -1) === s3.grade + 1) || gr2?.code === -1);

  // ---- 282 仓库一键取回：按 live 仓库内容算期望 ----
  a.clear();
  await a.send(270, {});
  const st0 = await a.waitLast(270);
  const before = (st0?.d?.items ?? []).map((x) => ({ uuid: String(x.uuid), tempId: String(x.tempId) }));
  const thr = G.gsOneKeyThresholdOf(0);
  const expectPick = G.gsOneKeyPick(before, thr);
  a.clear();
  await a.send(282, { it: 0 });
  const take = await a.waitLast(282);
  ck('282 code=0', take?.code === 0);
  if (!expectPick.pick.length) {
    // 服务端无可取回项时提前 return，既不发 10 也不发 270（server/src/index.ts:1870）——仓库必须保持原样。
    const st1 = await a.waitLast(270, 600);
    ck('282 无可取回时仓库不变', !st1 && before.every((x) => x.uuid));
  } else {
    const st1 = await a.waitLast(270);
    const after = (st1?.d?.items ?? []).map((x) => String(x.uuid));
    ck('282 后 270 仓库 = 原仓库 - 可取回项', JSON.stringify(after.slice().sort()) === JSON.stringify(expectPick.keep.map((x) => String(x.uuid)).sort()));
    const addIds = frames(a, 10).flatMap((x) => x.d?.addList ?? []).map((x) => String(x.uuid));
    ck('282 后 10 addList 含全部可取回项', expectPick.pick.every((x) => addIds.includes(String(x.uuid))));
  }
  a.clear();
  await a.send(282, { it: 0 });
  const take2 = await a.waitLast(282);
  ck('282 无可取回时仍 code=0', take2?.code === 0);

  // ---- 254 接受邀请：test2 未入会才接受，已入会必须拒绝 ----
  const sB = await snap(b);
  b.clear();
  await b.send(254, { intValue: 1, strValue: 'gB5fixture' });
  const acc = await b.waitLast(254);
  if (!sB.inGuild) {
    ck('254 接受邀请 code=0', acc?.code === 0);
    const info = await b.waitLast(233);
    ck('254 后 test2 收到 233 帮派信息', String(info?.d?.bangpaiName ?? '') === 'B5预置团');
    const mem = await b.waitLast(240);
    ck('254 后 test2 收到 240 成员列表 >=2 行', (mem?.d?.list ?? []).length >= 2);
    const gattr = await attrPoll(b, 20002);
    ck('254 后 test2 收到 20002=帮派 id', String(gattr?.value ?? '') === 'gB5fixture');
  } else {
    ck('254 已入会时重复接受被拒 -1', acc?.code === -1);
  }
  b.clear();
  await b.send(254, { intValue: 1, strValue: 'gB5fixture' });
  const acc2 = await b.waitLast(254);
  ck('254 无邀请时重复接受被拒 -1', acc2?.code === -1);

  // ---- 231：test1 已在帮派里 → 必须拒绝 ----
  a.clear();
  await a.send(231, { str: 'B5第二团' });
  const cr = await a.waitLast(231);
  ck('231 已在帮派时被拒 -1', cr?.code === -1);
} else {
  // ---- OLD：fixture 两边都无帮派（首次跑）；重复跑时 test1 已建会，按 live 分支 ----
  a.clear();
  await a.send(262, { str: '10000' });
  const n1 = await a.waitLast(262);
  ck('OLD 262 未入会/贡献 0 时 -1', n1?.code === -1);
  a.clear();
  await a.send(282, { it: 0 });
  const n2 = await a.waitLast(282);
  ck('OLD 282 只空 ack code=0', n2?.code === 0);
  a.clear();
  await a.send(283, { str: '10000' });
  const n3 = await a.waitLast(283);
  ck('OLD 283 只空 ack code=0', n3?.code === 0);

  const sOld = await snap(a);
  const goldBefore = Number(p1.gold ?? 0);
  if (!sOld.inGuild) {
    // ---- 231 建会 ----
    a.clear();
    await a.send(231, { str: '' });
    const bad = await a.waitLast(231);
    ck('OLD 231 空名字被拒 -1', bad?.code === -1);
    a.clear();
    await a.send(231, { str: 'OLD新建团' });
    const ok = await a.waitLast(231);
    ck('OLD 231 建会 code=0', ok?.code === 0);
    const gid = await attrPoll(a, 20002);
    ck('OLD 231 后推 20002=新帮派 id', String(gid?.value ?? '').length > 0);
    const goldAfter = Number(String((await attrPollGold(a)) ?? 'NaN'));
    ck('OLD 231 扣 200 非绑钻石', goldBefore - goldAfter === 200);
  } else {
    ck('OLD 231 已有帮派时被拒 -1', (await (async () => { a.clear(); await a.send(231, { str: 'OLD第二团' }); return a.waitLast(231); })())?.code === -1);
  }
  a.clear();
  await a.send(231, { str: 'OLD第二团' });
  const dup = await a.waitLast(231);
  ck('OLD 231 重复建会被拒 -1', dup?.code === -1);
  a.clear();
  await a.send(266, {});
  const ls = await a.waitLast(266);
  ck('OLD 266 有列表（至少 1 行）', (ls?.d?.list ?? []).length >= 1);
  a.clear();
  await a.send(262, { str: '10000' });
  const n4 = await a.waitLast(262);
  ck('OLD 262 贡献为 0 时升技能被拒 -1', n4?.code === -1);
}

a.close(); b.close();

await sleep(160);
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length + ' [' + TABLE + ']');
console.log(pass === checks.length ? 'PASS guildskill' : 'FAIL guildskill');
process.exit(pass === checks.length ? 0 : 1);
