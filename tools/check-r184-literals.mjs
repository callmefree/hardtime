import { readServerSource } from './lib/server-src.mjs';
// 第 184 轮探针：24 个既有 S2C 推送号的门禁字面量化 + 运行时防重复帧。
// unit: node tools/check-r184-literals.mjs --unit
// e2e : TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-r184-literals.mjs
import WebSocket from "ws";
import protobuf from "protobufjs";
import { readFileSync } from "node:fs";

const UNIT = process.argv.includes("--unit");
const IDS = [752, 1417, 1496, 1642, 1786, 1822, 1843, 653, 654, 655, 656, 657, 658, 659, 660, 1988, 1991, 1999, 2004, 2024, 301, 701, 1633, 1813];
const NIAN = [752, 1417, 1496, 1642, 1786, 1822, 1843];
const HOT_ONLY = [1417, 1496, 1642, 1786, 1822, 1843, 1988, 1991, 1999, 2004, 2024, 1633, 1813];
if (UNIT) {
  const src = readServerSource();
  const checks = [];
  const ck = (n, v) => checks.push([n, !!v]);
  for (const id of IDS) {
    const re = new RegExp("(?:ctx|sendAs|[A-Za-z_$][A-Za-z0-9_$]*)\\.(?:send|push)\\(\\s*" + id + "\\s*,", "g");
    const n = (src.match(re) || []).length;
    ck("S2C_" + id + " 字面量发送恰好 1 处", n === 1);
  }
  ck("年兽不再变量发送", !src.includes("ctx.send(msgId, nianShouBody"));
  ck("轮制活动不再单行变量循环", !src.includes("for (const pu of r.pushes) ctx.send(pu.id"));
  ck("矿战不再单行变量循环", !src.includes("for (const f of frames) ctx.push(f.id"));
  ck("房间列表不再变量发送", !src.includes("ctx.send(msgId, { mapId, room"));
  ck("公会长队不再变量发送", !src.includes("pushId, glRoomPayload") && !src.includes("c.push(pushId"));
  ck("房间列表 301/701 双分支", src.includes("ctx.send(701, body, 0, uuid)") && src.includes("ctx.send(301, body, 0, uuid)"));
  ck("公会长队 1813/1633 双分支", src.includes("c.push(1813, body, 0, 0)") && src.includes("c.push(1633, body, 0, 0)"));
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? "  ok " : "FAIL ") + k); }
  console.log("unit " + n + "/" + checks.length);
  console.log(n === checks.length ? "PASS r184-literals-unit" : "FAIL r184-literals-unit");
  process.exit(n === checks.length ? 0 : 1);
}

const TABLE = process.env.TABLE === "old" ? "old" : "hot";
const DIR = TABLE === "hot" ? "proto/hot/" : "proto/";
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? "127.0.0.1";
const WORLD = process.env.WORLD_FILE ?? "server/data/world.json";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + "gamepb.proto");
const msgmap = JSON.parse(readFileSync(DIR + "msgmap.json", "utf8"));
const world = JSON.parse(readFileSync(WORLD, "utf8"));
const hero = world.players.find((p) => p.accountId === "test1");
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, ...NIAN, 301, 701]);
const c = { ws: new WebSocket("ws://" + HOST + ":" + PORT), seq: 18400, got: [], netError: false };
await new Promise((resolve) => { c.ws.on("open", resolve); c.ws.on("error", () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log("FAIL r184-literals (ws connect " + HOST + ":" + PORT + ")"); process.exit(1); }
c.ws.on("message", (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const byUuid = (id, u) => c.got.filter((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await send(1, { accId: "test1" });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck("登录成功", !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;

for (const id of NIAN) {
  if (TABLE === "old" && HOT_ONLY.includes(id)) continue;
  const u = await send(id, null);
  const f = await waitF(() => byUuid(id, u)[0], 3000);
  ck("S2C_" + id + " 回帧", !!f && f.code === 0);
  ck("S2C_" + id + " 恰好 1 帧", byUuid(id, u).length === 1);
  ck("S2C_" + id + " closeTime 数字", !!f && Number.isFinite(Number(f.d?.closeTime)) && Number(f.d.closeTime) >= 1);
}

for (const id of [301, 701]) {
  const u = await send(id, { mapId: "" });
  const f = await waitF(() => byUuid(id, u)[0], 4000);
  ck("S2C_" + id + " RoomList 回帧", !!f && f.code === 0);
  ck("S2C_" + id + " 恰好 1 帧", byUuid(id, u).length === 1);
  ck("S2C_" + id + " mapId 回显", !!f && String(f.d?.mapId ?? "") === "");
  ck("S2C_" + id + " room 可选数组（空列表省略）", !!f && (f.d?.room === undefined || Array.isArray(f.d.room)));
}
const cross = c.got.filter((f) => (f.id === 301 || f.id === 701) && f.uuid !== 0);
ck("301/701 不串号重复", cross.length === 2);

c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? "  ok " : "FAIL ") + k); }
console.log("e2e " + n + "/" + checks.length + " " + TABLE);
console.log(n === checks.length ? "PASS r184-literals " + TABLE : "FAIL r184-literals " + TABLE);
process.exit(n === checks.length ? 0 : 1);
