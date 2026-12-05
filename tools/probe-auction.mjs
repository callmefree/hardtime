// 假客户端：拍卖行 163 浏览 → 164 上架 → 166 我的出售 → 162 购买 → 161 下架
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const t = root.lookupType(msgmap.req[String(id)]); return t.encode(t.fromObject(o)).finish(); };
const ws = new WebSocket('ws://127.0.0.1:9100');
const log = [];
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const len = b.readInt32LE(0); const id = b.readUInt16LE(6); const code = b.readInt32LE(10);
  const name = msgmap.resp[String(id)];
  if ([161, 163, 164, 166, 169, 170, 171, 10, 20].includes(id) && name) {
    const t = root.lookupType(name);
    const d = len > 0 ? t.toObject(t.decode(b.subarray(14)), { longs: Number, defaults: false }) : null;
    const brief = id === 163 || id === 171
      ? `total=${d?.totalCount} first=${JSON.stringify(d?.pmList?.[0]?.item?.tempId)}@${d?.pmList?.[0]?.buy}`
      : JSON.stringify(d).slice(0, 220);
    console.log(`<- S2C_${id} ${name} code=${code}`, brief);
    log.push([id, brief]);
  }
});
let seq = 700;
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); console.log(`-> C2S_${id}`, JSON.stringify(o)); return new Promise((r) => setTimeout(r, 350)); };
const world = () => JSON.parse(readFileSync('server/data/world.json', 'utf8')).players[0];
ws.on('open', async () => {
  const p = world();
  await send(1, { accId: p.accountId, token: '', svrId: '', pid: 'xgame', ver: '', via: '', os: 'Android', deviceID: '', devicetype: '' });
  await send(3, { str: p.id });
  await new Promise((r) => setTimeout(r, 700));

  await send(163, { currencyType: 0, voc: 0, sellType: -1, quality: -1, orderBy2: 0, currentPage: 0, name: '', mainType: [], subType: -1, lvs: '', itemId: '' });
  await send(170, { str: 'F01000022' });

  // 上架：拿背包第 0 格的消耗品，卖 100 金币
  const it = world().items.find((x) => (x.bag ?? 0) === 0);
  await send(164, { id: it.uuid, count: 1, type: 0, ykPrice: 100, itemName: it.tempId, itemX: 0, itemY: it.slot ?? 0, sellType: 0 });
  await send(166, { it: 1 });

  // 买市场里的第一件种子（非自己的）
  const market = JSON.parse(readFileSync('server/data/auction.json', 'utf8'));
  const target = market.find((l) => l.id === 'au-seed-3');
  const before = world();
  await send(162, { str: target.id, price: target.price, ly: 0 });
  await new Promise((r) => setTimeout(r, 600));

  const mine = world();
  console.log('存档 auctions =', JSON.stringify(mine.auctions), 'money', before.money, '->', mine.money, 'items', before.items.length, '->', mine.items.length);
  // 下架自己那条
  const myId = (mine.auctions ?? [])[0];
  if (myId) await send(161, { str: myId });
  const after = world();
  console.log('下架后 auctions =', JSON.stringify(after.auctions ?? []), 'items', after.items.length);
  // 162 无配对响应，购买结果靠 S2C_10 + 列表刷新判断
  const ok = log.some(([id]) => id === 163) && log.some(([id]) => id === 164) && log.some(([id]) => id === 10);
  console.log(ok ? 'PASS auction' : 'FAIL auction');
  ws.close(); process.exit(0);
});
setTimeout(() => process.exit(0), 14000);
