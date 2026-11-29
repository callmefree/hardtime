// 从官服抓包提取官方刷怪表（r292）：按时间轴归因地图（C2S_111.mapId / 209/201/211 的 str）。
// 产出 server/data/spawns-official.json：
//   { mapId: { tId: [{x,y}], }, instances: { mapId: [{id,tId,x,y}] } }
// instances 保留官服怪实例 id（M787388 等）——回放官服 C2S_111 targetId 必须能命中我方世界。
import fs from 'node:fs';
import readline from 'node:readline';
import protobuf from 'protobufjs';
const root = protobuf.loadSync('/workspace/hardtime/proto/hot/gamepb.proto');
const mm = JSON.parse(fs.readFileSync('/workspace/hardtime/proto/hot/msgmap.json', 'utf8'));
const t17 = root.lookupType(mm.resp['17']);
const t111 = root.lookupType(mm.req['111']);
const FILES = ['20261124-s1', '20261123-1902', '20261123-1920-relogin', '20261124-1948-session'];
const OUT = '/workspace/hardtime/server/data/spawns-official.json';
const byMap = new Map();      // map -> Map(tId -> Map("x,y" -> count))
const instByMap = new Map();  // map -> Map(instId -> {tId,x,y,n})
let n17 = 0, nMon = 0, curMap = '';
const mapFromLatin = (buf) => { const s = buf.toString('latin1').match(/\b(m[0-9][0-9a-z]{3,}|f[0-9][0-9a-z]{3,}|jq[0-9]+|S_f[0-9]+)/i); return s ? s[1] : ''; };
for (const run of FILES) {
  const rl = readline.createInterface({ input: fs.createReadStream(`/workspace/hardtime/captures/official/${run}/frames.jsonl`), crlfDelay: Infinity });
  for await (const l of rl) {
    if (!l.trim()) continue;
    let f; try { f = JSON.parse(l); } catch { continue; }
    const b = Buffer.from(f.hex, 'hex');
    if (f.dir === 'C2S' && b.length >= 8 && b.readUInt16LE(2) === 3) {
      const id = b.readUInt16LE(4);
      try {
        if (id === 111) { const o = t111.toObject(t111.decode(b.subarray(8)), { longs: Number, defaults: false }); if (o.mapId) curMap = String(o.mapId); }
        else if (id === 209 || id === 201 || id === 211 || id === 190 || id === 191) { const s = mapFromLatin(b.subarray(8)); if (s) curMap = s; }
      } catch {}
      continue;
    }
    if (f.dir !== 'S2C' || b.length < 14 || b.readUInt16LE(4) !== 3 || b.readUInt16LE(6) !== 17) continue;
    let o; try { o = t17.toObject(t17.decode(b.subarray(14)), { longs: Number, defaults: false }); } catch { continue; }
    if (!curMap) continue;
    n17++;
    if (!byMap.has(curMap)) { byMap.set(curMap, new Map()); instByMap.set(curMap, new Map()); }
    const tid = byMap.get(curMap), inst = instByMap.get(curMap);
    for (const m of o.monsterMsgList ?? []) {
      nMon++;
      if (!tid.has(m.tId)) tid.set(m.tId, new Map());
      const k = `${m.x},${m.y}`;
      tid.get(m.tId).set(k, (tid.get(m.tId).get(k) ?? 0) + 1);
      const prev = inst.get(m.id);
      if (prev) { prev.n++; } else inst.set(m.id, { tId: m.tId, x: m.x, y: m.y, n: 1 });
    }
  }
}
const maps = {};
for (const [map, tids] of byMap) {
  maps[map] = {};
  for (const [t, pts] of tids) maps[map][t] = [...pts.keys()].map((k) => { const [x, y] = k.split(',').map(Number); return { x, y }; });
}
const instances = {};
for (const [map, inst] of instByMap) instances[map] = [...inst.entries()].map(([id, v]) => ({ id, tId: v.tId, x: v.x, y: v.y, obs: v.n }));
fs.writeFileSync(OUT, JSON.stringify({ maps, instances }, null, 1));
console.log(`S2C_17=${n17} monsters=${nMon} maps=${byMap.size} -> ${OUT}`);
for (const [map, tids] of [...byMap.entries()].sort((a, b) => b.size - a.size).slice(0, 10)) {
  const pts = [...tids.values()].reduce((s, v) => s + v.size, 0);
  console.log(`  ${map}: ${tids.size} tId / ${pts} 点位 / ${instByMap.get(map).size} 实例`);
}
