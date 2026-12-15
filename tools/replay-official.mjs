// r292 官服回放器：把 captures/official/<run>/frames.jsonl 的 C2S 帧按时间轴灌进本地服，
// 同一 WS 收我方 S2C，落成与官服同构的 frames 格式（14B/8B 头 + payload hex），供逐号 diff。
// 用法:
//   node tools/replay-official.mjs --in captures/official/20261124-s1/frames.jsonl \
//     --out /workspace/.tmp/r292/replay-traffic.jsonl [--from <line>] [--to <line>] \
//     [--url ws://127.0.0.1:9310] [--acc test1] [--role pmwfpcy8646b] [--speed 10] [--max-gap 300]
// 身份重映射：C2S_1 accId / C2S_3 roleId / C2S_2 create 均改为本地镜像号（--acc/--role），
// 其余帧原样重发（uuid 保留官方序列，便于 ack 配对）。
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import WebSocket from 'ws';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const IN = arg('in');
const OUT = arg('out');
const URL = arg('url', 'ws://127.0.0.1:9310');
const ACC = arg('acc', 'test1');
const ROLE = arg('role', 'pmwfpcy8646b');
const SPEED = Number(arg('speed', '10'));       // 时间加速倍率
const MAX_GAP = Number(arg('max-gap', '300'));  // 单帧间隔上限 ms
const FROM = Number(arg('from', '1'));
const TO = Number(arg('to', '999999999'));
// r292 世界态复原：--pin m1003,85,27 在发送 1/3 之前先发 C2S_201{m1003,85,27} 把镜像角色钉到
// 官方起始位（官服会话开始时玩家已在该图该位），否则官服 C2S_111 的 targetId 在我方世界命不中。
// r301 分段钉位：--pin 支持分号分隔的多段（每段 pin,lv[,pin2,lv2,...]），按「C2S_1 出现次数」
//   依次取用：官服实录一条连接里可以多次重登（20261124-s1 三段会话，S2C_3 起始位各不同：
//   m1003 85,27 lv16 → 86,27 lv17 → 85,30 lv17）。单段写法完全兼容。
const PIN = arg('pin', '');
// r292 等级对齐：官方样本 lv16/17，镜像默认 lv110 一刀秒怪 ⇒ 官服「数刀杀一只」节奏对不上，
// 官方 C2S_111 targetId 在我方永远打在 dead 怪上。--lv 16 在 pin 后发 GM setlv,16。
const LV0 = Number(arg('lv', '0'));
// r295 装备对齐：--equip F02000005,F02000008,... 逐件发 GM wearEquip（bag=3 已穿戴，combatStatsOf 认）。
// 官服清单来自 S2C_1 players[0].items（lv16 玩家 8 件 F02*/F03* bag=3）。
const EQUIP = (arg('equip', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
// r309 掉落态复原：官服 C2S_55 拾取的 uuid 来自官服 S2C_18 公告（uuId 是官服随机串，我方世界本来没有）。
// --seed-drops 1（默认开）时，在钉位/等级/装备复原之后用 GM addDrop 把官服 18 帧公告的掉落物按原
// uuid/坐标灌进我方世界，否则拾取链（21 移除 / 10 入包 / 15 货币 / 33 提示）整段对不出来。
const SEED_DROPS = arg('seed-drops', '1') !== '0';
// r310 血蓝上限复原：官服 lv16 实测 maxHp=1488 / maxMp=1000（lv17 → 1550/1000）。
// 我方 statsOf 只给**基础** 1106/1168（62·lv+114，官服新号录屏 lv1=176 坐实）；同套装备贡献 382，
// 回放用 GM setstat 钉到官服真值，否则怪物伤害/死亡密度全对不上。
const statSegs = (arg('stats', '') || '').split(';').map((seg) => seg.split(',').map((x) => Number(x.trim())).filter((n) => n > 0)).filter((a) => a.length);
// r311 自适应目标选择：怪死即换活怪目标（模拟官服客户端行为，不再向已死 targetId 连续空放）。
const AUTO_TARGET = arg('auto-target', '1') !== '0';
// r314 Stage 4 托管夹具：--hosting 1 时钉位后发 C2S_403（官服 GuaJiSet 实帧）+ C2S_402{it:0} 开托管，
// 让回放期间 406/407 与官服同构下发。--hosting-age <秒> 预置「已挂秒数」（407 的 rate 分母），
// 走 GM tuoguanSeed（服务端需 REPLAY_HOSTING_SEED=1 才生效，默认关 —— 测试钩子不污染线上开托管逻辑）。
// --hosting 0（默认）一字节不发，s1 负向基线 406=0/407=0 不受影响。
const HOSTING = arg('hosting', '0') === '1';
const HOSTING_AGE = Math.max(0, Number(arg('hosting-age', '0')) || 0);
// --hosting-seed money,exp,mons,boss：官服窗口起点累计基线（407 的 money/exp/monsterNum 起点）。
const HOSTING_SEED = (arg('hosting-seed', '0,0,0,0').split(',').map((s) => Number(s.trim()) || 0)).slice(0, 4);
if (!IN || !OUT) { console.error('need --in --out'); process.exit(2); }

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
// b46a：自身/友方技能（SkillData.mainAttrScope ∈ T0/T3/T5 且 needTarget=0）的官方 targetList
// 是自己/友方（非 M 开头怪物 id）；回放自适应目标时不得把 targetList 改写成怪物，否则会伪造
// 官服 C2S（官服 20007001 27 次 targetId=怪但 targetList=[自己]）。
const friendlySkillIds = new Set();
try {
  const skillPath = 'server/data/config/SkillData.txt';
  if (existsSync(skillPath)) {
    const lines = readFileSync(skillPath, 'utf8').split('\n');
    const hdr = lines[0].replace(/\r$/, '').split(String.fromCharCode(96));
    const ix = (k) => hdr.indexOf(k);
    const iReal = ix('realId'), iScope = ix('mainAttrScope'), iNeed = ix('needTarget');
    for (let i = 2; i < lines.length; i++) {
      const c = lines[i].replace(/\r$/, '').split(String.fromCharCode(96));
      const real = String(c[iReal] ?? '').trim();
      if (!real) continue;
      const scope = String(c[iScope] ?? '').trim();
      const need = String(c[iNeed] ?? '').trim() === '1';
      if (!need && (scope === 'T0' || scope === 'T3' || scope === 'T5')) friendlySkillIds.add(real);
    }
  }
} catch {}

const raw = readFileSync(IN, 'utf8').split('\n');
const frames = [];
for (let i = FROM - 1; i < Math.min(TO, raw.length); i++) {
  if (!raw[i]?.trim()) continue;
  const f = JSON.parse(raw[i]);
  f.line = i + 1;
  frames.push(f);
}
// 只取 protobuf 帧（ver=3）；C2S 8B 头 [len16][ver16@2][id16@4]；S2C 14B 头 [len32][ver@4][id@6][uuid@8][code@10]
const norm = frames.map((f) => {
  const b = Buffer.from(f.hex, 'hex');
  if (f.dir === 'C2S') {
    if (b.length < 8 || b.readUInt16LE(2) !== 3) return null;
    return { ...f, id: b.readUInt16LE(4), uuid: b.readInt16LE(6), body: b.subarray(8) };
  }
  if (b.length < 14 || b.readUInt16LE(4) !== 3) return null;
  return { ...f, id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), body: b.subarray(14) };
}).filter(Boolean);

const c2sFrames = norm.filter((f) => f.dir === 'C2S');

// 官服掉落实例（S2C_18 itemList）：只取本次回放窗口内公告过的
const t18 = root.lookupType(msgmap.resp['18']);
const offDrops = [];
for (const f of norm) {
  if (f.dir !== 'S2C' || f.id !== 18) continue;
  try {
    const o = t18.toObject(t18.decode(f.body), { longs: false, defaults: false });
    for (const d of o.itemList ?? []) {
      if (d.uuId && d.tId) offDrops.push({ uuId: String(d.uuId), tId: String(d.tId), count: Number(d.count ?? 1), x: Number(d.x ?? 0), y: Number(d.y ?? 0) });
    }
  } catch { /* 坏帧忽略 */ }
}
console.log(`frames in range=${norm.length} c2s=${c2sFrames.length} s2c=${norm.length - c2sFrames.length}`);

// 身份重映射：解码→改字段→重编码（proto3 keepCase 无关，字段名按 msgmap）
const remap = (f) => {
  if (f.id === 1) {
    const t = root.lookupType(msgmap.req['1']);
    const o = t.toObject(t.decode(f.body), { longs: Number, defaults: false });
    o.accId = ACC;
    return { ...f, body: Buffer.from(t.encode(t.fromObject(o)).finish()) };
  }
  if (f.id === 3) {
    const t = root.lookupType(msgmap.req['3']);
    const o = t.toObject(t.decode(f.body), { longs: Number, defaults: false });
    o.str = ROLE;
    return { ...f, body: Buffer.from(t.encode(t.fromObject(o)).finish()) };
  }
  return f;
};

const out = [];
let ourSeq = 0;
const t0Wall = Date.now();
const t0Cap = norm[0]?.ms ?? Date.now();

const liveMonsters = new Map(); // id -> { x, y, dead }
let playerPos = { x: 85, y: 27 };
const singTarget = new Map(); // skillId -> remapped targetId for startSing=1->0 pair
const t17s = root.lookupType(msgmap.resp['17']);
const t13s = root.lookupType(msgmap.resp['13']);
const t19s = root.lookupType(msgmap.resp['19']);
const t22s = root.lookupType(msgmap.resp['22']);
const t111s = root.lookupType(msgmap.resp['111']);
const t111q = root.lookupType(msgmap.req['111']);
const t13q = root.lookupType(msgmap.req['13']);

const pickAliveMonster = (nearPos, maxDist = 16, exclude = null) => {
  let best = null, bestD = Infinity;
  for (const [id, m] of liveMonsters) {
    if (m.dead || (exclude && exclude.has(id))) continue;
    const d = Math.hypot(m.x - nearPos.x, m.y - nearPos.y);
    if (d <= maxDist && d < bestD) { bestD = d; best = id; }
  }
  return best;
};

const ws = new WebSocket(URL);
const pending = [];
let openResolve;
const opened = new Promise((r) => { openResolve = r; });
ws.on('open', openResolve);
ws.on('error', (e) => { console.error('WS_ERROR', e.message); process.exit(1); });
ws.on('message', (rawMsg) => {
  const b = Buffer.from(rawMsg);
  // 我方 S2C：与官服同构 [len32][ver16=3][id16][uuid16][code32]
  if (b.length >= 14 && b.readUInt16LE(4) === 3) {
    ourSeq++;
    out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'S2C', seq: ourSeq, len: b.length, hex: b.toString('hex') });
    if (AUTO_TARGET) {
      const mid = b.readUInt16LE(6);
      const body = b.subarray(14);
      try {
        if (mid === 17) {
          const o = t17s.toObject(t17s.decode(body), { longs: Number, defaults: false });
          for (const m of o.monsterMsgList ?? []) {
            if (m.id) liveMonsters.set(String(m.id), { x: Number(m.x ?? 0), y: Number(m.y ?? 0), dead: Number(m.death ?? 0) === 1 });
          }
        } else if (mid === 22) {
          const o = t22s.toObject(t22s.decode(body), { longs: Number, defaults: false });
          if (o.id) liveMonsters.set(String(o.id), { x: Number(o.x ?? 0), y: Number(o.y ?? 0), dead: Number(o.death ?? 0) === 1 });
        } else if (mid === 19) {
          const o = t19s.toObject(t19s.decode(body), { longs: Number, defaults: false });
          const m = o.id && liveMonsters.get(String(o.id));
          if (m) { m.x = Number(o.x ?? m.x); m.y = Number(o.y ?? m.y); }
        } else if (mid === 13) {
          const o = t13s.toObject(t13s.decode(body), { longs: Number, defaults: false });
          const m = o.id && liveMonsters.get(String(o.id));
          const pts = o.points ?? [];
          if (m && pts.length) {
            const last = pts[pts.length - 1];
            m.x = Number(last.x ?? m.x); m.y = Number(last.y ?? m.y);
          }
        } else if (mid === 111) {
          const o = t111s.toObject(t111s.decode(body), { longs: Number, defaults: false });
          for (const a of o.actors ?? []) {
            if (Number(a.death) === 1 && a.id && liveMonsters.has(String(a.id))) {
              liveMonsters.get(String(a.id)).dead = true;
            }
          }
        }
      } catch {}
    }
  }
});

await opened;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sendFrame = (f) => {
  const head = Buffer.alloc(8);
  head.writeInt16LE(f.body.length + 6, 0);
  head.writeInt16LE(3, 2);
  head.writeInt16LE(f.id, 4);
  head.writeInt16LE(f.uuid ?? 0, 6);
  const full = Buffer.concat([head, f.body]);
  out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'C2S', seq: ourSeq, len: full.length, hex: full.toString('hex') });
  ws.send(full);
};

// r301 分段钉位：--pin 支持分号分隔多段（m1003,85,27;m1003,86,27），**按 C2S_3（enterRole）出现序取第 n 段**；
//   不足段沿用最后一段。单段写法完全兼容。--lv / --stats 同理可分号多值（与 pin 段一一对应，缺省沿用）。
// r314 修错位：旧实现按 C2S_1 计数取段，但一条连接里 C2S_1 可能发多次（重连重发 auth），
//   而真正进游戏的是 C2S_3 —— 20261123-1920-relogin 窗口里 C2S_1=10 / C2S_3=5，
//   按 C2S_1 取段会让第 2..5 次登录全部落到最后一段（位置全错）。
const pinSegs = PIN.split(';').map((x) => x.trim()).filter(Boolean);
const lvSegs = (arg('lv', '') || '').split(';').map((x) => Number(x.trim())).filter((n) => n > 0);
let loginCount = 0;
let enterRoleCount = 0;   // r314：C2S_3 出现次数，分段钉位/等级/血蓝按它取段
let lastMs = null;
let inCombat = false;
let pinSent = -1; // 已完成钉位的会话序号（enterRoleCount-1）
const adaptTarget = (f) => {
  if (!AUTO_TARGET) return f;
  if (f.id === 13) {
    try {
      const o = t13q.toObject(t13q.decode(f.body), { longs: Number, defaults: false });
      const pts = o.points ?? [];
      if (pts.length) playerPos = { x: Number(pts[pts.length - 1].x ?? playerPos.x), y: Number(pts[pts.length - 1].y ?? playerPos.y) };
    } catch {}
    return f;
  }
  if (f.id !== 111) return f;
  try {
    const o = t111q.toObject(t111q.decode(f.body), { longs: Number, defaults: false });
    const orig = String(o.targetId ?? '');
    if (!orig.startsWith('M')) return f;
    let chosen = orig;
    if (Number(o.startSing) === 0 && singTarget.has(o.skillId)) {
      const paired = singTarget.get(o.skillId);
      const pm = liveMonsters.get(paired);
      if (pm && !pm.dead) chosen = paired;
    }
    const cur = liveMonsters.get(chosen);
    if (!cur || cur.dead) {
      const alt = pickAliveMonster(playerPos, 16);
      if (alt) chosen = alt;
    }
    if (Number(o.startSing) === 1) singTarget.set(o.skillId, chosen);
    else singTarget.delete(o.skillId);
    o.targetId = chosen;
    const mpos = liveMonsters.get(chosen);
    if (mpos) { o.targetX = Math.round((mpos.x + 0.5) * 60); o.targetY = Math.round((mpos.y + 0.5) * 60); }
    if (!friendlySkillIds.has(String(o.skillId ?? '')) && Array.isArray(o.targetList) && o.targetList.length) {
      const want = o.targetList.length;
      const alive = [];
      const used = new Set();
      if (liveMonsters.get(chosen) && !liveMonsters.get(chosen).dead) { alive.push(chosen); used.add(chosen); }
      for (const tid of o.targetList) {
        const s = String(tid);
        if (!used.has(s) && liveMonsters.get(s) && !liveMonsters.get(s).dead) { alive.push(s); used.add(s); }
      }
      while (alive.length < want) {
        const extra = pickAliveMonster(playerPos, 10, used);
        if (!extra) break;
        alive.push(extra); used.add(extra);
      }
      if (alive.length) o.targetList = alive;
    }
    return { ...f, body: Buffer.from(t111q.encode(t111q.fromObject(o)).finish()) };
  } catch { return f; }
};
for (const rawF of c2sFrames) {
  const f = remap(rawF);
  // 新会话开始（C2S_1）：每段会话都要重新钉位/对等级
  if (f.id === 1) { loginCount++; liveMonsters.clear(); singTarget.clear(); inCombat = false; }
  // r292 世界态复原：官方会话开始时玩家已在官服起始位；镜像角色默认落 m1001，
  // 必须在 C2S_3（enterRole）之后补发 C2S_201 钉位，否则官服 targetId 命不中我方世界。
  if (f.id === 3) enterRoleCount++;
  if (pinSegs.length && f.id === 3 && pinSent < enterRoleCount - 1) {
    sendFrame(f);
    pinSent = enterRoleCount - 1;
    const segIdx = Math.min(pinSent, pinSegs.length - 1);
    if (process.env.REPLAY_DEBUG_PIN === '1') console.error(`[pin] enterRole#${enterRoleCount} seg=${segIdx} -> ${pinSegs[segIdx]}`);
    const [pm, px, py] = pinSegs[segIdx].split(',');
    playerPos = { x: Number(px), y: Number(py) };
    const LV = lvSegs[segIdx] ?? lvSegs[lvSegs.length - 1] ?? LV0;
    await sleep(400); // 等 enterRole 完成
    // r311：先对齐等级/装备/血蓝护甲，再 C2S_201 进图刷怪，避免 lv1 裸号在 wait(3000) 期间被怪秒杀
    if (LV > 0) {
      const t9 = root.lookupType(msgmap.req['9']);
      const body9 = Buffer.from(t9.encode(t9.fromObject({ str: `setlv,${LV}` })).finish());
      const head9 = Buffer.alloc(8);
      head9.writeInt16LE(body9.length + 6, 0);
      head9.writeInt16LE(3, 2);
      head9.writeInt16LE(9, 4);
      head9.writeInt16LE(0, 6);
      const full9 = Buffer.concat([head9, body9]);
      out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'C2S', seq: ourSeq, len: full9.length, hex: full9.toString('hex') });
      ws.send(full9);
      await sleep(300);
    }
    for (const eqSpec of EQUIP) {
      const parts = eqSpec.split(':');
      const t9 = root.lookupType(msgmap.req['9']);
      const body9 = Buffer.from(t9.encode(t9.fromObject({ str: `wearEquip,${parts.join(',')}` })).finish());
      const head9 = Buffer.alloc(8);
      head9.writeInt16LE(body9.length + 6, 0);
      head9.writeInt16LE(3, 2);
      head9.writeInt16LE(9, 4);
      head9.writeInt16LE(0, 6);
      const full9 = Buffer.concat([head9, body9]);
      out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'C2S', seq: ourSeq, len: full9.length, hex: full9.toString('hex') });
      ws.send(full9);
      await sleep(80);
    }
    const STATS = statSegs[segIdx] ?? statSegs[statSegs.length - 1] ?? [];
    if (STATS.length) {
      const t9 = root.lookupType(msgmap.req['9']);
      const body9 = Buffer.from(t9.encode(t9.fromObject({ str: `setstat,${STATS[0] ?? 0},${STATS[1] ?? 0},${STATS[2] ?? 0}` })).finish());
      const head9 = Buffer.alloc(8);
      head9.writeInt16LE(body9.length + 6, 0);
      head9.writeInt16LE(3, 2);
      head9.writeInt16LE(9, 4);
      head9.writeInt16LE(0, 6);
      out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'C2S', seq: ourSeq, len: body9.length + 8, hex: Buffer.concat([head9, body9]).toString('hex') });
      ws.send(Buffer.concat([head9, body9]));
      await sleep(200);
    }
    const t201 = root.lookupType(msgmap.req['201']);
    const body = Buffer.from(t201.encode(t201.fromObject({ strValue: pm, intValue: Number(px), intValue2: Number(py) })).finish());
    const head = Buffer.alloc(8);
    head.writeInt16LE(body.length + 6, 0);
    head.writeInt16LE(3, 2);
    head.writeInt16LE(201, 4);
    head.writeInt16LE(0, 6);
    const full = Buffer.concat([head, body]);
    out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'C2S', seq: ourSeq, len: full.length, hex: full.toString('hex') });
    ws.send(full);
    await sleep(3000); // 等切图 + spawnForMap
    // r309：把官服公告过的掉落物灌进我方世界（GM addDrop），让官服 C2S_55 的 uuid 能命中
    if (SEED_DROPS && offDrops.length) {
      const t9 = root.lookupType(msgmap.req['9']);
      for (const d of offDrops) {
        const body9 = Buffer.from(t9.encode(t9.fromObject({ str: `addDrop,${d.uuId},${d.tId},${d.count},${d.x},${d.y}` })).finish());
        const head9 = Buffer.alloc(8);
        head9.writeInt16LE(body9.length + 6, 0);
        head9.writeInt16LE(3, 2);
        head9.writeInt16LE(9, 4);
        head9.writeInt16LE(0, 6);
        out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'C2S', seq: ourSeq, len: body9.length + 8, hex: Buffer.concat([head9, body9]).toString('hex') });
        ws.send(Buffer.concat([head9, body9]));
        await sleep(1);
      }
      console.log(`seeded drops=${offDrops.length}`);
      await sleep(400);
    }
    // r314 Stage 4 托管夹具：钉位/等级/装备/血蓝/掉落复原完成之后、官服 C2S 时间轴开始之前，
    // 把角色置成「托管运行中」（403 设定 → 402 开 → GM 预置分母/基线）。仅 --hosting 1 时发送。
    if (HOSTING) {
      const gmSend = async (str) => {
        const t9 = root.lookupType(msgmap.req['9']);
        const body9 = Buffer.from(t9.encode(t9.fromObject({ str })).finish());
        const head9 = Buffer.alloc(8);
        head9.writeInt16LE(body9.length + 6, 0);
        head9.writeInt16LE(3, 2);
        head9.writeInt16LE(9, 4);
        head9.writeInt16LE(0, 6);
        const full9 = Buffer.concat([head9, body9]);
        out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'C2S', seq: ourSeq, len: full9.length, hex: full9.toString('hex') });
        ws.send(full9);
      };
      // C2S_403：官服 20261123-1902 实帧（行 1122）：{autoTransfer:1,autoBuyDrug:1,monsterId:["Xy1005102"]}
      const t403 = root.lookupType(msgmap.req['403']);
      const b403 = Buffer.from(t403.encode(t403.fromObject({ autoTransfer: 1, autoBuyDrug: 1, monsterId: ['Xy1005102'] })).finish());
      const h403 = Buffer.alloc(8);
      h403.writeInt16LE(b403.length + 6, 0);
      h403.writeInt16LE(3, 2);
      h403.writeInt16LE(403, 4);
      h403.writeInt16LE(0, 6);
      out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'C2S', seq: ourSeq, len: b403.length + 8, hex: Buffer.concat([h403, b403]).toString('hex') });
      ws.send(Buffer.concat([h403, b403]));
      await sleep(120);
      // C2S_402{it:0} 开托管
      const t402 = root.lookupType(msgmap.req['402']);
      const b402 = Buffer.from(t402.encode(t402.fromObject({ it: 0 })).finish());
      const h402 = Buffer.alloc(8);
      h402.writeInt16LE(b402.length + 6, 0);
      h402.writeInt16LE(3, 2);
      h402.writeInt16LE(402, 4);
      h402.writeInt16LE(0, 6);
      const full402 = Buffer.concat([h402, b402]);
      out.push({ t: new Date().toISOString(), ms: Date.now(), dir: 'C2S', seq: ourSeq, len: full402.length, hex: full402.toString('hex') });
      ws.send(full402);
      await sleep(100);
      // GM tuoguanSeed：预置已挂秒数 + 累计基线（服务端 REPLAY_HOSTING_SEED=1 才生效）
      if (HOSTING_AGE > 0 || HOSTING_SEED.some((v) => v > 0)) {
        await gmSend(`tuoguanSeed,${HOSTING_AGE},${HOSTING_SEED.join(',')}`);
      }
    }
    continue;
  }
  if (f.id === 111) inCombat = true;
  if (lastMs !== null) {
    let gap = f.ms - lastMs;
    gap = Math.min(gap / SPEED, inCombat ? 2000 : MAX_GAP);
    if (gap > 1) await sleep(gap);
  }
  lastMs = rawF.ms;
  sendFrame(adaptTarget(f));
}
// 尾部静默窗：让推送风暴落完（官服登录后推送密集）
await sleep(4000);
ws.close();
await sleep(300);
writeFileSync(OUT, out.map((o) => JSON.stringify(o)).join('\n') + '\n');
const dur = ((Date.now() - t0Wall) / 1000).toFixed(1);
console.log(`REPLAY_DONE c2s-sent=${c2sFrames.length} s2c-recv=${out.filter((o) => o.dir === 'S2C').length} wall=${dur}s out=${OUT}`);
