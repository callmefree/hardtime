// tools/check-bank.mjs - 第 78 轮 银行/仓库（551 存取 / 552 页列表 / 553 解锁 / 554 改名 / 555 清空）验证
// 用法：
//   TABLE=hot PORT=9103 node tools/check-bank.mjs
//   HOST=192.168.1.36 TABLE=hot PORT=9100 WORLD_FILE=/workspace/.tmp/bank78/world.json node tools/check-bank.mjs
// 语义来源：client-hot/BankDlg.ts + BankEditDlg.ts（线上 1.0.482 热更脚本）与 server/data/config/yinHangData.txt。
// 只读（不改源码/配置）：全部断言靠协议帧 + WORLD_FILE 落盘结果；开头做一次归一化（清页 + 复位第 0 页页名），可反复跑。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BT = String.fromCharCode(96); // 配置表列分隔符（反引号）

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const readWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const world0 = readWorld();
const p1 = world0.players.find((p) => p.accountId === 'test1');
const p2 = world0.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL bank (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

// 配置表：页容量 = bankLattice + addBankLattice[i]；页名/图标默认值取 yinHangData
const cfgRows = (name) => readFileSync('server/data/config/' + name, 'utf8').replace(/\r\n/g, '\n')
  .split('\n').filter((l) => l.trim()).slice(2).map((l) => l.split(BT));
const yhRows = cfgRows('yinHangData.txt');
const iconIds = new Set(cfgRows('yinHangIconData.txt').map((r) => String(r[0])));
const constMap = new Map(cfgRows('ConstantData.txt').map((r) => [r[0], r[1]]));
const LATTICE = Number(constMap.get('bankLattice') ?? 60);
const ADD = String(constMap.get('addBankLattice') ?? '').split(',').map((v) => Number(v) || 0);
const pageCap = (i) => LATTICE + (ADD[i] ?? 0);
const pageStart = (i) => { let s = 0; for (let k = 0; k < i; k++) s += pageCap(k); return s; };
const pageDefs = yhRows.map((r) => ({
  index: Number(r[4]), name: r[5], iconId: String(r[0]),
  costGold: Number(r[2]) === 0 ? Number(String(r[1]).split(',')[1] || 0) : 0,
  costItemId: Number(r[2]) === 1 ? String(r[1]).split(',')[0] : '',
  costItemCount: Number(r[2]) === 1 ? Number(String(r[1]).split(',')[1] || 0) : 0,
}));

// 551/553/555 没有 resp 类型（只回空 ack 帧），也要收下来才能断言 ack code=0
const WATCH = new Set([10, 20, 552, 554, 15, 551, 553, 555]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
// 554 只有 req 类型（服务端推 S2C_554 时 encodePush 回退请求类型），解码统一走 resp ?? req
const dec = (id, buf) => { const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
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
    let d = null; try { d = len > 6 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(340); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
const of = (c, id) => c.got.filter((f) => f.id === id);
const resps = (c, id) => of(c, id).filter((f) => f.uuid !== 0);
const pushes = (c, id) => of(c, id).filter((f) => f.uuid === 0);
// 40ms 步进有界轮询：固定 sleep 在验收负载下会丢帧（第 205 轮假红修复）
const waitF = async (c, id, pred = () => true, ms = 2500) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const hit = of(c, id).find(pred); if (hit) return hit; await sleep(40); }
  return null;
};
const waitAck = (c, id, ms = 2500) => waitF(c, id, (f) => f.uuid !== 0, ms);
const waitPush = (c, id, ms = 2500) => waitF(c, id, (f) => f.uuid === 0, ms);
// S2C_10 的 add/del/upt 展开成 {kind,tempId,uuid,bag,slot}
const moves = (c) => {
  const out = [];
  for (const f of pushes(c, 10)) {
    // r385 Batch 20I：银行存取/清空页的位移帧改发官服同形的 uptList（curr=出发、tar=到达）。
    //   统一成「fromBag/fromSlot（出发）+ bag/slot（到达）」两端都给的形状，断言只需换读法，判据不变。
    for (const it of f.d?.addList ?? []) out.push({ kind: 'add', tempId: it.tempId, uuid: it.uuid, fromBag: null, fromSlot: null, bag: Number(it.currIndexX), slot: Number(it.currIndexY) });
    for (const it of f.d?.delList ?? []) out.push({ kind: 'del', tempId: it.tempId, uuid: it.uuid, fromBag: Number(it.currIndexX), fromSlot: Number(it.currIndexY), bag: null, slot: null });
    for (const it of f.d?.uptList ?? []) out.push({ kind: 'upt', tempId: it.tempId, uuid: it.uuid, fromBag: Number(it.currIndexX), fromSlot: Number(it.currIndexY), bag: Number(it.tarIndexX ?? it.currIndexX), slot: Number(it.tarIndexY ?? it.currIndexY) });
  }
  return out;
};
const playerOf = (roleId) => readWorld().players.find((p) => p.id === roleId);
const me = () => playerOf(p1.id);
const itemCount = (p, tempId) => (p.items ?? []).filter((it) => it.tempId === tempId).reduce((s, it) => s + Number(it.count ?? 0), 0);
const canPay = (p, def) => (def.costGold > 0
  ? Number(p.gold ?? 0) >= def.costGold
  : (def.costItemId ? itemCount(p, def.costItemId) >= def.costItemCount : true));
// 552 页列表：必须「等到比调用前多一帧」再取，固定 sleep 在验收负载下会漏帧
// （第 220 轮假红：全量套件里 552 连读两次都是 0 页、单跑 39/39 全绿，根因就是这里没等待）
const pageListOf = async (c) => {
  const before = resps(c, 552).filter((f) => f.d).length;
  await c.send(552, null);
  const t0 = Date.now();
  while (Date.now() - t0 < 2500) {
    const r = resps(c, 552).filter((f) => f.d);
    if (r.length > before) return r[r.length - 1].d.list ?? [];
    await sleep(40);
  }
  return [];
};

const a = client(), b = client();
await Promise.all([a.opened, b.opened]);
if (a.netError() || b.netError()) { console.log('FAIL bank (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => { checks.push([n, !!v]); };

await login(a, 'test1', p1.id);
await login(b, 'test2', p2.id);
await sleep(400);
a.clear(); b.clear();

// ── step0 归一化：清空已解锁页 + 把第 0 页页名/图标复位成配置默认（多次复跑幂等）
const pages0 = await pageListOf(a);
for (const pg of pages0) await a.send(555, { it1: 6, it2: Number(pg.intValue) });
await a.send(554, { intValue: 0, strValue: pageDefs[0].name, strValue2: pageDefs[0].iconId });
await sleep(300);
a.clear(); b.clear();

// ── step1 552 页列表：页名/图标与 yinHangData 一致，图标必须能被客户端 filter 命中
const list = await pageListOf(a);
ck('552 -> 页数 >= 1', list.length >= 1);
ck('552 -> intValue 连续 0..n-1', list.every((x, i) => Number(x.intValue) === i));
ck('552 -> 第 0 页页名 = yinHangData.name(' + pageDefs[0].name + ')', !!list[0] && list[0].strValue === pageDefs[0].name);
ck('552 -> 第 0 页图标 id 命中 yinHangIconData', !!list[0] && iconIds.has(String(list[0].strValue2)));
ck('552 -> 所有页图标都在 yinHangIconData 里（防客户端 l.xuazId 崩）', list.every((x) => iconIds.has(String(x.strValue2))));
const unlockedBefore = list.length;

// ── step2 551 存入：背包 4 → 银行 6（全局格子序号）
const bag4 = (me().items ?? []).filter((it) => Number(it.bag ?? 0) === 4);
const dep = bag4[0];
ck('前置：test1 装备包里至少 1 件装备', !!dep);
a.clear(); b.clear();
await a.send(551, { id: dep.uuid, type: 1, tabIndex: 0 });
// F13①：固定 sleep 在验收负载下会漏帧（第 229 轮 f13-audit P0），改有界等回执 + 等位移帧
await waitAck(a, 551);
await waitPush(a, 10);
const m1 = moves(a);
ck('551 存入 -> S2C_10 位移帧从 bag4 出发', m1.some((m) => m.uuid === dep.uuid && m.fromBag === 4));
ck('551 存入 -> S2C_10 位移帧到达 bag6', m1.some((m) => m.uuid === dep.uuid && m.bag === 6));
ck('551 存入 -> ack code=0', resps(a, 551).every((f) => f.code === 0) && resps(a, 551).length === 1);
const addSlot = (m1.find((m) => m.uuid === dep.uuid && m.bag === 6) ?? {}).slot;
ck('551 存入 -> 落在第 0 页范围 [0,' + pageCap(0) + ')', Number.isFinite(addSlot) && addSlot >= pageStart(0) && addSlot < pageStart(0) + pageCap(0));
// 存档落盘可能晚于回执：按有界轮询等 bag 变 6（禁固定 sleep 后直读存档）
let banked = null;
// r301：1s debounce 落盘实测 ack 后 ~1.0-1.2s 才可见（store.ts markDirty→flush）。1.6s 上限太贴边，
// 放宽到 4s（仍是有界轮询）。注：acc-1203 那次 2 条红其实是**探针读错文件**（本探针认 WORLD_FILE，
// 传 WORLD 会读仓库里那份存档），不是时序。
for (let i = 0; i < 100; i++) {
  banked = (me().items ?? []).find((it) => it.uuid === dep.uuid);
  if (banked && Number(banked.bag) === 6) break;
  await sleep(40);
}
ck('551 存入 -> world.json 里 bag=6', !!banked && Number(banked.bag) === 6);
ck('551 存入 -> world.json 里 slot 为全局序号', !!banked && Number(banked.slot) === Number(addSlot));
ck('551 存入 -> B（别人）收不到 10/554', b.got.length === 0);

// ── step3 存入未解锁页被拒；取出不存在的 uuid 被拒
const lockedPage = unlockedBefore < pageDefs.length ? unlockedBefore : -1;
if (lockedPage >= 0 && bag4[1]) {
  a.clear();
  await a.send(551, { id: bag4[1].uuid, type: 1, tabIndex: lockedPage });
  await waitAck(a, 551);        // 先有界等回执确认动作已执行
  await sleep(250);            // 再给明确静默窗，之后「无位移帧」才是真断言
  ck('551 存入未解锁页 -> 无位移帧', moves(a).length === 0);
  const stillBag4 = (me().items ?? []).find((it) => it.uuid === bag4[1].uuid);
  ck('551 存入未解锁页 -> world.json 仍是 bag4', !!stillBag4 && Number(stillBag4.bag) === 4);
} else {
  ck('551 存入未解锁页 -> 跳过（已全解锁/无第二件装备）', lockedPage < 0);
}
a.clear();
await a.send(551, { id: 'no-such-uuid', type: 0, tabIndex: 0 });
await sleep(250);
ck('551 取出不存在的 uuid -> 无位移帧', moves(a).length === 0);

// ── step4 553 解锁下一页：够付 → 扣费 + 页列表 +1；不够付 → 拒绝且不扣费
let unlockedAfter = unlockedBefore;
if (lockedPage >= 0) {
  const def = pageDefs[lockedPage];
  const before = me();
  const goldBefore = Number(before.gold ?? 0);
  const itemBefore = def.costItemId ? itemCount(before, def.costItemId) : 0;
  const affordable = canPay(before, def);
  a.clear();
  await a.send(553, { intValue: lockedPage });
  const ack553 = resps(a, 553);
  ck('553 解锁 -> ack code=0', ack553.length === 1 && ack553[0].code === 0);
  await sleep(300);
  const after = me();
  if (affordable) {
    if (def.costGold > 0) {
      ck('553 解锁 -> 绑钻扣 ' + def.costGold + '（' + goldBefore + ' -> ' + Number(after.gold) + '）', Number(after.gold) === goldBefore - def.costGold);
    } else if (def.costItemId) {
      ck('553 解锁 -> 道具扣 ' + def.costItemId + 'x' + def.costItemCount + '（' + itemBefore + ' -> ' + itemCount(after, def.costItemId) + '）', itemCount(after, def.costItemId) === itemBefore - def.costItemCount);
    } else {
      ck('553 解锁 -> 本页免费（gold 不变）', Number(after.gold) === goldBefore);
    }
    const list2 = await pageListOf(a);
    unlockedAfter = list2.length;
    ck('553 解锁 -> 552 页数 ' + unlockedBefore + ' -> ' + unlockedAfter, list2.length === unlockedBefore + 1);
    ck('553 解锁 -> 新页页名 = ' + def.name, !!list2[lockedPage] && list2[lockedPage].strValue === def.name);
    ck('553 解锁 -> 新页图标命中 yinHangIconData', !!list2[lockedPage] && iconIds.has(String(list2[lockedPage].strValue2)));
  } else {
    ck('553 解锁 -> 费用不足被拒（页数不变、gold 不变）', Number(after.gold) === goldBefore && (await pageListOf(a)).length === unlockedBefore);
    unlockedAfter = unlockedBefore;
  }
} else {
  ck('553 解锁 -> 跳过（6 页已全解锁）', true);
}

// ── step5 553 越级解锁被拒（跳过未解锁的下一页直接请求更后面）
if (unlockedAfter < pageDefs.length - 1) {
  a.clear();
  const before = me();
  const goldBefore = Number(before.gold ?? 0);
  await a.send(553, { intValue: unlockedAfter + 1 });
  await sleep(300);
  ck('553 越级解锁 -> 拒绝（gold 不变）', Number(me().gold ?? 0) === goldBefore);
  ck('553 越级解锁 -> 页数不变', (await pageListOf(a)).length === unlockedAfter);
} else {
  ck('553 越级解锁 -> 跳过（剩余页不足）', true);
}

// ── step6 554 改名改图标：ack 0 + 推送 S2C_554{intValue:0} + 552 反映新名字
const newName = '第78轮金库';
const newIcon = [...iconIds][Math.min(2, iconIds.size - 1)];
a.clear();
await a.send(554, { intValue: 0, strValue: newName, strValue2: newIcon });
const ack554 = await waitAck(a, 554);
await waitPush(a, 554);
const push554 = pushes(a, 554);
ck('554 改名 -> ack code=0', !!ack554 && ack554.code === 0);
ck('554 改名 -> 收到推送 S2C_554{intValue:0}', push554.length >= 1 && Number(push554[push554.length - 1].d?.intValue) === 0);
const list4 = await pageListOf(a);
ck('554 改名 -> 552 第 0 页页名 = ' + newName, !!list4[0] && list4[0].strValue === newName);
ck('554 改名 -> 552 第 0 页图标 = ' + newIcon, !!list4[0] && String(list4[0].strValue2) === String(newIcon));
// P0-1 存盘改造（2026-11-29）：save() 改 markDirty+1s debounce 异步写，ack 时磁盘尚未更新。
// 按纪律 1 把落盘断言改成有界轮询（等回执 → 轮询存档字段），断言语义不变。
const me5Poll = async () => {
  const t0 = Date.now();
  for (;;) {
    const w = me();
    if (!!w.bank && !!w.bank.pages && !!w.bank.pages[0] && w.bank.pages[0].name === newName && String(w.bank.pages[0].iconId) === String(newIcon)) return w;
    if (Date.now() - t0 > 2500) return w;
    await sleep(40);
  }
};
const me5 = await me5Poll();
ck('554 改名 -> world.json 记住页名/图标', !!me5.bank && !!me5.bank.pages && !!me5.bank.pages[0] && me5.bank.pages[0].name === newName && String(me5.bank.pages[0].iconId) === String(newIcon));

// ── step7 554 非法入参被拒
a.clear();
await a.send(554, { intValue: 0, strValue: '非法图标', strValue2: '99999' });
await sleep(300);
ck('554 图标不在 yinHangIconData -> 拒绝（无推送）', pushes(a, 554).length === 0);
a.clear();
await a.send(554, { intValue: 0, strValue: '', strValue2: newIcon });
await sleep(300);
ck('554 空页名 -> 拒绝（无推送）', pushes(a, 554).length === 0);
if (unlockedAfter < pageDefs.length) {
  a.clear();
  await a.send(554, { intValue: unlockedAfter, strValue: '越级改名', strValue2: newIcon });
  await sleep(300);
  ck('554 未解锁页 -> 拒绝（无推送）', pushes(a, 554).length === 0);
} else {
  ck('554 未解锁页 -> 跳过（已全解锁）', true);
}
const list5 = await pageListOf(a);
ck('554 被拒后页名未被改写', !!list5[0] && list5[0].strValue === newName);

// ── step8 551 取出：银行 6 → 装备包 4
a.clear();
await a.send(551, { id: dep.uuid, type: 0, tabIndex: 0 });
await waitAck(a, 551);        // F13①：先有界等回执，再等位移帧（原 sleep(300) 在验收负载下会漏帧）
await waitPush(a, 10);
const m8 = moves(a);
ck('551 取出 -> S2C_10 位移帧从 bag6@' + addSlot + ' 出发', m8.some((m) => m.uuid === dep.uuid && m.fromBag === 6 && m.fromSlot === Number(addSlot)));
ck('551 取出 -> S2C_10 位移帧到达 bag4', m8.some((m) => m.uuid === dep.uuid && m.bag === 4));
let back = null;
for (let i = 0; i < 40; i++) {
  back = (me().items ?? []).find((it) => it.uuid === dep.uuid);
  if (back && Number(back.bag) === 4) break;
  await sleep(40);
}
ck('551 取出 -> world.json 回到 bag=4', !!back && Number(back.bag) === 4);

// ── step9 555 清空当前页：只搬走该页，位移帧成对出现
const bag4b = (me().items ?? []).filter((it) => Number(it.bag ?? 0) === 4);
const d1 = bag4b.find((it) => it.uuid !== dep.uuid) ?? bag4b[0];
const d2 = bag4b.find((it) => it.uuid !== d1.uuid);
a.clear();
await a.send(551, { id: d1.uuid, type: 1, tabIndex: 0 });
await waitAck(a, 551);
if (unlockedAfter >= 2 && d2) { await a.send(551, { id: d2.uuid, type: 1, tabIndex: 1 }); await waitAck(a, 551); }
// 等两件都真落进银行（有界轮询，取代固定 sleep 后直读存档）
let inBankBefore = [];
for (let i = 0; i < 50; i++) {
  inBankBefore = (me().items ?? []).filter((it) => Number(it.bag ?? 0) === 6);
  const need = unlockedAfter >= 2 && d2 ? 2 : 1;
  if (inBankBefore.some((it) => it.uuid === d1.uuid) && inBankBefore.length >= need) break;
  await sleep(40);
}
const inPage = (page) => inBankBefore.filter((it) => Number(it.slot ?? 0) >= pageStart(page) && Number(it.slot ?? 0) < pageStart(page) + pageCap(page));
const page0Items = inPage(0);
const page1Items = inPage(1);
a.clear();
await a.send(555, { it1: 6, it2: 0 });
await waitAck(a, 555);        // F13①：555 无 resp 类型，回执是空 code 帧
await waitPush(a, 10);
const m9 = moves(a);
ck('555 清空第 0 页 -> 每件道具都有 6->背包 的位移', page0Items.length > 0 && page0Items.every((it) => m9.some((m) => m.uuid === it.uuid && m.fromBag === 6 && m.bag === 4)));
let inBank8 = [];
for (let i = 0; i < 50; i++) {
  inBank8 = (me().items ?? []).filter((it) => Number(it.bag ?? 0) === 6);
  if (!inBank8.some((it) => Number(it.slot ?? 0) >= pageStart(0) && Number(it.slot ?? 0) < pageStart(0) + pageCap(0))) break;
  await sleep(40);
}
ck('555 清空第 0 页 -> 该页已空', inBank8.every((it) => Number(it.slot ?? 0) < pageStart(0) || Number(it.slot ?? 0) >= pageStart(0) + pageCap(0)));
if (unlockedAfter >= 2 && d2) {
  ck('555 清空第 0 页 -> 第 1 页道具不受影响', page1Items.length > 0 && page1Items.every((it) => inBank8.some((x) => x.uuid === it.uuid)));
  a.clear();
  await a.send(555, { it1: 6, it2: 1 });
  await waitAck(a, 555);
  for (let i = 0; i < 50; i++) {
    const left = (me().items ?? []).filter((it) => Number(it.bag ?? 0) === 6);
    if (!left.some((it) => Number(it.slot ?? 0) >= pageStart(1) && Number(it.slot ?? 0) < pageStart(1) + pageCap(1))) break;
    await sleep(40);
  }
  ck('555 清空第 1 页 -> 该页也清空', (me().items ?? []).filter((it) => Number(it.bag ?? 0) === 6).every((it) => Number(it.slot ?? 0) < pageStart(1) || Number(it.slot ?? 0) >= pageStart(1) + pageCap(1)));
} else {
  ck('555 清空第 0 页 -> 第 1 页检查跳过（仅 1 页）', unlockedAfter < 2);
}
a.clear();
await a.send(555, { it1: 6, it2: 0 });
await waitAck(a, 555);        // 先有界等回执确认执行
await sleep(250);            // 再给静默窗，之后「不发位移帧」才是真断言（避免假绿）
ck('555 重复清空空页 -> 不发位移帧', moves(a).length === 0);

// ── step10 跨连接静默 + 费用不足的确定性拒绝（test2 没钱）
ck('B（test2）全程无 S2C_10 / S2C_554', of(b, 10).length === 0 && of(b, 554).length === 0);
const bPages = await pageListOf(b);
const bOpen = bPages.length;
const bDef = pageDefs[bOpen];
if (bDef && !canPay(playerOf(p2.id), bDef)) {
  b.clear();
  await b.send(553, { intValue: bOpen });
  await waitAck(b, 553);
  ck('B 553 费用不足 -> 页数不变', (await pageListOf(b)).length === bOpen);
} else {
  ck('B 553 费用不足 -> 跳过（test2 付得起）', true);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log(pass + '/' + checks.length + ' ' + (pass === checks.length ? 'BANK_OK' : 'BANK_FAIL'));
a.ws.close(); b.ws.close();
process.exit(pass === checks.length ? 0 : 1);
