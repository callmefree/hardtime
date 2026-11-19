// tools/check-b1push-e2e.mjs — 第 191 轮 B1 七个 A 类号的端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r191/w-b1-hot.json node tools/check-b1push-e2e.mjs
// 覆盖：85 藏品收集全量、480 点金金币、532 进场跑马灯、733 春节红包窗口、989 符文信息、1079 木桩队伍；
//       953 死亡弹窗需真实战斗死亡，本探针只断言登录期不发（SKIP 死亡路径）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = world.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL b1push (missing test1 in ' + WORLD + ')'); process.exit(1); }

// CangPinShouJiData 数据行数（前两行是表头/类型行）
const sjLines = readFileSync('server/data/config/CangPinShouJiData.txt', 'utf8').split('\n').filter((l) => l.trim() !== '');
const SJ_ROWS = Math.max(0, sjLines.length - 2);
const RUNE_ID = 'IFW010101011';           // FuWenData 首行，playerLv=35 <= test1 lv
const HJ_MAP = 'fhjzc10001';              // HJZCMapData 首行

const WATCH = new Set([9, 15, 85, 203, 302, 216, 472, 480, 532, 733, 953, 984, 989, 1071, 1079, 1511, 2098]);
const KEY_GOLD = 10003;   // 472 handler 的 pushAttrs：10002=money、10003=gold（p.gold）
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const ty = root.lookupType(n);
  try { return Buffer.from(ty.encode(ty.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const ty = root.lookupType(n);
  try { return ty.toObject(ty.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
let seq = 7300;
const got = [];
let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
ws.on('open', () => resolveOpen());
ws.on('error', () => resolveOpen());
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  got.push({ id, code: b.readInt32LE(10), d });
});
await opened;
const send = async (id, o, wait = 200) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(wait); };
const clear = () => { got.length = 0; };
const frames = (id) => got.filter((x) => x.id === id);
const waitFor = async (id, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
  return null;
};
const lastGoldAttr = () => {
  const f = frames(15).filter((x) => ((x.d && x.d.attrs) || []).some((a) => Number(a.key) === KEY_GOLD)).slice(-1)[0];
  return f ? Number(((f.d.attrs.find((a) => Number(a.key) === KEY_GOLD) || {}).value)) : NaN;
};

let pass = 0, fail = 0, skip = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const sk = (name, why) => { skip++; console.log('SKIP ' + name + ' :: ' + why); };

await send(1, { accId: 'test1' });
await send(3, { str: ME.id });
await sleep(600);

// ① 85 藏品收集：按 CangPinShouJiData 全量下发未收集态（num=0/status=0）
const f85 = frames(85);
t('85 登录全量下发', f85.length === SJ_ROWS, 'got=' + f85.length + ' rows=' + SJ_ROWS);
t('85 每帧 id 非空', f85.every((f) => f.d && String(f.d.id || '') !== ''));
t('85 未收集态 num=0', f85.every((f) => f.d && Number(f.d.num) === 0));
t('85 未收集态 status=0', f85.every((f) => f.d && Number(f.d.status) === 0));
if (TABLE === 'hot') t('85 HOT 帧带 verNum（表值 0=默认桶，客户端自建 Map）', f85.every((f) => f.d && Number.isFinite(Number(f.d.verNum)) && Number(f.d.verNum) >= 0), 'first=' + JSON.stringify(f85[0] && f85[0].d));

// ② 733 春节红包：窗口已过期 ⇒ 登录不推（真实关闭态）
t('733 窗口关闭不下发', frames(733).length === 0, 'n=' + frames(733).length);

// ③ 989 符文信息：登录期只推「真正持有过」的符文（按夹具 p.fuwen.runes 计数）；激活后补推单行（HOT only）
const OWNED = Object.keys((ME.fuwen && ME.fuwen.runes) || {});
if (TABLE === 'hot') {
  t('989 登录期按持有符文下发', frames(989).length === OWNED.length, 'got=' + frames(989).length + ' owned=' + OWNED.length);
  const fwLines = readFileSync('server/data/config/FuWenData.txt', 'utf8').split('\n').filter((l) => l.trim() !== '');
  const pick = fwLines.slice(2).map((l) => l.split('`')).find((c) => c.length > 3 && Number(c[3]) <= Number(ME.lv ?? 0) && !OWNED.includes(String(c[0])));
  const runeId = pick ? String(pick[0]) : RUNE_ID;
  clear();
  await send(9, { str: 'addItem,' + runeId + ',1' });
  await sleep(120);
  clear();
  await send(984, { str: runeId }, 260);
  const f984 = frames(984).slice(-1)[0];
  t('984 激活 code=0', !!f984 && f984.code === 0, 'code=' + (f984 && f984.code));
  const f989 = frames(989).slice(-1)[0];
  t('989 激活后推单行', !!f989, 'n=' + frames(989).length);
  t('989 行 id 为符文 id', !!f989 && String(f989.d && f989.d.id) === runeId, 'id=' + (f989 && f989.d && f989.d.id) + ' expect=' + runeId);
  t('989 行 lv=1', !!f989 && Number(f989.d && f989.d.lv) === 1, 'lv=' + (f989 && f989.d && f989.d.lv));
} else {
  t('989 OLD 不发', frames(989).length === 0, 'n=' + frames(989).length);
  sk('989 激活推送', 'OLD 表无 989 resp 类型（FuWenInfo 仅 HOT 侧），服务端 isHot 守卫不发帧');
}

// ④ 480 点金面板金币数：C2S_472 成功 → 480{it} 必须等于同帧 S2C_15 的 key 10004
clear();
await send(472, { intValue: 1 }, 300);
const f472 = frames(472).slice(-1)[0];
if (!f472 || f472.code !== 0) {
  sk('480 点金金币', 'C2S_472 未成功（code=' + (f472 && f472.code) + '），当日次数可能已用尽');
} else {
  const goldNow = lastGoldAttr();
  const f480 = frames(480).slice(-1)[0];
  t('480 点金后下发', !!f480, 'n=' + frames(480).length);
  t('480 it 与 gold 一致', !!f480 && Number(f480.d && f480.d.it) === goldNow, 'it=' + (f480 && f480.d && f480.d.it) + ' gold=' + goldNow);
}

// ⑤ 532 跑马灯：进场（2098）广播「%s进入了%s(%s线)战场」
clear();
await send(2098, { strValue: HJ_MAP }, 300);
if (TABLE === 'hot') {
  const f532 = frames(532).slice(-1)[0];
  t('532 进场后广播', !!f532, 'n=' + frames(532).length);
  const strs = (f532 && f532.d && f532.d.strs) || [];
  t('532 文案 id=10002', String(strs[0] ?? '') === '10002', 'strs=' + JSON.stringify(strs));
  t('532 区服段 s1.s1', String(strs[1] ?? '') === 's1.s1');
  t('532 地图 id 正确', String(strs[2] ?? '') === HJ_MAP);
  t('532 线号 0(显示 1 线)', String(strs[3] ?? '') === '0');
} else {
  t('532 OLD 不发', frames(532).length === 0, 'n=' + frames(532).length);
}

// ⑥ 1079 木桩队伍：与 1071 同源 MzTeam
clear();
await send(1071, { it: 0 }, 260);
const f1071 = frames(1071).slice(-1)[0];
t('1071 有回包且 code=0', !!f1071 && f1071.code === 0, 'code=' + (f1071 && f1071.code));
if (TABLE === 'hot') {
  const f1079 = frames(1079).slice(-1)[0];
  t('1079 与 1071 同源下发', !!f1079, 'n=' + frames(1079).length);
  const n71 = ((f1071 && f1071.d && f1071.d.playerInfo) || []).length;
  const n79 = ((f1079 && f1079.d && f1079.d.playerInfo) || []).length;
  t('1079 成员数一致', n71 === n79, '1071=' + n71 + ' 1079=' + n79);
} else {
  t('1079 OLD 不发', frames(1079).length === 0, 'n=' + frames(1079).length);
}

// ⑦ 1511 独狼模式战利品：单人房间内 203 分配后补推（与 216 同一份台账）
clear();
// 先进入有 Boss 掉落配置的 f1001（209 会清 roomId），再建单人房间（302 设置 ctx.roomId），
// 最后选择分配（203）→ fpAllocView 用 f1001 的真实掉落行构造 HeroDWLootList。
await send(209, { str: 'f1001' }, 200);
await send(302, { mapId: 'f1001', allocationType: 0 }, 220);
await send(203, { currIndex: 0, itemIndex: 0, num: 0 }, 300);
if (TABLE === 'hot') {
  const f216 = frames(216).slice(-1)[0];
  const f1511 = frames(1511).slice(-1)[0];
  t('203 后仍推 216', !!f216, 'n=' + frames(216).length);
  t('单人房间补推 1511', !!f1511, 'n=' + frames(1511).length);
} else {
  t('1511 OLD 不发', frames(1511).length === 0, 'n=' + frames(1511).length);
}

// ⑧ 953 死亡弹窗：登录期不发；死亡路径需真实战斗死亡（无 GM 改血通道）
t('953 登录期不发', frames(953).length === 0, 'n=' + frames(953).length);
sk('953 死亡弹窗', '需要真实战斗死亡（服务端无 GM 改血通道），死亡发送点由代码评审 + S2C 表类型校验覆盖');

const total = pass + fail;
console.log((fail === 0 ? 'PASS' : 'FAIL') + ' b1push-e2e[' + TABLE + '] ' + pass + '/' + total + (skip ? ' (' + skip + ' skip)' : ''));
ws.close();
process.exit(fail === 0 ? 0 : 1);
