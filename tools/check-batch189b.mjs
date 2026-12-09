// tools/check-batch189b.mjs - 第 189 轮 Batch-B1：13 个 C2S 缺口号 + A2 的 46/72/86/90/113
// 用法：
//   node --experimental-strip-types tools/check-batch189b.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/world.json node tools/check-batch189b.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r189/world-old.json node tools/check-batch189b.mjs
// 覆盖：9 GM / 12 装备页签 / 29 改名 / 30 兑换码 / 40 反馈 / 56 装备锁 / 57 背包交换 /
//       72 强化总表 / 86 藏品属性 / 87 藏品卡片 / 89 分解预览 / 123 死亡快照 / 172 拍卖服 / 215 BOSS / 314 扫荡
//       + Batch-A2 的 46(登录空召唤物) / 113(可释放技能池) / 90(87 顺带推卡数量)
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT_DIR = new URL('../', import.meta.url).pathname;
const cfg = (n) => readFileSync(ROOT_DIR + 'server/data/config/' + n, 'utf8');
const tableRows = (n) => {
  const txt = cfg(n).replace(/\r/g, '').split('\n').filter((l) => l.length);
  const BT = String.fromCharCode(96); // 反引号：配置表分隔符
  const head = txt[0].split(BT);
  return txt.slice(2).map((l) => { const c = l.split(BT); const o = {}; head.forEach((h, i) => { o[h] = c[i]; }); return o; });
};

if (UNIT) {
  const G = await import('../server/src/modules/shared/misc/gmisc.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  // 123：damageInfo 必须有至少 1 行，否则客户端 showDieInfo 裸读 [length-1] 崩
  const snap = G.gmDeathSnapshot({ totalDamage: 1234, overDamage: 20, skillId: '10004', skillName: '怪物普攻', damageInfo: [{ time: '1', targetId: 'm1', hurtHPNum: 1234, targetName: '狼', curHp: 0, type: 0, attackResult: 1, skillId: '10004' }] });
  ck('123 快照原样输出 1 行 damageInfo', snap && snap.damageInfo.length === 1 && snap.damageInfo[0].targetId === 'm1');
  ck('123 totalDamage 保留', snap && snap.totalDamage === 1234 && snap.overDamage === 20);
  const emptySnap = G.gmDeathSnapshot({ totalDamage: 5, damageInfo: [] });
  ck('123 空 damageInfo 补 1 行占位（客户端不崩）', emptySnap && emptySnap.damageInfo.length === 1);
  ck('123 无快照返回 null（handler 回 -1）', G.gmDeathSnapshot(null) === null && G.gmDeathSnapshot(undefined) === null);
  // 89：uuid 换成 tempId 后聚合
  const dec1 = G.gmDecomposeItems({ items: [{ tempId: 'I0030001', count: 3 }, { tempId: 'I0030001', count: 4 }] });
  ck('89 同 tempId 数量累加', dec1.rows.length === 1 && dec1.rows[0].intValue === 7 && dec1.rows[0].strValue === 'I0030001');
  ck('89 空输入标记 empty', G.gmDecomposeItems({ items: [] }).empty === true);
  // 314：只认 f 开头的普通副本
  ck('314 f1001 合法', G.gmSweepCheck('f1001').ok === true);
  ck('314 S_f1001 分组行被拒', G.gmSweepCheck('S_f1001').ok === false);
  ck('314 空串被拒', G.gmSweepCheck('').ok === false);
  // 215：BOSS id 取 monsterId 末尾数字
  const boss = G.gmBossStatus(undefined, 'Xy1003101');
  ck('215 Xy1003101 命中且 id=1003101', boss.found && boss.id === 1003101);
  ck('215 未知 id 不命中', G.gmBossStatus(undefined, 'NOPE').found === false);
  // 56：锁请求校验
  ck('56 合法请求通过', G.gmLockToggleReq({ intValue: 0, intValue2: 1, strValue: 'u1' }).ok === true);
  ck('56 空 uuid 被拒', G.gmLockToggleReq({ intValue: 0, intValue2: 1, strValue: '' }).ok === false);
  // 29：改名
  ck('29 两字名通过', G.gmNameCheck('张三', []).ok === true);
  ck('29 单字名被拒', G.gmNameCheck('张', []).ok === false);
  ck('29 重名被拒', G.gmNameCheck('张三', ['张三']).ok === false);
  ck('29 type 只认 0/1', G.gmNameTypeValid(0) && G.gmNameTypeValid(1) && !G.gmNameTypeValid(2));
  // 12：装备页签 0..6
  ck('12 页签 0/4 合法、99 非法', G.gmEquipTabValid(0) && G.gmEquipTabValid(4) && !G.gmEquipTabValid(99));
  // 30：无码表恒失败
  ck('30 无码表列 → no_code_table', G.gmGiftCodeCheck('ABC').ok === false && G.gmGiftCodeCheck('ABC').reason === 'no_code_table');
  // 40：反馈长度
  ck('40 7 字以上通过', G.gmFeedbackCheck('  这是一个测试反馈  ').ok === true);
  ck('40 6 字以下被拒', G.gmFeedbackCheck('太短了').ok === false);
  // 57：两格交换
  const mv = G.gmMoveParse({ Id: 'u1', currIndexX: 0, currIndexY: 1, tarIndexX: 0, tarIndexY: 2 });
  ck('57 合法请求解析成功', mv.ok && mv.req.uuid === 'u1' && mv.req.to.y === 2);
  ck('57 同格被拒', G.gmMoveParse({ Id: 'u1', currIndexX: 0, currIndexY: 1, tarIndexX: 0, tarIndexY: 1 }).ok === false);
  ck('57 超 20 格被拒', G.gmMoveParse({ Id: 'u1', currIndexX: 0, currIndexY: 1, tarIndexX: 0, tarIndexY: 99 }).ok === false);
  const items = [{ uuid: 'u1', tempId: 'I1', count: 1, bag: 0, slot: 1 }, { uuid: 'u2', tempId: 'I2', count: 1, bag: 0, slot: 2 }];
  const ap = G.gmMoveApply(items, mv.req);
  ck('57 目标格有物品时互换', ap.moved && ap.items.find((x) => x.uuid === 'u1').slot === 2 && ap.items.find((x) => x.uuid === 'u2').slot === 1);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS batch189b-unit' : 'FAIL batch189b-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
if (!p1) { console.log('FAIL batch189b (missing test1 in ' + WORLD + ')'); process.exit(1); }
const WATCH = new Set([1, 3, 10, 20, 46, 56, 57, 72, 86, 87, 89, 90, 113, 123, 172, 215, 314, 9, 12, 29, 30, 40]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  // C2S_89 在服务端 msgmap 里没有 req 类型，但客户端实际用 DecomposeReq{items: repeated string} 发；
  // 探针按真实类型编码，服务端用 raw wire 解析兜底。
  if (id === 89) { const t = root.lookupType('DecomposeReq'); return Buffer.from(t.encode(t.fromObject({ items: (o?.items ?? []).map(String) })).finish()); }
  const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; } };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id)) return;
    let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const clear = () => { got.length = 0; };
  const close = () => { try { ws.close(); } catch {} };
  return { ws, send, clear, got, opened, netError: () => netError, waitLast, close };
}

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL batch189b (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const rejected = (id) => a.got.some((x) => x.code === -1 && (x.id === id || x.id === 20));

await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await sleep(600);

// Batch-A2：登录即推的 46（空召唤物）/ 113（可释放技能池）
// 46 的 resp 类型只有热更表有（旧表 AroundMonster 缺失）→ 旧表按空 ack 走，不发 46。
if (TABLE === 'hot') ck('A2 46 登录推空召唤物列表', a.got.some((x) => x.id === 46 && x.code === 0 && Array.isArray(x.d?.monsterMsgList ?? [])));
else ck('A2 OLD 不推 46（旧表无 AroundMonster resp）', !a.got.some((x) => x.id === 46));
ck('A2 113 登录推可释放技能池含 10004', a.got.some((x) => x.id === 113 && (x.d?.strs ?? []).includes('10004')));
a.clear();

// 9 GM 命令：恒 ack
await a.send(9, { str: 'addItem,I0030012,20' });
const f9 = await a.waitLast(9);
ck('9 GM 命令 ack code=0', f9?.code === 0);
a.clear();

// 12 装备页签
await a.send(12, { it: 0 });
const f12 = await a.waitLast(12);
ck('12 背包页签 ack code=0', f12?.code === 0);
a.clear();
await a.send(12, { it: 99 });
await a.waitLast(12);
ck('12 非法页签回 -1', rejected(12));
a.clear();

// 29 改名（成功 → 回滚，保证可重复执行）
const ORIG = String(p1.name ?? '');
const TMP = '改名测试甲';
await a.send(29, { strValue: TMP, intValue: 0 });
const f29 = await a.waitLast(29);
ck('29 合法改名 ack code=0', f29?.code === 0);
a.clear();
await a.send(29, { strValue: '甲', intValue: 0 });
await a.waitLast(29);
ck('29 单字名被拒 -1', rejected(29));
a.clear();
const again = client();
await again.opened;
await again.send(1, { accId: 'test1' });
await again.send(3, { str: p1.id });
await sleep(600);
const login3 = again.got.filter((x) => x.id === 3).pop();
ck('29 改名已落库（重新登录 S2C_3 名字 = .' + TMP + '）', String(login3?.d?.name ?? '') === '.' + TMP);
again.close();
await sleep(200);
await a.send(29, { strValue: ORIG, intValue: 0 });
const back = await a.waitLast(29);
ck('29 名字已回滚原名 ' + ORIG, back?.code === 0);
a.clear();

// 30 兑换码：无码表恒失败
await a.send(30, { str: 'ABC123' });
await a.waitLast(30);
ck('30 无码表恒回 -1（绝不假成功）', rejected(30));
a.clear();

// 40 反馈
await a.send(40, { intValue: 0, strValue: '  这是一个测试反馈内容  ' });
const f40 = await a.waitLast(40);
ck('40 反馈回显 code=0', f40?.code === 0);
ck('40 正文已 trim', String(f40?.d?.strValue ?? '') === '这是一个测试反馈内容' && Number(f40?.d?.intValue ?? -1) === 0);
a.clear();
await a.send(40, { intValue: 5, strValue: '类型越界但内容够长' });
await a.waitLast(40);
ck('40 非法类型回 -1', rejected(40));
a.clear();

// 56 装备锁：需要一件真实装备 uuid
const bag0 = (p1.items ?? []).filter((x) => (x.bag ?? 0) === 0 && Number.isInteger(x.slot));
const lockTarget = bag0[0];
if (lockTarget) {
  await a.send(56, { intValue: lockTarget.bag ?? 0, intValue2: lockTarget.slot, strValue: lockTarget.uuid });
  const f56 = await a.waitLast(56);
  const first = Number(f56?.d?.it ?? -1);
  ck('56 首次切换回 it=1', f56?.code === 0 && first === 1);
  a.clear();
  const after = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.id === p1.id)?.items?.find((x) => x.uuid === lockTarget.uuid);
  ck('56 锁状态已落库 lock=' + first, Number(after?.lock ?? -1) === first);
  await a.send(56, { intValue: lockTarget.bag ?? 0, intValue2: lockTarget.slot, strValue: lockTarget.uuid });
  const f56b = await a.waitLast(56);
  ck('56 再次切换回 it=0（可逆）', f56b?.code === 0 && Number(f56b?.d?.it ?? -1) === 0);
  a.clear();
} else { ck('56 fixture 缺少 bag0 物品', false); }

// 57 背包两格交换
const mover = bag0[0];
const usedSlots = new Set(bag0.map((x) => x.slot));
let freeSlot = -1;
for (let i = 0; i < 20; i++) if (!usedSlots.has(i)) { freeSlot = i; break; }
if (mover && freeSlot >= 0) {
  await a.send(57, { Id: mover.uuid, currIndexX: mover.bag ?? 0, currIndexY: mover.slot, tarIndexX: 0, tarIndexY: freeSlot });
  const f57 = await a.waitLast(57);
  const f10 = a.got.filter((x) => x.id === 10).pop();
  ck('57 交换回执 code=0 且指向目标格', f57?.code === 0 && Number(f57?.d?.currIndexY ?? -1) === freeSlot);
  // r385 Batch 20I：57 的位移帧改发 uptList（官服同形），条目仍在同一帧里，读 add+upt 两支。
  ck('57 推 S2C_10 位移帧', !!f10 && [...(f10.d?.addList ?? []), ...(f10.d?.uptList ?? [])].some((x) => x.uuid === mover.uuid));
  a.clear();
  await a.send(57, { Id: mover.uuid, currIndexX: 0, currIndexY: freeSlot, tarIndexX: 0, tarIndexY: mover.slot });
  await a.waitLast(57);
  a.clear();
} else if (bag0.length >= 2) {
  // 背包已满（多轮探针买战令商店/交任务累积）→ 退化为两件互换，同样覆盖 gmMoveApply 的互换路径且幂等。
  const m2 = bag0[1];
  await a.send(57, { Id: mover.uuid, currIndexX: 0, currIndexY: mover.slot, tarIndexX: 0, tarIndexY: m2.slot });
  const f57 = await a.waitLast(57);
  const f10 = a.got.filter((x) => x.id === 10).pop();
  ck('57 满背包两件互换回执 code=0 且指向对方格', f57?.code === 0 && Number(f57?.d?.currIndexY ?? -1) === m2.slot);
  ck('57 满背包互换仍推 S2C_10', !!f10 && (f10.d?.uptList ?? []).concat(f10.d?.addList ?? []).length >= 1);
  a.clear();
  await a.send(57, { Id: mover.uuid, currIndexX: 0, currIndexY: m2.slot, tarIndexX: 0, tarIndexY: mover.slot });
  await a.waitLast(57);
  a.clear();
} else { ck('57 fixture 缺少可用格位', false); }

// 72 强化等级总表
await a.send(72, null);
const f72 = await a.waitLast(72);
if (TABLE === 'hot') {
  const list = f72?.d?.list ?? [];
  ck('HOT 72 回 StrengVerList 非空', f72?.code === 0 && list.length >= 1);
  const inner = (list[0]?.list ?? []);
  ck('HOT 72 每个 verNum 同时有 type2/type3（客户端 strengthenMap 不判空）', inner.some((x) => x.type === 2) && inner.some((x) => x.type === 3));
  ck('HOT 72 zbStrengLvs 是 7x16 组', (inner[0]?.zbStrengLvs ?? []).length >= 1 && (inner[0]?.zbStrengLvs?.[0]?.lvs ?? []).length === 16);
} else {
  ck('OLD 72 无 resp 类型时回空 ack code=0', f72?.code === 0);
}
a.clear();

// 86 藏品属性
await a.send(86, { it: 0 });
const f86 = await a.waitLast(86);
// 旧表的 AttrStatisticsResp 没有 verNum 字段（coerce 会丢键）→ OLD 只断言 code=0。
if (TABLE === 'hot') ck('86 藏品属性 code=0 且带 verNum', f86?.code === 0 && Number(f86?.d?.verNum ?? -1) === 0);
else ck('86 藏品属性 OLD code=0', f86?.code === 0);
a.clear();

// 87 藏品卡片（HOT only）
await a.send(87, { str: '9', verNum: 0 });
const f87 = await a.waitLast(87);
if (TABLE === 'hot') {
  ck('HOT 87 卡片状态 code=0 且 id 为数字串', f87?.code === 0 && /^\d+$/.test(String(f87?.d?.id ?? '')));
  ck('HOT 87 num/status 均已下发', f87?.d?.num !== undefined && f87?.d?.status !== undefined);
} else {
  ck('OLD 87 无该号时回空 ack code=0', f87?.code === 0);
}
a.clear();

// 89 分解预览（HOT only）
await a.send(89, { items: bag0.slice(0, 2).map((x) => x.uuid) });
const f89 = await a.waitLast(89);
if (TABLE === 'hot') {
  const list = f89?.d?.list ?? [];
  ck('HOT 89 预览列表非空（客户端空列表会直接关窗）', f89?.code === 0 && list.length >= 1);
  ck('HOT 89 每行 strValue=tempId / intValue=数量', list.every((x) => !!x.strValue && Number(x.intValue) > 0));
} else {
  ck('OLD 89 无该号时回空 ack code=0', f89?.code === 0);
}
a.clear();
await a.send(89, { items: [] });
await a.waitLast(89);
if (TABLE === 'hot') ck('HOT 89 空输入回 -1', rejected(89));
a.clear();

// 123 死亡快照（HOT only；fixture 预置 lastDeath）
await a.send(123, null);
const f123 = await a.waitLast(123);
if (TABLE === 'hot') {
  if (p1.lastDeath) {
    ck('HOT 123 死亡快照 code=0', f123?.code === 0);
    ck('HOT 123 damageInfo >= 1 行（客户端裸读末行）', (f123?.d?.damageInfo ?? []).length >= 1);
    ck('HOT 123 totalDamage >= 1', Number(f123?.d?.totalDamage ?? 0) >= 1);
  } else {
    ck('HOT 123 无死亡快照回 -1', rejected(123));
  }
} else {
  ck('OLD 123 无该号时回空 ack code=0', f123?.code === 0);
}
a.clear();

// 172 拍卖服务器类型（HOT only）
await a.send(172, null);
const f172 = await a.waitLast(172);
if (TABLE === 'hot') {
  const strs = f172?.d?.strs ?? [];
  ck('HOT 172 strs 非空且形如 sN（空 strs 客户端必崩）', strs.length >= 1 && strs.every((s) => /^s\d+$/.test(String(s))));
} else {
  ck('OLD 172 无该号时回空 ack code=0', f172?.code === 0);
}
a.clear();

// 215 西游 BOSS 状态
const xy = tableRows('xiyoushuaxinData.txt');
const bossId = String(xy[0]?.monsterId ?? '');
await a.send(215, { str: bossId });
const f215 = await a.waitLast(215);
ck('215 命中 BOSS 回 it>0（' + bossId + '）', f215?.code === 0 && Number(f215?.d?.it ?? 0) > 0);
a.clear();
await a.send(215, { str: 'NOPE' });
await a.waitLast(215);
ck('215 未知 BOSS 回 -1', rejected(215));
a.clear();

// 314 副本扫荡
await a.send(314, { str: 'f1001' });
const f314 = await a.waitLast(314);
ck('314 f1001 ack code=0', f314?.code === 0);
a.clear();
await a.send(314, { str: 'S_f1001' });
await a.waitLast(314);
ck('314 分组行 S_f1001 回 -1', rejected(314));
a.clear();

a.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS batch189b-' + TABLE : 'FAIL batch189b-' + TABLE);
process.exit(pass === checks.length ? 0 : 1);
