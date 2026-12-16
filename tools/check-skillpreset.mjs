// tools/check-skillpreset.mjs - 第 182 轮：技能方案 196 切换 / 198 改名 + 登录 skillTalentSet
// 用法：
//   node tools/check-skillpreset.mjs --unit
//   PROTO_DIR=hot PORT=9100 node tools/check-skillpreset.mjs
// 断言依据（client-hot）：
//   SkillPresetView.onItemClick → C2S_196{it1:1,it2:页签序号}；SkillPreSetItem.onBtnUseClick → C2S_196{it1:0,it2:data.id}
//   SkillPreSetItem.onEditEndCb → sendMsgCallBack(C2S_198{intValue:idx,strValue:名称})，只取回包 strValue
//   SkillManager.skillOrderUseResp → e.talentList.length / e.skillQuick / e.currSkillIndex / e.indexName / e.equipUse
//   SkillManager.updateSkillPreset → 登录载荷 skillTalentSet[0].index + skillTalent[i]
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

if (UNIT) {
  const M = await import('../server/src/modules/skill_talent/skillpreset.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = M.spRows();
  ck('Custom 方案 6 行', rows.length === 6);
  const ids = rows.map((r) => r.id).join(',');
  ck('方案 id 依次 25/26/27/28/29/30', ids === '25,26,27,28,29,30');
  ck('方案名 方案一..方案六', rows.map((r) => r.txt).join(',') === '方案一,方案二,方案三,方案四,方案五,方案六');
  ck('unclock 递增 0/10/20/30/40/50', rows.map((r) => r.unclock).join(',') === '0,10,20,30,40,50');
  ck('全部 typeValue=2（Custom）', rows.every((r) => r.typeValue === 2));
  ck('配置里 Custom 行的 skillIds 为空（快捷栏由玩家排）', rows.every((r) => r.skillIds.length === 0));
  ck('spRowByIndex(0).id=25', M.spRowByIndex(0)?.id === '25');
  ck('spRowByIndex 越界为 null', M.spRowByIndex(6) === null && M.spRowByIndex(-1) === null);
  ck('spIndexByOrderId(28)=3', M.spIndexByOrderId('28') === 3);
  ck('spIndexByOrderId 未知 id 为 -1', M.spIndexByOrderId('999') === -1 && M.spIndexByOrderId('') === -1);
  const st = { idx: 0, names: {} };
  ck('默认名取配置 txt', M.spNameOf(st, 2) === '方案三');
  ck('改名后 spNameOf 用台账', (() => { st.names['2'] = '输出方案'; return M.spNameOf(st, 2) === '输出方案'; })());
  ck('spSanitizeName 去控制字符', M.spSanitizeName('输\u0007出') === '输出');
  ck('spSanitizeName 截断到 12 字', M.spSanitizeName('一二三四五六七八九十十一十二十三') === '一二三四五六七八九十十一');
  ck('spSanitizeName 空串为空', M.spSanitizeName('   ') === '');
  const q0 = M.spSkillQuick(M.spRowByIndex(0), []);
  ck('无兜底时 skillQuick 至少 1 行（空 repeated 会 undefined）', q0.length >= 1);
  const q1 = M.spSkillQuick(M.spRowByIndex(0), ['10004', '10005', '10006']);
  ck('有已学技能时兜底成 3 行且 auto=0', q1.length === 3 && q1.every((q) => q.auto === 0) && q1[0].skillId === '10004');
  const use = M.spUseRow({ idx: 0, names: {} }, 1, ['10004']);
  ck('spUseRow talentList 1 行且 currIndex=-1', use.talentList.length === 1 && use.talentList[0].currIndex === -1);
  ck('spUseRow index/indexName/currSkillIndex/equipUse', use.index === 1 && use.indexName === '方案二' && use.currSkillIndex === 0 && use.equipUse === 0);
  const p = { skills: [{ id: '10004' }], skillPreset: { idx: 0, names: {} } };
  const s1 = M.spSelect(p, 1, 2);
  ck('196 it1=1 按页签序号选中', s1.ok && s1.body.index === 2 && p.skillPreset.idx === 2);
  ck('196 it1=1 回包 skillQuick 用已学技能兜底', s1.body.skillQuick.length === 1 && s1.body.skillQuick[0].skillId === '10004');
  const rp = { vocation: 6, lv: 12, skills: [{ id: '60002' }, { id: '60003' }], skillPreset: { idx: 0, names: {} } };
  const sr = M.spSelect(rp, 0, '15');
  ck('196 推荐方案 15 应用成功', sr.ok && sr.body.indexName === '防护骑士对单体' && sr.body.skillQuick[0].skillId === '60002');
  ck('196 推荐方案写入 skillQuick（10 格）', rp.skillQuick?.length === 10 && rp.skillQuick[1].skillId === '60003');
  ck('196 推荐方案写天赋与 currSkillIndex', rp.talentIndex === 1 && rp.talents?.['16000'] === 3 && sr.body.currSkillIndex === 1);
  ck('196 推荐方案跨职业拒绝', M.spSelect(rp, 0, '1').reason === 'vocation-mismatch');
  // batch56：推荐方案按可用总点数（等级×1）裁剪，不得出现负余量
  const sumTal = (o) => Object.values(o ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const rpLow = { vocation: 6, lv: 24, skills: [], skillPreset: { idx: 0, names: {} } };
  const srLow = M.spSelect(rpLow, 0, '16');
  ck('batch56 推荐方案 lv24 投入不超过总点数 24', srLow.ok && sumTal(rpLow.talents) <= 24);
  ck('batch56 推荐方案 lv24 未使用非负', 24 - sumTal(rpLow.talents) >= 0);
  const rpLow2 = { vocation: 6, lv: 24, skills: [], skillPreset: { idx: 0, names: {} } };
  M.spSelect(rpLow2, 0, '15');
  ck('batch56 推荐方案单体 15 同口径裁剪', sumTal(rpLow2.talents) <= 24);
  const s0 = M.spSelect(p, 0, '28');
  ck('196 it1=0 按 SkillOrderData.id 选中（28 → 序号 3）', s0.ok && s0.body.index === 3 && p.skillPreset.idx === 3);
  ck('196 非法模式 reason=bad-mode', M.spSelect(p, 5, 1).reason === 'bad-mode');
  ck('196 越界 reason=no-preset', M.spSelect(p, 1, 99).reason === 'no-preset' && M.spSelect(p, 0, '999').reason === 'no-preset');
  ck('196 无 player reason=no-player', M.spSelect(null, 1, 0).reason === 'no-player');
  const r1 = M.spRename(p, 1, '  输出  ');
  ck('198 改名成功并去空白', r1.ok && r1.name === '输出' && p.skillPreset.names['1'] === '输出');
  ck('198 空名 reason=empty-name', M.spRename(p, 1, '   ').reason === 'empty-name');
  ck('198 越界 reason=no-preset', M.spRename(p, 99, 'x').reason === 'no-preset');
  ck('198 无 player reason=no-player', M.spRename(null, 1, 'x').reason === 'no-player');
  const ts = M.spTalentSet(p);
  ck('登录 skillTalentSet 单元素且 index 跟当前方案', ts.length === 1 && ts[0].index === p.skillPreset.idx);
  ck('登录 skillTalent 与 6 个方案同长', ts[0].skillTalent.length === 6);
  ck('登录 skillTalent 每项 indexName 非空', ts[0].skillTalent.every((x) => String(x.indexName ?? '').length > 0));
  ck('登录 skillTalent 每项 skillQuick 至少 1 行', ts[0].skillTalent.every((x) => (x.skillQuick ?? []).length >= 1));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS skillpreset-unit' : 'FAIL skillpreset-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const HOT = (process.env.TABLE ?? 'hot') !== 'old';
const DIR = HOT ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL skillpreset (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};

const checks = []; const ck = (n, c) => checks.push([n, !!c]);

// pushExtend 有 ctx.extPushed 每连接只发一次的守卫，所以「重新登录」必须开新连接
const connect = async () => {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const s = { ws, got: [], seq: 700, netError: false };
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { s.netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (b.length >= 14 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch (err) { d = null; } }
    s.got.push({ id, uuid, code, d });
  });
  await opened;
  if (s.netError) { console.log('FAIL skillpreset (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
  // 注意：196 会被 pushSkills 的 S2C_196 广播（uuid=0 稀疏帧）干扰，断言必须按请求 uuid 配对
  s.send = async (id, o) => { const u = s.seq++; s.ws.send(frame(id, u, enc(id, o))); await sleep(320); return u; };
  // 同一 uuid 可能被重复登录复用，取最后一条
  s.byUuid = (mid, u) => {
    for (let i = s.got.length - 1; i >= 0; i--) if (s.got[i].id === mid && s.got[i].uuid === u) return s.got[i];
    return null;
  };
  s.waitFor = async (mid, u, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const r = s.byUuid(mid, u); if (r) return r; await sleep(40); }
    return null;
  };
  s.login = async () => {
    const ua = await s.send(1, { accId: 'test1' });
    await s.waitFor(1, ua);
    const ue = await s.send(3, { str: p1.id });
    await s.waitFor(3, ue);
    await sleep(600);
    return s.byUuid(4, 0) ?? (await s.waitFor(4, 0, 2000));
  };
  return s;
};

const S = await connect();
const send = S.send;
const waitFor = S.waitFor;

// 登录扩展包 S2C_4 是 uuid=0 的推送，且只在 C2S_3 之后才到
const login = await S.login();
const ts = login?.d?.skillTalentSet?.[0];
ck('登录 S2C_4 带 skillTalentSet[0]', !!ts);
ck('登录 index 是 0..5 的整数', Number.isInteger(Number(ts?.index)) && Number(ts?.index) >= 0 && Number(ts?.index) <= 5);
ck('登录 skillTalent 6 项（= Custom 方案数）', (ts?.skillTalent ?? []).length === 6);
ck('登录每项 indexName 非空', (ts?.skillTalent ?? []).every((x) => String(x.indexName ?? '').length > 0));
ck('登录每项 skillQuick>=1（空 repeated 会 undefined）', (ts?.skillTalent ?? []).every((x) => (x.skillQuick ?? []).length >= 1));
ck('登录每项 talentList 至少 1 行', (ts?.skillTalent ?? []).every((x) => (x.talentList ?? []).length >= 1));

// 1) 196 按页签序号切换
const u196a = await send(196, { it1: 1, it2: 2 });
let r = await waitFor(196, u196a);
ck('196{it1:1,it2:2} code=0', Number(r?.code ?? -1) === 0);
ck('196 回包 index=2', Number(r?.d?.index ?? -1) === 2);
ck('196 回包 indexName 非空', String(r?.d?.indexName ?? '').length > 0);
ck('196 回包 skillQuick>=1', (r?.d?.skillQuick ?? []).length >= 1);
ck('196 回包 currSkillIndex / talentList 存在', Number.isInteger(Number(r?.d?.currSkillIndex)) && (r?.d?.talentList ?? []).length >= 1);
if (HOT) ck('HOT：196 回包带 equipUse=0', Number(r?.d?.equipUse ?? -1) === 0);
else ck('OLD：SkillUseRes 无 equipUse 字段（coerce 丢键）', r?.d?.equipUse === undefined);

// 2) 198 改名（幂等：每次都改同一个名字）
const u198 = await send(198, { intValue: 2, strValue: '输出方案' });
r = await waitFor(198, u198);
ck('198{intValue:2,strValue:输出方案} code=0', Number(r?.code ?? -1) === 0);
ck('198 回包 strValue = 输出方案', String(r?.d?.strValue ?? '') === '输出方案');

// 3) 原名可被台账覆盖：切回序号 2 读 indexName
await send(196, { it1: 1, it2: 3 });
const u196b = await send(196, { it1: 1, it2: 2 });
r = await waitFor(196, u196b);
ck('切到序号 3 再切回 2 后 indexName = 输出方案', Number(r?.d?.index ?? -1) === 2 && String(r?.d?.indexName ?? '') === '输出方案');

// 4) 196 按 SkillOrderData.id 选中（10 → 序号 3）
const u196c = await send(196, { it1: 0, it2: '28' });
r = await waitFor(196, u196c);
ck('196{it1:0,it2:10} 选中序号 3', Number(r?.code ?? -1) === 0 && Number(r?.d?.index ?? -1) === 3);

// 5) 非法入参
const u196d = await send(196, { it1: 1, it2: 99 });
r = await waitFor(196, u196d);
ck('196 越界 code=-1', Number(r?.code ?? 0) === -1);
const u196e = await send(196, { it1: 9, it2: 0 });
r = await waitFor(196, u196e);
ck('196 非法模式 code=-1', Number(r?.code ?? 0) === -1);
const u198b = await send(198, { intValue: 99, strValue: 'x' });
r = await waitFor(198, u198b);
ck('198 越界 code=-1', Number(r?.code ?? 0) === -1);

// 6) 改名结果落档：新连接重新登录仍是新名
S.ws.close();
const S2 = await connect();
const login2 = await S2.login();
const ts2 = login2?.d?.skillTalentSet?.[0];
ck('二次登录 skillTalent[2].indexName = 输出方案（落档）', String((ts2?.skillTalent ?? [])[2]?.indexName ?? '') === '输出方案');
ck('二次登录 index = 3（上次选中的方案）', Number(ts2?.index ?? -1) === 3);

S2.ws.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS skillpreset ' + (HOT ? 'hot' : 'old') : 'FAIL skillpreset ' + (HOT ? 'hot' : 'old'));
process.exit(pass === checks.length ? 0 : 1);
