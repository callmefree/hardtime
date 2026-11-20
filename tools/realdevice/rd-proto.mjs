// tools/realdevice/rd-proto.mjs — 真机验收专用协议驱动库（ws + protobuf）。
//
// 用途：真机验收的「服务端侧证据」通道。容器内网 IP（172.17.x）天然命中 gmIsLocalAddr
//（server/src/gmisc.ts:94-107），因此 C2S_9 GM 子命令无需设备即可造数，其余业务号也可
// 直接发帧验证行为闭环。设备只负责「人眼可见」的截图项，两者证据合起来才是三证判据。
//
// 约定：本库只读仓库配置（proto/hot、server/data/world.json），不写任何存档文件；
// 存档变更全部由被测服务端自己落盘。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connect(opts = {}) {
  const DIR = opts.dir ?? ('proto/' + (process.env.PROTO_DIR ?? 'hot') + '/');
  const PORT = Number(opts.port ?? process.env.PORT ?? 9100);
  const HOST = opts.host ?? process.env.HOST ?? '127.0.0.1';
  const WORLD = opts.world ?? process.env.WORLD_FILE ?? 'server/data/world.json';
  const accId = opts.accId ?? 'test1';

  const root = protobuf.loadSync(DIR + 'gamepb.proto');
  const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
  const world = JSON.parse(readFileSync(WORLD, 'utf8'));
  const player = opts.roleId
    ? world.players.find((x) => x.id === opts.roleId)
    : world.players.find((x) => x.accountId === accId);
  if (!player) throw new Error('rd-proto: role not found in ' + WORLD);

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
  const frame = (id, uuid, body) => {
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2);
    b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
    Buffer.from(body).copy(b, 8);
    return b;
  };

  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = opts.seq ?? 900;
  const got = [];
  const everIds = new Set();
  let netError = false;
  let resolveOpen;
  const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    if (b.length < 10) return;
    const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8);
    const code = b.length >= 14 ? b.readInt32LE(10) : 0;
    let d = null;
    if (b.length > 14 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) {
      try { d = dec(id, b.subarray(14)); } catch { d = null; }
    }
    everIds.add(id);
    got.push({ id, uuid, code, d });
  });
  await opened;
  if (netError) throw new Error('rd-proto: ws connect failed ' + HOST + ':' + PORT);

  const api = {
    role: player,
    root, msgmap, world,
    send: async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(opts.gap ?? 240); },
    clear: () => { got.length = 0; },
    got,
    everIds,
    hits: (mid) => got.filter((x) => x.id === mid),
    resps: (mid) => got.filter((x) => x.id === mid && x.d !== null),
    last: (mid) => { const h = got.filter((x) => x.id === mid && x.d !== null); return h.length ? h[h.length - 1] : null; },
    lastAny: (mid) => { const h = got.filter((x) => x.id === mid); return h.length ? h[h.length - 1] : null; },
    wait: async (fn, ms = 3000, step = 80) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(step); }
      return fn();
    },
    close: () => { try { ws.close(); } catch {} },
  };
  if (opts.login !== false) {
    await api.send(1, { accId: player.accountId });
    await api.send(3, { str: player.id });
    await api.wait(() => api.hits(3).length > 0 || api.hits(4).length > 0, 5000);
    await sleep(opts.afterLogin ?? 400);
  }
  return api;
}
