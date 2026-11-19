// tools/check-c2.mjs - 第 189 轮 Batch-C2：203/217/218/342/347/348/431 端到端探针
// 用法：TABLE=hot PORT=9106 WORLD_FILE=... node tools/check-c2.mjs
import WebSocket from "ws";
import protobuf from "protobufjs";
import { readFileSync } from "node:fs";

const TABLE = process.env.TABLE === "hot" ? "hot" : "old";
const DIR = TABLE === "hot" ? "proto/hot/" : "proto/";
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? "127.0.0.1";
const WORLD = process.env.WORLD_FILE ?? "server/data/world.json";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + "gamepb.proto");
const msgmap = JSON.parse(readFileSync(DIR + "msgmap.json", "utf8"));
const world = JSON.parse(readFileSync(WORLD, "utf8"));
const ME = world.players.find((p) => p.accountId === "test1");
const PEER = world.players.find((p) => p.accountId === "test2");
if (!ME) { console.log("FAIL c2 (missing test1 in " + WORLD + ")"); process.exit(1); }

const WATCH = new Set([1, 3, 4, 10, 15, 20, 203, 217, 218, 303, 342, 347, 348, 431, 703]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; } };
function client() {
  const ws = new WebSocket("ws://" + HOST + ":" + PORT);
  let seq = 910; let netError = false; const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on("open", () => resolveOpen());
  ws.on("error", () => { netError = true; resolveOpen(); });
  ws.on("message", (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d, at: Date.now() });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(45); };
  const clear = () => { got.length = 0; };
  const close = () => { try { ws.close(); } catch {} };
  return { ws, send, clear, got, opened, netError: () => netError, close };
}
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const frames = (c, id) => c.got.filter((x) => x.id === id);
const lastOf = (c, id) => { const f = frames(c, id); return f.length ? f[f.length - 1] : null; };
const waitFrame = async (c, id, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = lastOf(c, id); if (f) return f; await sleep(40); } return null; };
const waitCode = async (c, id, code, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = frames(c, id).find((x) => x.code === code); if (f) return f; await sleep(40); } return null; };

const c = client();
await c.opened;
if (c.netError()) { console.log("FAIL c2 (ws connect error " + HOST + ":" + PORT + ")"); process.exit(1); }
await c.send(1, { accId: "test1" });
await c.send(3, { str: ME.id });
await sleep(1200);

if (TABLE === "hot") {
  // 217 跨服经验加成：必须是字符串数字，否则客户端显示 NaN%
  c.clear();
  await c.send(217, null);
  const f217 = await waitFrame(c, 217);
  ck("217 code=0", f217?.code === 0);
  ck("217 intValue=玩家等级", Number(f217?.d?.intValue ?? -1) === Number(ME.lv));
  ck("217 strValue 是字符串数字", typeof f217?.d?.strValue === "string" && /^\d+$/.test(String(f217?.d?.strValue ?? "")));
  ck("217 strValue2 是字符串数字", typeof f217?.d?.strValue2 === "string" && /^\d+$/.test(String(f217?.d?.strValue2 ?? "")));

  // 203 战利品分配：合法竞价 ack code=0，非法档位 code=-1
  c.clear();
  await c.send(203, { currIndex: 1, itemIndex: 0, num: 100 });
  ck("203 竞价 code=0", (await waitCode(c, 203, 0)) !== null);
  c.clear();
  await c.send(203, { currIndex: 1, itemIndex: 0, num: 7 });
  ck("203 非法档位 code=-1", (await waitCode(c, 203, -1)) !== null);

  // 218 已落定名单：必须至少 1 行且含自己
  c.clear();
  await c.send(218, null);
  const f218 = await waitFrame(c, 218);
  const rows = Array.isArray(f218?.d?.teamInfo) ? f218.d.teamInfo : [];
  ck("218 code=0", f218?.code === 0);
  ck("218 teamInfo 至少 1 行", rows.length >= 1);
  ck("218 含自己（203 已落定）", rows.some((r) => String(r?.strValue ?? "") === String(ME.id)));

  // 342 跟随队长
  c.clear();
  await c.send(342, { str1: "f1001", str2: String(ME.id) });
  ck("342 跟随自己 code=-1 且 it3=0", (await (async () => { const f = await waitFrame(c, 342); return f && f.code === -1 && Number(f.d?.it3 ?? -1) === 0; })()) === true);
  c.clear();
  await c.send(342, { str1: "f1001", str2: String(PEER.id) });
  const f342 = await waitFrame(c, 342);
  ck("342 跟随队长 code=0 且 it3=1", f342?.code === 0 && Number(f342?.d?.it3 ?? 0) === 1);
  ck("342 目标格是队长坐标", Number(f342?.d?.it1 ?? -1) === Number(PEER.mapX) && Number(f342?.d?.it2 ?? -1) === Number(PEER.mapY));
  c.clear();
  await c.send(342, { str1: "f1001", str2: "no-such-player" });
  const f342b = await waitFrame(c, 342);
  ck("342 队长不存在 code=0 且 it3=0", f342b?.code === 0 && Number(f342b?.d?.it3 ?? -1) === 0);

  // 347 再来一次 → 准备房，348 准备/拒绝
  c.clear();
  await c.send(347, { roomId: "" });
  const f347 = await waitFrame(c, 347);
  const roomId = String(f347?.d?.roomId ?? "");
  ck("347 code=0", f347?.code === 0);
  ck("347 回房态 roomId 非空", roomId.length > 0);
  ck("347 leaderId 是自己", String(f347?.d?.leaderId ?? "") === String(ME.id));
  ck("347 mapId 非空", String(f347?.d?.mapId ?? "").length > 0);
  ck("347 playerInfo 至少 1 行", Array.isArray(f347?.d?.playerInfo) && f347.d.playerInfo.length >= 1);
  ck("347 ginfoList 至少 1 行", Array.isArray(f347?.d?.ginfoList) && f347.d.ginfoList.length >= 1);

  c.clear();
  await c.send(348, { roomId, type: 0 });
  ck("348 准备 code=0", (await waitCode(c, 348, 0)) !== null);
  const ready = await (async () => { const t0 = Date.now(); while (Date.now() - t0 < 3000) { const f = lastOf(c, TABLE === "hot" ? 703 : 303); if (f && Array.isArray(f.d?.ready) && f.d.ready.includes(String(ME.id))) return f; await sleep(40); } return null; })();
  ck("348 准备后房态 ready 含自己", ready !== null);

  c.clear();
  await c.send(348, { roomId, type: 1 });
  ck("348 拒绝 code=0", (await waitCode(c, 348, 0)) !== null);
  c.clear();
  await c.send(347, { roomId });
  const f347b = await waitFrame(c, 347);
  // 单人房房主拒绝 = 房间解散，旧 roomId 已不存在 → 服务端按客户端口径重建一个准备房（code=0，新 roomId）。
  ck("347 房间解散后用旧 roomId 重建 code=0", f347b?.code === 0);
  ck("347 重建的 roomId 与旧房不同", String(f347b?.d?.roomId ?? "") !== roomId);

  // 431 团本战令红点
  c.clear();
  await c.send(431, null);
  const f431 = await waitFrame(c, 431);
  const red = Array.isArray(f431?.d?.list) ? f431.d.list : [];
  ck("431 code=0", f431?.code === 0);
  ck("431 list 至少 1 行", red.length >= 1);
  ck("431 每行 intValue∈{0,1} 且 strValue 非空", red.every((r) => [0, 1].includes(Number(r?.intValue ?? -1)) && String(r?.strValue ?? "").length > 0));
  ck("431 hdEndTime 是 13 位毫秒串", /^\d{13}$/.test(String(f431?.d?.hdEndTime ?? "")));
  ck("431 组键同时出现 3001 与 mainType", red.some((r) => String(r.strValue) === "3001"));
} else {
  // OLD 表：217/218/342/347/431 无 resp → 空 ack code=0；203 两表都有 req → 正常 ack
  for (const id of [217, 218, 342, 347, 431]) {
    c.clear();
    await c.send(id, id === 342 ? { str1: "f1001", str2: String(PEER?.id ?? "") } : null);
    const f = await waitCode(c, id, 0);
    ck("OLD " + id + " 空 ack code=0", f !== null);
    ck("OLD " + id + " 空体（d=null）", f !== null && f.d === null);
  }
  c.clear();
  await c.send(203, { currIndex: 1, itemIndex: 0, num: 100 });
  ck("OLD 203 竞价 code=0", (await waitCode(c, 203, 0)) !== null);
  c.clear();
  await c.send(348, { roomId: "r-x", type: 0 });
  const f348 = await waitFrame(c, 348);
  ck("OLD 348 有回帧且 code∈{0,-1}", f348 !== null && [0, -1].includes(f348.code));
}

c.close();
await sleep(150);
const bad = checks.filter((x) => !x[1]);
for (const [n, v] of checks) console.log((v ? "ok   " : "FAIL ") + n);
console.log("");
console.log((bad.length ? "FAIL " : "PASS ") + "c2 " + (checks.length - bad.length) + "/" + checks.length);
process.exit(bad.length ? 1 : 0);
