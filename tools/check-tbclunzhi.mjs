// 第 151 轮探针：TbcLunZhi 轮制活动族 1652 + 1653-1661/1667/1668 全 12+1 号。
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import protobuf from 'protobufjs';

const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const m = await import('../server/src/modules/tbc/tbclunzhi.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const a = m.lzActive();
  ck('zhuHdId 非空', a.zhuHdId.length > 0);
  // 第 160 轮修正：zhuHdId 必须取配置第 0 列 onlyId（客户端 ConfigManager 缓存键是 e[0]），取第 2 列会让 1652 面板打不开。
  ck('zhuHdId 是 onlyId（第 0 列）', a.zhuHdId.startsWith('lzhdTbc_'));
  ck('endMs 是毫秒', a.endMs > Date.now());
  const p = m.lzInfoPayload();
  ck('hdView=1', p.hdView === 1);
  ck('zhuHdId', p.zhuHdId.length > 0);
  ck('zhuHdId 是 onlyId', p.zhuHdId.startsWith('lzhdTbc_'));
  ck('lzhdEndTime 字符串', typeof p.lzhdEndTime === 'string');
  ck('lzhdreward1Info >=1', p.lzhdreward1Info.length >= 1);
  ck('lzhdreward2Info >=1', p.lzhdreward2Info.length >= 1);
  ck('lzhdSupplyInfo >=1', p.lzhdSupplyInfo.length >= 1);
  ck('lzhdGiftInfo >=1', p.lzhdGiftInfo.length >= 1);
  ck('lzhdConsumeInfo >=1', p.lzhdConsumeInfo.length >= 1);
  ck('lzhdSponsorInfo >=1', p.lzhdSponsorInfo.length >= 1);
  ck('lzhdShopInfo >=1', p.lzhdShopInfo.length >= 1);
  ck('lzfishInfo.lzhdDyShop >=1', p.lzfishInfo.lzhdDyShop.length >= 1);
  ck('lzfishInfo cost status >=1', p.lzfishInfo.lzhdDyCost.lzhdDyStatus.length >= 1);
  ck('lzfishInfo cost item >=1', p.lzfishInfo.lzhdDyCost.lzhdDyItemCount.length >= 1);
  ck('Accepttask.list >=1', p.lzhdreward1Info[0].list.length >= 1);
  ck('lzGuiNaData 四展示位', p.lzGuiNaData.intValue === 1 && p.lzGuiNaData.intValue3 === 1);
  const coin = m.lzCoinPayload(5, 2);
  ck('1660 coin it1/it2', coin.it1 === 5 && coin.it2 === 2);
  const g = m.lzGuiNaPayload();
  ck('1661 guina', g.intValue === 1 && g.intValue4 === 5);
  const fs = m.lzFishShopPayload('2', 3);
  ck('1667 fishshop', fs.strValue === '2' && fs.intValue === 3);
  const fc = m.lzFishCountPayload();
  ck('1668 fishcount', fc.lzhdDyStatus.length >= 1 && fc.lzhdDyItemCount.length >= 1);
  const sup = m.lzIntStrRows('LbBuJiTbcData');
  ck('补给 strValue 非空', sup[0].strValue.length > 0);
  let n = 0; for (const [k,v] of checks) { n += v?1:0; console.log((v?'  ok ':'FAIL ')+k); }
  console.log('unit '+n+'/'+checks.length);
  console.log(n===checks.length?'PASS tbclunzhi-unit':'FAIL tbclunzhi-unit');
  process.exit(n===checks.length?0:1);
}

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const hero = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const IDS = [1652,1653,1654,1655,1656,1657,1658,1659,1660,1661,1667,1668];
const WATCH = new Set([3, 20, ...IDS]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16600, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL tbclunzhi (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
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

for (const id of IDS) {
  const body = id === 1667 ? { strValue: '2' } : null;
  const u = await send(id, body);
  const r = await waitF(() => resp(id, u));
  ck('S2C_'+id+' 有回帧', !!r);
  if (!r) continue;
  if (TABLE === 'old') {
    ck('S2C_'+id+' OLD 空 ack', r.code === 0 && r.bodyLen === 0);
  } else {
    ck('S2C_'+id+' code=0', r.code === 0);
    ck('S2C_'+id+' body 非空', r.bodyLen > 0);
    if (id === 1652) {
      ck('1652 hdView=1', r.d?.hdView === 1);
      ck('1652 repeated >=1', (r.d?.lzhdreward1Info?.length||0)>=1 && (r.d?.lzhdSupplyInfo?.length||0)>=1);
    }
    if (id === 1668) ck('1668 fishcount', (r.d?.lzhdDyStatus?.length||0)>=1);
  }
}
ck('无错误帧', !c.got.some((f) => f.id === 20 && f.code !== 0));
let n = 0; for (const [k,v] of checks) { n += v?1:0; console.log((v?'  ok ':'FAIL ')+k); }
console.log('e2e '+n+'/'+checks.length+' ('+TABLE+')');
console.log(n===checks.length?'PASS tbclunzhi-'+TABLE:'FAIL tbclunzhi-'+TABLE);
c.ws.close();
process.exit(n===checks.length?0:1);
