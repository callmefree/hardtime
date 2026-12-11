// 第 287 轮（Slice 3 成长与物品闭环）：背包 / 穿脱 / 邮件领取 / 商店购买 的隔离服端到端探针。
//
// 为什么需要它：S3 的协议口径在官服抓包里几乎没有样本（152/154/155/156/222 全零帧），
// 所以只能用「客户端源码判据 + 服务端真实状态机」来定回归口径：
//   · 客户端背包只认 S2C_8 建行 + S2C_10 增量（ItemManager.initItemInfo / changeItemInfo），
//     changeItemInfo 的 addList 分支直接下标赋值，行不存在就 TypeError ⇒ 任何入包都必须有 S2C_10；
//   · 属性面板只消费 S2C_11（PlayerAttrChangeManager.updateAttr），客户端不本地重算 ⇒ 穿/脱都要推 11；
//   · 商店购买回包是 S2C_222 Int4StrMsg，成功后必须同时见到货币 S2C_11 与物品 S2C_10；
//   · 领取邮件是回调式（NetClient.onDealMessage 按 seq 派发），回包 seq 必须等于请求 seq。
// 用法：bash tools/run-s3-items-e2e.sh   或   PORT=9113 WORLD=/path/world.json node tools/check-s3-items.mjs
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import { allShop, purseOf, isVirtualItem } from '../server/src/modules/shared/shop/shop.ts';

const PORT = Number(process.env.PORT ?? 0);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const ACC = process.env.ACC ?? 'test1';
const MAIL1 = process.env.MAIL1 ?? 'm-s3-mail1';
const MAIL2 = process.env.MAIL2 ?? 'm-s3-mail2';
const MAIL3 = process.env.MAIL3 ?? 'm-s3-mail3';
const fails = [];
let pass = 0;
const ok = (name, cond, extra = '') => {
  if (cond) pass++; else fails.push(name);
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
// r301 P0-1 debounce：save() 改 markDirty + 1s 异步写。「ack 后裸 readWorld()」读到旧值。
// 有界轮询（40ms 步长 / ≤3000ms），超时返回最后快照让原断言照旧失败（bank 554 模板）。
const waitWorld = async (pred, timeoutMs = 3000) => {
  const t0 = Date.now();
  for (;;) {
    const w = readWorld();
    if (pred(w)) return w;
    if (Date.now() - t0 > timeoutMs) return w;
    await sleep(40);
  }
};
const findPlayer = (w, pid) => (w.players ?? []).find((p) => p.id === pid) ?? null;
const itemOf = (p, uuid) => (p.items ?? []).find((x) => String(x.uuid) === String(uuid)) ?? null;
const itemsOf = (p, tempId) => (p.items ?? []).filter((x) => x.tempId === tempId);
const countOf = (p, tempId) => itemsOf(p, tempId).reduce((s, x) => s + Number(x.count ?? 0), 0);

if (!PORT) { console.log('SKIP s3_items（未给 PORT；用 bash tools/run-s3-items-e2e.sh 起隔离服）'); process.exit(0); }

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o ?? {})).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

const w0 = readWorld();
const base = (w0.players ?? []).filter((p) => p.accountId === ACC).sort((x, y) => (y.items?.length ?? 0) - (x.items?.length ?? 0))[0] ?? null;
ok('前提：存档里有 accountId=' + ACC, !!base);
if (!base) { console.log('S3_ITEMS FAIL（无可用角色）'); process.exit(1); }
const PID = base.id;
const equipPool = (base.items ?? []).filter((x) => /^[EF]/.test(String(x.tempId)) && (x.bag ?? 0) === 4);
ok('前提：装备包里有可穿装备（夹具注入）', equipPool.length >= 1, 'n=' + equipPool.length);
if (!equipPool.length) { console.log('S3_ITEMS FAIL（装备夹具缺失，先跑 seed-s3-items.mjs）'); process.exit(1); }

function connect() {
  return new Promise((res) => {
    const ws = new WebSocket('ws://' + HOST + ':' + PORT);
    const inbox = [];
    let seq = 900;
    const api = { ws, inbox, send: null, waitFor: null, close: null };
    api.send = async (id, obj) => {
      const uuid = seq++;
      ws.send(frame(id, uuid, enc(id, obj)));
      await sleep(160);
      return uuid;
    };
    api.waitFor = async (id, timeout = 3000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        const hit = inbox.findIndex((x) => x.id === id);
        if (hit >= 0) {
          const f = inbox.splice(hit, 1)[0];
          return { ...f, data: f.body && f.body.length ? dec(id, f.body) : null };
        }
        await sleep(60);
      }
      // 超时没等到：把这段时间收到的消息号打出来，否则「没回包」永远查不出是慢、是丢、还是发错了号
      console.log('     [miss] msgId=' + id + ' inbox=' + JSON.stringify([...new Set(inbox.map((x) => x.id))]));
      return null;
    };
    api.close = () => new Promise((r) => { try { ws.close(); } catch { } setTimeout(r, 250); });
    ws.on('message', (raw) => {
      const b = Buffer.from(raw);
      const len = b.readInt32LE(0);
      const id = b.readUInt16LE(6);
      const uuid = b.readUInt16LE(8);
      const code = b.readInt32LE(10);
      if (!msgmap.resp[String(id)]) return;
      inbox.push({ id, uuid, code, body: len > 0 ? Buffer.from(b.subarray(14)) : null });
    });
    ws.on('error', () => { });
    ws.on('open', () => res(api));
    setTimeout(() => res(api), 4000);
  });
}

async function login(api) {
  await api.send(1, { accId: ACC });
  await sleep(260);
  await api.send(3, { str: PID });
  await sleep(1200);
  api.inbox.length = 0;
}

const api = await connect();
ok('连上隔离服 ' + HOST + ':' + PORT, api.ws.readyState === 1);
await login(api);

// ── A) 穿装备 C2S_52：S2C_10 坐标一致 + 必须补 S2C_11（本轮修复点）────────────
const targetBag = (Number(base.equipUse) === 2 || Number(base.equipUse) === 3)
  ? Number(base.equipUse)
  : ((base.items ?? []).some((x) => Number(x.bag) === 3) || !(base.items ?? []).some((x) => Number(x.bag) === 2) ? 3 : 2);
const e1 = equipPool[0];
api.inbox.length = 0;
await api.send(52, { uuid: e1.uuid, currIndexX: e1.bag ?? 4, currIndexY: e1.slot ?? 0, tarIndexX: 2, tarIndexY: 0 });
const f10 = await api.waitFor(10);
const f11 = await api.waitFor(11, 1500);
let w = await waitWorld((w) => { const pp = findPlayer(w, PID); const it = pp && itemOf(pp, e1.uuid); return !!it && Number(it.bag) === targetBag && Number(it.slot) === 0; }); let p = findPlayer(w, PID);
const s1 = itemOf(p, e1.uuid);
ok('52 穿装备有 S2C_10 回帧', !!f10, f10 ? 'code=' + f10.code : 'no frame');
ok('52 穿装备后存档在 body 装备位 (' + targetBag + ',0)', !!s1 && Number(s1.bag) === targetBag && Number(s1.slot) === 0, s1 ? 'bag=' + s1.bag + ' slot=' + s1.slot : 'missing');
// r390 Batch 20I：穿脱装备的 S2C_10 已改发官服同形的 uptList（curr=出发、tar=到达；addList/delList 空）。
// 判据不变（到达坐标必须等于存档坐标），只把「读哪个列表」换成 upt 优先、add 兜底。
const moveOf = (d, uuid) => {
  const up = ((d && d.uptList) || []).find((x) => String(x.uuid) === String(uuid));
  if (up) return { bag: Number(up.tarIndexX), slot: Number(up.tarIndexY), srcBag: Number(up.currIndexX), srcSlot: Number(up.currIndexY), hasTar: true };
  const ad = ((d && d.addList) || []).find((x) => String(x.uuid) === String(uuid));
  if (ad) return { bag: Number(ad.currIndexX), slot: Number(ad.currIndexY), srcBag: Number(ad.currIndexX), srcSlot: Number(ad.currIndexY), hasTar: ad.tarIndexX !== undefined };
  return null;
};
const a1 = moveOf(f10 && f10.data, e1.uuid);
ok('S2C_10 位移帧的装备到达坐标 == 存档坐标', !!a1 && a1.bag === Number(s1?.bag) && a1.slot === Number(s1?.slot), a1 ? a1.bag + '#' + a1.slot : 'no entry');
ok('S2C_10 位移条目带 tar 且出发坐标是请求的装备包格', !!a1 && a1.hasTar && a1.srcBag === Number(e1.bag ?? 4) && a1.srcSlot === Number(e1.slot ?? 0), a1 ? 'src=' + a1.srcBag + '#' + a1.srcSlot : 'no entry');
ok('穿装备后推到 S2C_11 属性帧（客户端只认 11）', !!f11 && Array.isArray(f11.data?.attrs) && f11.data.attrs.length > 0, f11 ? 'attrs=' + f11.data?.attrs?.length : 'no frame');

// ── B) 脱装备 C2S_51：S2C_10 + 必须补 S2C_11（本轮修复点）────────────────────
api.inbox.length = 0;
await api.send(51, { uuid: e1.uuid, currIndexX: targetBag, currIndexY: 0 });
const g10 = await api.waitFor(10);
const g11 = await api.waitFor(11, 1500);
w = await waitWorld((w) => { const pp = findPlayer(w, PID); const it = pp && itemOf(pp, e1.uuid); return !!it && Number(it.bag) === 4 && Number.isInteger(it.slot) && it.slot >= 0; }); p = findPlayer(w, PID);
const s2 = itemOf(p, e1.uuid);
ok('51 脱装备有 S2C_10 回帧', !!g10, g10 ? 'code=' + g10.code : 'no frame');
ok('51 脱装备后回到装备包（bag=4 且 slot>=0）', !!s2 && Number(s2.bag) === 4 && Number.isInteger(s2.slot) && s2.slot >= 0, s2 ? 'bag=' + s2.bag + ' slot=' + s2.slot : 'missing');
const a2 = moveOf(g10 && g10.data, e1.uuid);
ok('脱装备帧到达坐标 == 存档坐标', !!a2 && a2.bag === Number(s2?.bag) && a2.slot === Number(s2?.slot), a2 ? a2.bag + '#' + a2.slot : 'no entry');
ok('脱装备后也推 S2C_11（P1：原来只有穿上推、脱下不推）', !!g11 && Array.isArray(g11.data?.attrs) && g11.data.attrs.length > 0, g11 ? 'attrs=' + g11.data?.attrs?.length : 'no frame');

// ── C) 邮件列表 / 领取：列表 -> 单领 S2C_10 -> 幂等 -> 装备附件进装备包 ──────
api.inbox.length = 0;
await api.send(151, { it: 1 });
const m151 = await api.waitFor(151);
const mailList = (m151 && m151.data && m151.data.list) || [];
ok('151 邮件列表返回 ≥3 封夹具邮件', mailList.length >= 3, 'n=' + mailList.length);
const attachMail = mailList.find((m) => String(m.id) === MAIL1) ?? null;
ok('夹具邮件 ' + MAIL1 + ' 带附件（isHaveAttach=1）', !!attachMail && Number(attachMail.isHaveAttach) === 1, attachMail ? 'isHaveAttach=' + attachMail.isHaveAttach : 'missing');

w = readWorld(); p = findPlayer(w, PID);
const beforeMail = countOf(p, 'I0110107');
api.inbox.length = 0;
const seq152 = await api.send(152, { strValue: MAIL1 });
const m152 = await api.waitFor(152);
const m10a = await api.waitFor(10, 1500);
w = await waitWorld((w) => countOf(findPlayer(w, PID), 'I0110107') === beforeMail + 2); p = findPlayer(w, PID);
ok('152 单领回 ItemsResp', !!m152 && Array.isArray(m152.data?.items), m152 ? 'items=' + (m152.data?.items?.length ?? 0) : 'no frame');
ok('152 回包 seq == 请求 seq（回调式协议必须回显）', !!m152 && Number(m152.uuid) === Number(seq152), m152 ? 'req=' + seq152 + ' resp=' + m152.uuid : 'no frame');
ok('152 领取后背包 S2C_10 增量存在（P1：原来只回 ItemsResp，背包行不刷新）', !!m10a && ((m10a.data?.addList) || []).some((x) => x.tempId === 'I0110107'), m10a ? 'addList=' + JSON.stringify((m10a.data?.addList || []).map((x) => [x.tempId, x.count])) : 'no frame');
ok('152 领取后存档道具数量 +2', countOf(p, 'I0110107') === beforeMail + 2, 'before=' + beforeMail + ' after=' + countOf(p, 'I0110107'));
const addCoord = ((m10a?.data?.addList) || []).find((x) => x.tempId === 'I0110107') ?? null;
ok('S2C_10 新道具坐标 tar == curr', !!addCoord && Number(addCoord.tarIndexX) === Number(addCoord.currIndexX) && Number(addCoord.tarIndexY) === Number(addCoord.currIndexY));

api.inbox.length = 0;
await api.send(152, { strValue: MAIL1 });
const m152b = await api.waitFor(152);
w = await waitWorld((w) => countOf(findPlayer(w, PID), 'I0110107') === beforeMail + 2); p = findPlayer(w, PID);
// 回包是 ItemsResp，空 items 会被 protobuf 省略（decode 后字段不存在），所以按「长度为 0」而不是「等于 -1」判
ok('152 重复领取幂等（第二次 items 为空、数量不变）', !!m152b && (m152b.data?.items?.length ?? 0) === 0 && countOf(p, 'I0110107') === beforeMail + 2, 'items=' + (m152b?.data?.items?.length ?? 0) + ' count=' + countOf(p, 'I0110107'));

api.inbox.length = 0;
await api.send(152, { strValue: MAIL2 });
const m152e = await api.waitFor(152);
const m10e = await api.waitFor(10, 1500);
w = readWorld(); p = findPlayer(w, PID);
const mailEquipTemp = String((m152e?.data?.items?.[0]?.tempId) ?? '');
const landed = (p.items ?? []).filter((x) => x.tempId === mailEquipTemp && Number(x.bag) === 4);
ok('装备附件落进装备包（bag=4，P1：原来塞 0 号包导致两个页签都不显示）', landed.length >= 1, 'tempId=' + mailEquipTemp + ' bag4=' + landed.length);
const addE = ((m10e?.data?.addList) || []).find((x) => x.tempId === mailEquipTemp) ?? null;
ok('装备附件同样推 S2C_10 且坐标为 4#slot', !!addE && Number(addE.currIndexX) === 4, addE ? addE.currIndexX + '#' + addE.currIndexY : 'no frame');

api.inbox.length = 0;
await api.send(154, { it: 1 });
const m154 = await api.waitFor(154);
const m10c = await api.waitFor(10, 1500);
w = readWorld(); p = findPlayer(w, PID);
ok('154 一键领取回 ItemsResp', !!m154 && Array.isArray(m154.data?.items));
ok('154 一键领取同样推背包 S2C_10（本轮修复点）', !!m10c && ((m10c.data?.addList) || []).length >= 1, m10c ? 'addList=' + ((m10c.data?.addList) || []).length : 'no frame');

// ── D) 商店：221 限额列表 -> 222 购买成功（S2C_222 + 货币 11 + 物品 10）──────
w = readWorld(); p = findPlayer(w, PID);
const moneyBefore = Number(p.money ?? 0), goldBefore = Number(p.gold ?? 0);
const purseVal = (pur) => (pur === 'gold' ? goldBefore : moneyBefore);
const cand = allShop().filter((r) => {
  const pur = purseOf(r.moneyType);
  if (!pur || isVirtualItem(r.itemId)) return false;
  if (r.personLimit === 0) return false;
  return r.price > 0 && r.price <= purseVal(pur);
}).sort((a, b) => a.price - b.price)[0] ?? null;
ok('表里存在可买的实物商品（价格 <= 持有货币）', !!cand, cand ? cand.shopId + ' ' + cand.itemName + ' price=' + cand.price : 'none');
api.inbox.length = 0;
await api.send(221, null);
const m221 = await api.waitFor(221);
ok('221 返回限额列表', !!m221 && Array.isArray(m221.data?.limitlist) && m221.data.limitlist.length > 0, m221 ? 'n=' + (m221.data?.limitlist?.length ?? 0) : 'no frame');

if (cand) {
  const stockBefore = countOf(p, cand.itemId);
  api.inbox.length = 0;
  await api.send(222, { key: cand.shopId, value: 1 });
  const m222 = await api.waitFor(222);
  const c15 = await api.waitFor(15, 1500) ?? await api.waitFor(11, 500);
  const c10 = await api.waitFor(10, 1500);
  const boughtCountOf = (pp, sid) => {
    const v = pp.shopBought?.[sid];
    return typeof v === 'number' ? v : Number(v?.life ?? v?.day ?? 0);
  };
  const purseW = purseOf(cand.moneyType);
  w = await waitWorld((w) => {
    const pp = findPlayer(w, PID);
    const val = purseW === 'gold' ? Number(pp.gold ?? 0) : Number(pp.money ?? 0);
    const base = purseW === 'gold' ? goldBefore : moneyBefore;
    return val === base - cand.price && countOf(pp, cand.itemId) === stockBefore + (cand.itemCount || 1) && boughtCountOf(pp, cand.shopId) >= 1;
  }); p = findPlayer(w, PID);
  const purse = purseOf(cand.moneyType);
  const after = purse === 'gold' ? Number(p.gold ?? 0) : Number(p.money ?? 0);
  const before = purse === 'gold' ? goldBefore : moneyBefore;
  ok('222 购买成功回 S2C_222 且 strValue == shopId', !!m222 && String(m222.data?.strValue ?? '') === cand.shopId, m222 ? 'strValue=' + m222.data?.strValue : 'no frame');
  ok('222 购买后货币 S2C_15/S2C_11 下发', !!c15 && ((c15.data?.attrs) || []).some((a) => Number(a.key) === 10001 || Number(a.key) === 10003));
  // 已有同种堆叠时服务端走 pushBag0 的「原地 count 累加」分支 ⇒ uptList 而不是 addList（两种都算背包已刷新）
  const shopAdd = ((c10?.data?.addList) || []).some((x) => x.tempId === cand.itemId);
  const shopUpt = ((c10?.data?.uptList) || []).some((x) => x.tempId === cand.itemId);
  ok('222 购买后物品 S2C_10 下发（addList 或 uptList）', !!c10 && (shopAdd || shopUpt), c10 ? 'addList=' + JSON.stringify((c10.data?.addList || []).map((x) => x.tempId)) + ' uptList=' + JSON.stringify((c10.data?.uptList || []).map((x) => x.tempId + 'x' + x.count)) : 'no frame');
  ok('存档货币扣减 == 单价', after === before - cand.price, 'before=' + before + ' after=' + after + ' price=' + cand.price);
  ok('存档商品入包数量 +' + (cand.itemCount || 1), countOf(p, cand.itemId) === stockBefore + (cand.itemCount || 1), 'before=' + stockBefore + ' after=' + countOf(p, cand.itemId));
  ok('存档限购计数 +1', boughtCountOf(p, cand.shopId) >= 1, 'bought=' + JSON.stringify(p.shopBought?.[cand.shopId]));
}

// 钱不够 / 超限购：必须零副作用
const poor = allShop().filter((r) => {
  const pur = purseOf(r.moneyType);
  return pur && !isVirtualItem(r.itemId) && r.price > purseVal(pur) + 1000000;
}).sort((a, b) => b.price - a.price)[0] ?? null;
if (poor) {
  w = readWorld(); p = findPlayer(w, PID);
  const mB = Number(p.money ?? 0), gB = Number(p.gold ?? 0), iB = countOf(p, poor.itemId);
  api.inbox.length = 0;
  await api.send(222, { key: poor.shopId, value: 1 });
  const e20 = await api.waitFor(20);
  const no222 = await api.waitFor(222, 500);
  w = readWorld(); p = findPlayer(w, PID);
  ok('钱不够：回 S2C_20 errorNum=-1', !!e20 && Number(e20.data?.errorNum) === -1, e20 ? 'errorNum=' + e20.data?.errorNum : 'no frame');
  ok('钱不够：不发 S2C_222', !no222);
  ok('钱不够：货币与背包零副作用', Number(p.money ?? 0) === mB && Number(p.gold ?? 0) === gB && countOf(p, poor.itemId) === iB);
}

// ── E) 断线重连一致性：重登后 S2C_8 里装备位 / 背包 / 邮件状态都在 ──────────
await api.close();
const api2 = await connect();
await login(api2);
api2.inbox.length = 0;
for (const weidu of [0, 4]) { await api2.send(8, { it: weidu }); await sleep(150); }
const bag0 = await api2.waitFor(8, 3000);
const bag4 = await api2.waitFor(8, 3000);
w = readWorld(); p = findPlayer(w, PID);
const bodyEq = (p.items ?? []).filter((x) => Number(x.bag) === 2 || Number(x.bag) === 3);
const bag0Items = (bag0?.data?.items) || [];
const bag4Items = (bag4?.data?.items) || [];
ok('重登后 S2C_8 有背包行（weidu 0）', !!bag0 && Number(bag0.data?.weidu) === 0, bag0 ? 'n=' + bag0Items.length : 'no frame');
ok('重登后 S2C_8 有装备包行（weidu 4）', !!bag4 && Number(bag4.data?.weidu) === 4, bag4 ? 'n=' + bag4Items.length : 'no frame');
ok('重登后领到的道具仍在背包（数量与存档一致）', bag0Items.some((x) => x.tempId === 'I0110107' && Number(x.count) === countOf(p, 'I0110107')), 'frame=' + JSON.stringify(bag0Items.filter((x) => x.tempId === 'I0110107').map((x) => x.count)) + ' save=' + countOf(p, 'I0110107'));
ok('重登后装备包里的装备在 S2C_8(weidu 4) 里', bag4Items.length >= 1, 'n=' + bag4Items.length);
api2.inbox.length = 0;
await api2.send(151, { it: 1 });
const m151b = await api2.waitFor(151);
const list2 = (m151b?.data?.list) || [];
ok('重登后邮件已领取状态保留（isHaveAttach=0）', list2.some((m) => String(m.id) === MAIL1 && Number(m.isHaveAttach) === 0), JSON.stringify(list2.filter((m) => String(m.id) === MAIL1).map((m) => m.isHaveAttach)));
await api2.close();

console.log((fails.length ? 'S3_ITEMS FAIL ' : 'S3_ITEMS OK ') + 'pass=' + pass + ' fail=' + fails.length + (fails.length ? ' :: ' + fails.join(' | ') : ''));
process.exit(fails.length ? 1 : 0);
