// 第 183 轮探针：神器 ShenQi 器灵续族 2073/2074/2075/2081/2087/2088/2089。
// unit: node --experimental-strip-types tools/check-shenqicore.mjs --unit
// e2e : TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-shenqicore.mjs
import WebSocket from "ws";
import protobuf from "protobufjs";
import { readFileSync } from "node:fs";

const UNIT = process.argv.includes("--unit");
if (UNIT) {
  const sq = await import("../server/src/modules/bag_equip/shenqi.ts");
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const cnt = sq.sqCoreConfigCounts();
  ck("ShenqiCoreData 240 行", cnt.coreCfg === 240);
  ck("ShenqiCoreAttrData 540 行", cnt.coreAttr === 540);
  ck("ShenqiHeChengData 180 行", cnt.heCheng === 180);
  ck("ShenqiCoreDecData 4 行", cnt.dec === 4);
  ck("ShenqiTypeData 20 行", cnt.type === 20);
  const empty = { lv: 51 };
  const ep = sq.sqCorePayload(empty);
  ck("空 core 仍有 1 行占位", Array.isArray(ep.list) && ep.list.length === 1 && ep.list[0].uuid);
  const mk = (uuid, tempId) => ({ uuid, tempId, count: 1, bag: 0, slot: 0 });
  const p = { lv: 51, money: 500000, items: [mk("seed-a", "I0030118"), mk("seed-b", "I0030118")] };
  p.shenqiCore = { "core-a": 1, "core-b": 1 };
  p.shenqiCoreTemp = { "core-a": "1000121", "core-b": "1000122" };
  const pl = sq.sqCorePayload(p);
  ck("真实 core 两行", pl.list.length === 2 && new Set(pl.list.map((x) => x.uuid)).size === 2);
  ck("core 行 attr 数组齐全", pl.list.every((x) => Array.isArray(x.baseAttr) && Array.isArray(x.smallAttr) && Array.isArray(x.bigAttrExtra)));
  ck("core tempId 来自配置", pl.list.some((x) => x.tempId === "1000121"));
  ck("2073 槽 0 拒绝", !sq.sqCoreEquip(p, 0, "core-a").ok);
  ck("2073 槽 4 拒绝", !sq.sqCoreEquip(p, 4, "core-a").ok);
  ck("2073 未知 uuid 拒绝", !sq.sqCoreEquip(p, 1, "missing").ok);
  ck("2073 合法槽写入", sq.sqCoreEquip(p, 1, "core-a").ok && p.shenqiCoreEquip["1"] === "core-a");
  ck("2073 落档反映到 2079", sq.sqCorePayload(p).list.find((x) => x.uuid === "core-a").isEquipped === 1);
  ck("2088 未知 uuid 拒绝", !sq.sqCoreLock(p, "missing", 1).ok);
  const lk = sq.sqCoreLock(p, "core-b", 1);
  ck("2088 合法锁定回显", lk.ok && lk.uuid === "core-b" && lk.val === 1);
  ck("2088 幂等", sq.sqCoreLock(p, "core-b", 1).ok && p.shenqiCoreLock["core-b"] === 1);
  ck("2079 反映锁定", sq.sqCorePayload(p).list.find((x) => x.uuid === "core-b").isLock === 1);
  ck("2081 占位拒绝", !sq.sqCoreDecompose(p, "sq-core-placeholder").ok);
  p.shenqiCoreEquip = {}; // batch26h TC-021：已穿戴禁分解，先卸下再分解
  const dec = sq.sqCoreDecompose(p, "core-a");
  ck("2081 分解产出非空", dec.ok && dec.items.length >= 1 && dec.items[0].count >= 1);
  ck("2081 删除 core", !p.shenqiCore["core-a"]);
  ck("2081 清穿戴槽", !p.shenqiCoreEquip["1"]);
  const poor = { lv: 51, money: 0, items: [] };
  const hp = sq.sqHeCheng(poor, 1, "1001");
  ck("2074 材料不足拒绝", !hp.ok && hp.reason === "not-enough");
  ck("2074 未知配方拒绝", !sq.sqHeCheng(poor, 1, "nope").ok);
  const rich = { lv: 51, money: 500000, items: [mk("m1", "I0030118")] };
  rich.items[0].count = 1000;
  const hc = sq.sqHeCheng(rich, 1, "1001");
  ck("2074 成功生成新 core", hc.ok && !!hc.uuid && !!rich.shenqiCore[hc.uuid]);
  ck("2074 材料清单精确", hc.materials.length === 1 && hc.materials[0].tempId === "I0030118" && hc.materials[0].count === 100);
  const jp = { lv: 51, money: 500000, items: [], shenqiCore: { x: 1, y: 1 }, shenqiCoreTemp: { x: "1000121", y: "1000221" } };
  ck("2075 同 uuid 拒绝", !sq.sqJiCheng(jp, "x", "x", [1, 0, 0]).ok);
  ck("2075 未知 uuid 拒绝", !sq.sqJiCheng(jp, "x", "z", [1, 0, 0]).ok);
  ck("2075 attIndex 全 0 拒绝", !sq.sqJiCheng(jp, "x", "y", [0, 0, 0]).ok);
  const jr = sq.sqJiCheng(jp, "x", "y", [1, 0, 0]);
  ck("2075 成功合并", jr.ok && !!jr.uuid && !jp.shenqiCore.x && !jp.shenqiCore.y && !!jp.shenqiCore[jr.uuid]);
  const tp = sq.sqTalentPointPayload({ lv: 51, shenqiTalent: { a: 2, b: 1 } }, "hl_001");
  ck("2089 it1=ascription", Number.isInteger(tp.it1) && tp.it1 >= 1);
  ck("2089 it2>=0", Number.isInteger(tp.it2) && tp.it2 >= 0);
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? "  ok " : "FAIL ") + k); }
  console.log("unit " + n + "/" + checks.length);
  console.log(n === checks.length ? "PASS shenqicore-unit" : "FAIL shenqicore-unit");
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
const WATCH = new Set([3, 20, 2073, 2074, 2075, 2079, 2081, 2087, 2088, 2089]);
const c = { ws: new WebSocket("ws://" + HOST + ":" + PORT), seq: 18300, got: [], netError: false };
await new Promise((resolve) => { c.ws.on("open", resolve); c.ws.on("error", () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log("FAIL shenqicore (ws connect " + HOST + ":" + PORT + ")"); process.exit(1); }
c.ws.on("message", (raw) => {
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

await send(1, { accId: "test1" });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck("登录成功", !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;

if (TABLE === "old") {
  for (const id of [2073, 2074, 2075, 2081, 2087, 2088, 2089]) {
    const u = await send(id, id === 2081 ? { str: "x" } : { intValue: 1, strValue: "x" });
    const r = await waitF(() => resp(id, u), 2000);
    ck("OLD " + id + " 空 ack", !!r && r.code === 0 && r.bodyLen === 0);
  }
} else {
  const coreList = async () => {
    const u = await send(2079, null);
    const r = await waitF(() => resp(2079, u));
    return (r && r.code === 0 && Array.isArray(r.d?.list)) ? r.d.list : [];
  };
  const createCore = async () => {
    const before = await coreList();
    const u = await send(2074, { intValue: 1, strValue: "1001" });
    const r = await waitF(() => resp(2074, u));
    ck("2074 code-only 帧 body=0", !!r && r.code === 0 && r.bodyLen === 0);
    const after = await coreList();
    const fresh = after.find((x) => !before.some((b) => b.uuid === x.uuid));
    ck("2074 生成新 core", !!fresh);
    return fresh ? fresh.uuid : "";
  };
  const c1 = await createCore();
  ck("2074 新 core uuid 非空", !!c1);
  if (c1) {
    const u73 = await send(2073, { intValue: 1, strValue: c1 });
    await waitF(() => resp(2073, u73) || resp(2079, u73 + 1), 2000);
    const l73 = await coreList();
    ck("2073 穿戴落档", l73.some((x) => x.uuid === c1 && x.isEquipped === 1));
    const u88 = await send(2088, { intValue: 1, strValue: c1 });
    const r88 = await waitF(() => resp(2088, u88));
    ck("2088 code=0 回显", !!r88 && r88.code === 0 && r88.d?.strValue === c1 && r88.d?.intValue === 1);
    const l88 = await coreList();
    ck("2088 锁定落档", l88.some((x) => x.uuid === c1 && x.isLock === 1));
    const u87 = await send(2087, { intValue: 1, intValue2: 1, intValue3: 1, intValue4: 1, strValue: c1 });
    const r87 = await waitF(() => resp(2087, u87));
    ck("2087 code-only 帧 body=0", !!r87 && r87.code === 0 && r87.bodyLen === 0);
    const l87 = await coreList();
    ck("2087 分解删除 core", !l87.some((x) => x.uuid === c1));
  }
  const c2 = await createCore();
  const c3 = await createCore();
  ck("2075 准备两个 core", !!c2 && !!c3 && c2 !== c3);
  if (c2 && c3) {
    const u75 = await send(2075, { intValue: 0, intValue2: 0, intValue3: 0, strValue: c2, strValue2: c3 });
    const r75 = await waitF(() => resp(2075, u75));
    ck("2075 code-only 帧 body=0", !!r75 && r75.code === 0 && r75.bodyLen === 0);
    const l75 = await coreList();
    ck("2075 两个旧 core 消失", !l75.some((x) => x.uuid === c2 || x.uuid === c3));
    ck("2075 生成合并 core", l75.length >= 1);
  }
  const c4 = await createCore();
  if (c4) {
    const u81 = await send(2081, { str: c4 });
    await waitF(() => resp(2081, u81), 2000);
    const l81 = await coreList();
    ck("2081 分解删除 core", !l81.some((x) => x.uuid === c4));
  }
  const u89 = await send(2089, { str: "hl_001" });
  const r89 = await waitF(() => resp(2089, u89));
  ck("2089 回帧 code=0", !!r89 && r89.code === 0);
  ck("2089 it1=ascription", r89 && Number.isInteger(r89.d?.it1) && r89.d.it1 >= 1);
  ck("2089 it2 数字", r89 && Number.isInteger(r89.d?.it2) && r89.d.it2 >= 0);
  const u73bad = await send(2073, { intValue: 0, strValue: "nope" });
  const r73bad = await waitF(() => resp(2073, u73bad));
  ck("2073 非法槽拒绝", !!r73bad && r73bad.code === -1);
  const u88bad = await send(2088, { intValue: 1, strValue: "nope" });
  const r88bad = await waitF(() => resp(2088, u88bad));
  ck("2088 未知 uuid 拒绝", !!r88bad && r88bad.code === -1);
  const u74bad = await send(2074, { intValue: 1, strValue: "nope" });
  const r74bad = await waitF(() => resp(2074, u74bad));
  ck("2074 未知配方拒绝", !!r74bad && r74bad.code === -1);
}
c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? "  ok " : "FAIL ") + k); }
console.log("e2e " + n + "/" + checks.length + " " + TABLE);
console.log(n === checks.length ? "PASS shenqicore " + TABLE : "FAIL shenqicore " + TABLE);
process.exit(n === checks.length ? 0 : 1);
