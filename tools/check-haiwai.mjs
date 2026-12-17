// 第 157 轮探针：海外首通/首杀 ShouTongJingZhu 1471/1472/1473。
// unit: node --experimental-strip-types tools/check-haiwai.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-haiwai.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const hw = await import('../server/src/modules/activity/haiwaiactive.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = hw.shoutongRows();
  ck('rows>=25', rows.length >= 25);
  ck('ids 唯一', new Set(rows.map((r) => r.id)).size === rows.length);
  const types = new Set(rows.map((r) => r.type));
  ck('type 2/3', types.has('2') && types.has('3'));
  ck('reward 非空', rows.every((r) => r.benfuReward && r.gerenReward));
  const NOW = 1770000000000;
  const p = { id: 'p1', accountId: 'test1', lv: 51, name: 'n', vocation: 1, race: 1, sex: 1, items: [], skills: [], cards: {}, mounts: [] };
  const st = hw.haiWaiStatusOf(p, NOW);
  ck('1473 strValue 是字符串', typeof st.strValue === 'string');
  ck('1473 strValue2 毫秒正整数', /^\d+$/.test(st.strValue2) && Number(st.strValue2) > 0);
  const pl = hw.shoutongPayload(p);
  ck('1471 list 数组', Array.isArray(pl.list) && pl.list.length >= 25);
  ck('每行 id 字符串', pl.list.every((r) => typeof r.id === 'string' && r.id.length > 0));
  ck('新号未达成：state/playerState 全 1', pl.list.every((r) => r.state === 1 && r.playerState === 1));
  ck('每行 leaderId 字符串', pl.list.every((r) => typeof r.leaderId === 'string'));
  ck('未达成行无队伍占位（playerInfos/xiyouPlayerInfo 为空）', pl.list.every((r) => Array.isArray(r.playerInfos) && r.playerInfos.length === 0 && Array.isArray(r.xiyouPlayerInfo) && r.xiyouPlayerInfo.length === 0));
  const id = rows.find((r) => r.finishCondition === 'F_CopyMapSucc').id;
  const idMap = rows.find((r) => r.id === id).finishConditionPars.split(',')[0].replace(/^S_/, '');
  ck('claim 未达成 id 失败', hw.haiWaiClaim(p, id, NOW) === false);
  ck('claim 未知 id 失败', hw.haiWaiClaim(p, 'NOPE', NOW) === false);
  p.fubenClears = { [idMap]: 1 };
  ck('真实通关后达成', hw.shoutongAchieved(p, hw.shoutongRows().find((r) => r.id === id)) === true);
  const plAch = hw.shoutongPayload(p);
  const rowAch = plAch.list.find((r) => r.id === id);
  ck('达成行 state=2 且带本人队伍', rowAch.state === 2 && rowAch.playerState === 2 && rowAch.playerInfos.length === 1 && rowAch.playerInfos[0].playerMsg.id === p.id);
  ck('未打过的行仍为 1（无假击杀）', plAch.list.filter((r) => r.id !== id).every((r) => r.state === 1 && r.playerState === 1 && r.playerInfos.length === 0));
  ck('claim 已达成 id 成功', hw.haiWaiClaim(p, id, NOW) === true);
  ck('claim 落档', p.haiWaiActive?.claimed?.[id] === 1);
  const pl2 = hw.shoutongPayload(p);
  ck('claim 后 state=3', pl2.list.find((r) => r.id === id)?.state === 3);
  ck('重复 claim 返回 false（handler 回 -1）', hw.haiWaiClaim(p, id, NOW) === false && p.haiWaiActive.claimed[id] === 1);
  const rare = rows.find((r) => r.finishCondition === 'F_KillMonsterMTypeById');
  const rarePars = rare.finishConditionPars.split(',');
  p.zhanQian = { killsAll: { [rarePars[1].replace(/^S_/, '')]: 1 } };
  ck('真实击杀稀有怪后达成', hw.shoutongAchieved(p, rare) === true);
  const st2 = hw.haiWaiStatusOf(p, NOW);
  ck('status 落档稳定', st2.strValue2 === String(p.haiWaiActive.endTime));
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS haiwai-unit' : 'FAIL haiwai-unit');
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
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 1471, 1472, 1473]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 15700, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL haiwai (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;

const u73 = await send(1473, null);
const r73 = await waitF(() => resp(1473, u73));
ck('1473 回帧', !!r73);
if (r73 && TABLE === 'hot') {
  ck('1473 code=0', r73.code === 0);
  ck('1473 view=1', r73.d?.strValue === '1');
  ck('1473 endTime 毫秒', /^\d+$/.test(r73.d?.strValue2 ?? '') && Number(r73.d.strValue2) > Date.now() - 86400000);
  const u71 = await send(1471, null);
  const r71 = await waitF(() => resp(1471, u71));
  ck('1471 回帧 code=0', !!r71 && r71.code === 0);
  ck('1471 list>=25', Array.isArray(r71.d?.list) && r71.d.list.length >= 25);
  ck('1471 行 state/playerState 只 1/2/3', !!r71 && r71.d.list.every((r) => [1, 2, 3].includes(r.state) && [1, 2, 3].includes(r.playerState)));
  ck('1471 未达成行无队伍占位', !!r71 && r71.d.list.filter((r) => r.state === 1).every((r) => r.playerInfos.length === 0 && r.xiyouPlayerInfo.length === 0));
  ck('1471 达成行带本人 playerInfos', !!r71 && r71.d.list.filter((r) => r.state >= 2).every((r) => r.playerInfos.length === 1 && r.playerInfos[0].playerMsg?.id));
  const target = r71.d.list.find((r) => r.state === 2)?.id ?? r71.d.list[0].id;
  const targetReady = r71.d.list.find((r) => r.state === 2);
  const u72 = await send(1472, { str: target });
  const r72 = await waitF(() => resp(1472, u72));
  if (targetReady) {
    ck('1472 已达成领取 code=0', !!r72 && r72.code === 0);
    ck('1472 list 同步 state=3', !!r72 && Array.isArray(r72.d?.list) && r72.d.list.some((r) => r.id === target && r.state === 3 && r.playerState === 3));
    const u72b = await send(1472, { str: target });
    const r72b = await waitF(() => resp(1472, u72b));
    ck('1472 重复领取 code=-1', !!r72b && r72b.code === -1);
  } else {
    ck('1472 未达成领取 code=-1（不假发奖）', !!r72 && r72.code === -1);
  }
  const bad = await send(1472, { str: '__NOPE__' });
  const rbad = await waitF(() => resp(1472, bad));
  ck('1472 非法 id 回 code=-1', !!rbad && rbad.code === -1);
} else if (r73) {
  ck('1473 OLD 空 ack', r73.code === 0 && r73.bodyLen === 0);
  const u71 = await send(1471, null);
  const r71 = await waitF(() => resp(1471, u71));
  ck('1471 OLD 空 ack', !!r71 && r71.code === 0 && r71.bodyLen === 0);
  const u72 = await send(1472, { str: '10001' });
  const r72 = await waitF(() => resp(1472, u72));
  ck('1472 OLD 空 ack', !!r72 && r72.code === 0 && r72.bodyLen === 0);
}
c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length);
const allOk = n === checks.length;
console.log(allOk ? 'PASS haiwai ' + TABLE : 'FAIL haiwai ' + TABLE);
process.exit(allOk ? 0 : 1);
