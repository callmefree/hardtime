// 第 167 轮探针：托管加时间 TuoGuan 410 / 411 / 412 + 一键助手 yiJianZhuShou 1771 / 1772 / 413。
// unit: node --experimental-strip-types tools/check-tuoguanzhushou.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-tuoguanzhushou.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const tg = await import('../server/src/modules/tuoguan/tuoguan.ts');
  const zs = await import('../server/src/modules/social/zhushou.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = (o) => ({ id: 'p1', accountId: 'test1', lv: 51, name: 'n', vocation: 1, items: [], skills: [], cards: {}, mounts: [], ...o });

  const rows = tg.tgRows();
  ck('托管配置 6 行', rows.length === 6);
  ck('托管 id 是 1..6', rows.every((r, i) => r.id === String(i + 1)));
  ck('托管每行有 desc', rows.every((r) => !!r.desc));
  ck('托管 addTimeLimit 小时解析', rows[0].hours === 0.5 && rows[2].hours === 1);
  ck('托管条件覆盖 5 类', new Set(rows.map((r) => r.cond)).size === 5);
  ck('未知 id 不命中', tg.tgRowOf('99') === null && tg.tgRowOf('') === null);

  const pA = fake({ lv: 51, items: [{ tempId: 'E02010001', bag: 2 }, { tempId: 'E02010002', bag: 3 }] });
  ck('装等按已穿装备取均值', tg.tgEquipLv(pA) >= 1);
  ck('无装备装等 0', tg.tgEquipLv(fake({})) === 0);
  ck('F_AccPlayerLevel 进度=角色等级', tg.tgProgress(pA, rows[0]).cur === 51 && tg.tgProgress(pA, rows[0]).max === 20);
  ck('F_JoinGuild 无公会 0/1', tg.tgProgress(pA, rows[1]).cur === 0 && tg.tgProgress(pA, rows[1]).max === 1);
  ck('F_JoinGuild 有公会 1/1', tg.tgProgress(fake({ guild: { id: 'g1' } }), rows[1]).cur === 1);
  ck('F_KillMonsterByTid 初始 0', tg.tgProgress(pA, rows[2]).cur === 0 && tg.tgProgress(pA, rows[2]).max === 1);
  tg.tgKillNote(pA, 'Bs2001004');
  ck('杀怪台账 +1（剥 S_ 前缀可命中）', tg.tgProgress(pA, rows[2]).cur === 1);
  ck('杀怪台账按 tid 区分', tg.tgProgress(pA, rows[3]).cur === 0);
  ck('F_EquipLevels 进度=装等', tg.tgProgress(pA, rows[4]).cur === tg.tgEquipLv(pA) && tg.tgProgress(pA, rows[4]).max === 40);
  ck('F_GetEquip 进度=装备件数', tg.tgProgress(pA, rows[5]).cur === 2 && tg.tgProgress(pA, rows[5]).max === 1);

  const pB = fake({ lv: 51 });
  const pay0 = tg.tgPayload(pB);
  ck('410 载荷 6 条 robotTask', pay0.robotTask.length === 6);
  ck('410 每条 list>=1 行', pay0.robotTask.every((t) => Array.isArray(t.list) && t.list.length >= 1));
  ck('410 list[0].it2 是数字', pay0.robotTask.every((t) => Number.isInteger(t.list[0].it2)));
  ck('410 状态只有 1/2/3', pay0.robotTask.every((t) => [1, 2, 3].includes(t.status)));
  ck('410 id 是字符串 1..6', pay0.robotTask.every((t) => /^[1-6]$/.test(String(t.id))));
  const t1 = pay0.robotTask[0];
  ck('等级条件已满 → status 2', t1.status === 2);
  ck('未达成条件 → status 1', pay0.robotTask[4].status === 1 && pay0.robotTask[5].status === 1);
  const cl = tg.tgClaim(pB, '1');
  ck('412 领取成功', cl.ok && cl.reason === 'ok' && cl.addMs === 1800000);
  ck('412 领取落档 claimed=3', pB.tuoguan.claimed['1'] === 3 && pB.tuoguan.addMs === 1800000);
  ck('412 重复领取被拒', tg.tgClaim(pB, '1').reason === 'claimed');
  ck('412 条件未满被拒', tg.tgClaim(pB, '6').ok === false);
  ck('412 未知 id 被拒', tg.tgClaim(pB, '99').reason === 'unknown-id');
  ck('412 领取后 status=3', tg.tgPayload(pB).robotTask[0].status === 3);
  ck('412 单条推送体与列表一致', tg.tgTaskBody(pB, rows[0]).status === 3);

  const zRows = zs.zsRows();
  ck('助手配置 8 行', zRows.length === 8);
  ck('助手 id 1/3/4/5/6/7/8/9', zRows.map((r) => r.id).join(',') === '1,3,4,5,6,7,8,9');
  ck('助手 icon/limitTxt 非空', zRows.every((r) => !!r.icon && !!r.limitTxt));
  ck('助手每行 >=2 个已配置状态', zRows.every((r) => zs.zsCodes(r).length >= 2));
  ck('id1 有 6 号购买特权文案', zRows[0].status[5] === '购买特权');
  ck('id5 有 5 号加入公会文案', zRows.find((r) => r.id === '5').status[4] === '加入公会');
  ck('id3 只有 1/2 两个状态', zs.zsCodes(zRows.find((r) => r.id === '3')).join(',') === '1,2');

  const pC = fake({});
  const zs0 = zs.zsPayload(pC);
  ck('1771 载荷 8 条', zs0.list.length === 8);
  ck('1771 intValue 落在该行已配置状态里', zs0.list.every((x) => { const r = zRows.find((y) => y.id === x.strValue); return !!r && zs.zsCodes(r).includes(x.intValue); }));
  ck('1771 无公会时 id5 = 5', zs0.list.find((x) => x.strValue === '5').intValue === 5);
  ck('1771 无尊享时 id6 = 6', zs0.list.find((x) => x.strValue === '6').intValue === 6);
  const pD = fake({ guild: { id: 'g1' }, wyhd: { zunId: 'z1' } });
  const zs1 = zs.zsPayload(pD);
  ck('1771 有公会/尊享时 id5/id6 = 1', zs1.list.find((x) => x.strValue === '5').intValue === 1 && zs1.list.find((x) => x.strValue === '6').intValue === 1);
  const rd = zs.zsClaim(pD, '7');
  ck('1772 领取成功 it=0', rd.ok && rd.it === 0 && rd.reason === 'ok');
  ck('1772 领取落档 claimed=2', pD.zhushou.claimed['7'] === 2);
  ck('1772 领完状态变 2', zs.zsPayload(pD).list.find((x) => x.strValue === '7').intValue === 2);
  ck('1772 重复领取 it=1', zs.zsClaim(pD, '7').it === 1);
  ck('1772 未开启项 it=1', zs.zsClaim(fake({}), '5').it === 1);
  ck('1772 未知 id it=1', zs.zsClaim(pD, '99').it === 1);
  const sw = zs.zsSweepItems(false);
  ck('清剿预览非空', sw.length >= 3);
  ck('清剿预览 count>=1', sw.every((x) => x.count >= 1 && !!x.tempId));
  const swEq = zs.zsSweepItems(true);
  ck('清剿预览可分解过滤只留装备', swEq.length >= 1 && swEq.every((x) => /^[EF]/.test(x.tempId)) && swEq.length <= sw.length);
  const pv = zs.zsPreviewPayload(0);
  ck('413 weidu=1 且 items>=1', pv.weidu === 1 && pv.items.length >= 1);
  ck('413 items 带 count/tempId', pv.items.every((x) => !!x.tempId && Number(x.count) >= 1));
  ck('413 it=1 只回装备', zs.zsPreviewPayload(1).items.every((x) => /^[EF]/.test(x.tempId)));
  const pE = fake({});
  const rc = zs.zsClaim(pE, '1');
  ck('1772 清剿领取带收益预览', rc.ok && rc.items.length >= 3);
  ck('1772 非清剿领取不带收益', zs.zsClaim(pE, '8').items.length === 0);
  ck('跨日重置 claimed', (() => { const t = zs.zsDay(Date.now() + 86400000); pE.zhushou.day = '2000-01-01'; zs.zsPayload(pE); return pE.zhushou.day === zs.zsDay(Date.now()); })());

  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS tuoguanzhushou-unit' : 'FAIL tuoguanzhushou-unit');
  process.exit(n === checks.length ? 0 : 1);
}
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const nm = msgmap.req[String(id)]; if (!nm || o === null) return Buffer.alloc(0); const t = root.lookupType(nm); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const nm = msgmap.resp[String(id)]; if (!nm) return null; const t = root.lookupType(nm); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 410, 411, 412, 413, 1771, 1772]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16700, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL tuoguanzhushou (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;
if (TABLE === 'hot') {
  const u10 = await send(410, null);
  const r10 = await waitF(() => resp(410, u10));
  ck('410 回帧 code=0', !!r10 && r10.code === 0);
  const tasks = (r10 && r10.d && r10.d.robotTask) || [];
  ck('410 robotTask 6 条', tasks.length === 6);
  ck('410 id 是 1..6 字符串', tasks.length === 6 && tasks.every((t) => /^[1-6]$/.test(String(t.id))));
  ck('410 每条 list>=1', tasks.length === 6 && tasks.every((t) => Array.isArray(t.list) && t.list.length >= 1));
  ck('410 进度 it2 是数字', tasks.length === 6 && tasks.every((t) => Number.isInteger(Number(t.list[0].it2))));
  ck('410 状态只有 1/2/3', tasks.length === 6 && tasks.every((t) => [1, 2, 3].includes(Number(t.status))));
  const claimable = tasks.find((t) => Number(t.status) === 2);
  if (claimable) {
    const u12 = await send(412, { str: String(claimable.id) });
    const r12 = await waitF(() => resp(412, u12));
    ck('412 领取 code=0', !!r12 && r12.code === 0);
    ck('412 回显任务 id', !!r12 && String(r12.d?.str ?? '') === String(claimable.id));
    const push11 = await waitF(() => c.got.find((f) => f.id === 411 && String(f.d?.id ?? '') === String(claimable.id)));
    ck('411 推送该条 status=3', !!push11 && push11.code === 0 && Number(push11.d?.status) === 3);
    const u12b = await send(412, { str: String(claimable.id) });
    const r12b = await waitF(() => resp(412, u12b));
    ck('412 重复领取 code=-1', !!r12b && r12b.code === -1);
  } else {
    console.log('  .. 无可领托管档（当日已领完），跳过 412 成功分支');
  }
  const unclaimedTask = tasks.find((t) => Number(t.status) === 1);
  if (unclaimedTask) {
    const u12c = await send(412, { str: String(unclaimedTask.id) });
    const r12c = await waitF(() => resp(412, u12c));
    ck('412 条件未满 code=-1', !!r12c && r12c.code === -1);
  }
  const u12d = await send(412, { str: '99' });
  const r12d = await waitF(() => resp(412, u12d));
  ck('412 未知 id code=-1', !!r12d && r12d.code === -1);

  const u71 = await send(1771, null);
  const r71 = await waitF(() => resp(1771, u71));
  ck('1771 回帧 code=0', !!r71 && r71.code === 0);
  const zlist = (r71 && r71.d && r71.d.list) || [];
  ck('1771 8 条', zlist.length === 8);
  ck('1771 strValue 是行 id', zlist.length === 8 && zlist.every((x) => /^[1-9]$/.test(String(x.strValue))));
  ck('1771 intValue 是状态码 1..6', zlist.length === 8 && zlist.every((x) => Number(x.intValue) >= 1 && Number(x.intValue) <= 6));
  const ready = zlist.find((x) => Number(x.intValue) === 1);
  if (ready) {
    const u72 = await send(1772, { strValue: String(ready.strValue), intValue: 0 });
    const r72 = await waitF(() => resp(1772, u72));
    ck('1772 领取 it=0', !!r72 && r72.code === 0 && Number(r72.d?.it) === 0);
    const push71 = await waitF(() => c.got.find((f) => f.id === 1771 && f.uuid === 0 && (f.d?.list || []).some((x) => String(x.strValue) === String(ready.strValue) && Number(x.intValue) === 2)));
    ck('1772 后推 1771 且该行变 2', !!push71);
    if (String(ready.strValue) === '1') {
      const push13 = await waitF(() => c.got.find((f) => f.id === 413 && f.uuid === 0));
      ck('1772 清剿后推 413 收益', !!push13 && ((push13.d?.items) || []).length >= 1);
    }
    const u72b = await send(1772, { strValue: String(ready.strValue), intValue: 0 });
    const r72b = await waitF(() => resp(1772, u72b));
    ck('1772 重复领取 it!=0', !!r72b && Number(r72b.d?.it) !== 0);
  } else {
    console.log('  .. 1771 无可领项（当日已领完），跳过 1772 成功分支');
    const done = zlist[0];
    const u72c = await send(1772, { strValue: String(done.strValue), intValue: 0 });
    const r72c = await waitF(() => resp(1772, u72c));
    ck('1772 已领项 it!=0', !!r72c && Number(r72c.d?.it) !== 0);
  }
  const gated = zlist.find((x) => Number(x.intValue) === 5 || Number(x.intValue) === 6);
  if (gated) {
    const u72d = await send(1772, { strValue: String(gated.strValue), intValue: 0 });
    const r72d = await waitF(() => resp(1772, u72d));
    ck('1772 未开启项 it!=0', !!r72d && Number(r72d.d?.it) !== 0);
  }
  const u13 = await send(413, { it: 0 });
  const r13 = await waitF(() => resp(413, u13));
  ck('413 预览 code=0', !!r13 && r13.code === 0);
  const items = (r13 && r13.d && r13.d.items) || [];
  ck('413 items>=1', items.length >= 1);
  ck('413 items 带 tempId/count', items.length >= 1 && items.every((x) => String(x.tempId || '').length > 0 && Number(x.count) >= 1));
  const u13b = await send(413, { it: 1 });
  const r13b = await waitF(() => resp(413, u13b));
  const itemsB = (r13b && r13b.d && r13b.d.items) || [];
  ck('413 it=1 只回装备', !!r13b && r13b.code === 0 && itemsB.length >= 1 && itemsB.every((x) => /^[EF]/.test(String(x.tempId))));
  ck('413 it=1 是 it=0 的子集', itemsB.every((x) => items.some((y) => String(y.tempId) === String(x.tempId))));
} else {
  for (const id of [410, 412, 413, 1771, 1772]) {
    const u = await send(id, id === 412 ? { str: '1' } : id === 413 ? { it: 0 } : id === 1772 ? { strValue: '7', intValue: 0 } : null);
    const r = await waitF(() => resp(id, u));
    ck('旧表 ' + id + ' 空 ack code=0', !!r && r.code === 0);
    ck('旧表 ' + id + ' 无 20 错误帧', !c.got.some((f) => f.id === 20 && f.code !== 0 && f.uuid === u));
  }
}
let ok = 0;
for (const [k, v] of checks) { ok += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + ok + '/' + checks.length + ' (' + TABLE + ')');
console.log(ok === checks.length ? 'PASS tuoguanzhushou ' + TABLE : 'FAIL tuoguanzhushou ' + TABLE);
process.exit(ok === checks.length ? 0 : 1);
