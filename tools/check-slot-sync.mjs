// 第 225 轮：背包格子号（slot）一致性探针 —— 防「更新帧把道具搬去 (0,0)」与「登录稠密下标错位」回归。
//
// 判据来源（client-hot/ItemManager.ts 反混淆原文）：
//   1) initItemInfo: itemsInfo[weidu] = new Array(getCountByIndexX(weidu))，只渲染 [0, cap)。
//   2) changeItemInfo 的 uptList 分支 null != o.tarIndexX 恒真（gamepb 把 tarIndexX 默认成 0），
//      所以不带 tar 的存量更新 = 移动到 (0,0)，并把原格置 null ⇒ 道具消失。
//   3) addList 直接赋值不去重（同 uuid 两坐标 = 双显示）；delList 直接清格不校验 uuid。
//
// 用法：
//   node tools/check-slot-sync.mjs                      # 离线单测 + 源码守卫 + 真实存档只读不变量
//   PORT=9100 WORLD=server/data/world.json node tools/check-slot-sync.mjs   # 追加 e2e（登录全量坐标 + 用道具增量帧）
//   SLOT_SYNC_E2E=0 node tools/check-slot-sync.mjs      # 强制跳过 e2e
import WebSocket from 'ws';
import { readFileSync, readdirSync } from 'node:fs';
import protobuf from 'protobufjs';
import { firstFreeSlot, slotViewOf, itemEntry, bagCap, effectiveBag } from '../server/src/core/bagslot.ts';
import { bankPages, pageCapacity } from '../server/src/modules/bag_equip/bank.ts';

const fails = [];
let pass = 0;
const ok = (name, cond, extra = '') => {
  if (cond) pass++; else fails.push(name);
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), 'got=' + JSON.stringify(a) + ' want=' + JSON.stringify(b));

// ---------------- A) bagslot 纯函数语义 ----------------
const itemsA = [{ bag: 0, slot: 0 }, { bag: 0, slot: 2 }, { bag: 1, slot: 0 }];
eq('firstFreeSlot 跳过已占位', firstFreeSlot(itemsA, 0), 1);
eq('firstFreeSlot 只看同背包', firstFreeSlot(itemsA, 1), 1);
eq('firstFreeSlot 空背包从 0 开始', firstFreeSlot([], 0), 0);
const full = Array.from({ length: bagCap(0) }, (_, i) => ({ bag: 0, slot: i }));
eq('firstFreeSlot 满背包续排到 cap', firstFreeSlot(full, 0), bagCap(0));
ok('bagCap 来自 ConstantData（pBag=560 / bagMax=320 / storage=240）', bagCap(0) === 560 && bagCap(4) === 320 && bagCap(1) === 240, JSON.stringify({ b0: bagCap(0), b1: bagCap(1), b4: bagCap(4) }));
// 银行格子号是跨页全局序号（bank.ts pageStart/pageCapacity）：容量必须取 Σ 各页，否则第 1 页起会被压回 0..59 撞格。
const bankTotal = bankPages().reduce((sum, _p, i) => sum + pageCapacity(i), 0);
ok('bagCap(6) = 银行跨页总容量（不是单页 bankLattice）', bagCap(6) === bankTotal && bagCap(6) >= 2 * 60, JSON.stringify({ cap6: bagCap(6), bankTotal, pages: bankPages().length }));
const bankView = slotViewOf([{ bag: 6, slot: 0 }, { bag: 6, slot: 60 }, { bag: 6, slot: 119 }], 6);
ok('slotViewOf 保留银行跨页全局序号（60/119 不压回 0..59）', bankView.join(',') === '0,60,119', JSON.stringify(bankView));
const view = slotViewOf([{ bag: 0, slot: 5 }, { bag: 0, slot: 5 }, { bag: 0, slot: 9999 }], 0);
ok('slotViewOf 坐标在容量内唯一', new Set(view.filter((y) => y < bagCap(0))).size === view.filter((y) => y < bagCap(0)).length, JSON.stringify(view));
ok('slotViewOf 保留合法真实 slot', view[0] === 5, JSON.stringify(view));
ok('slotViewOf 件数守恒', view.length === 3);
const overflowView = slotViewOf([...full, { bag: 0, slot: 3 }], 0);
ok('slotViewOf 越界件不覆盖可见格', overflowView[bagCap(0)] >= bagCap(0), String(overflowView[bagCap(0)]));
const e1 = itemEntry({ bag: 4, slot: 17, tempId: 'E1', uuid: 'u1', count: 3 });
ok('itemEntry tar 等于 curr', e1.tarIndexX === 4 && e1.tarIndexY === 17 && e1.currIndexX === 4 && e1.currIndexY === 17, JSON.stringify(e1));
const e2 = itemEntry({ bag: 0, slot: 9, tempId: 'I1', uuid: 'u2', count: 7 }, { isBind: 1 });
ok('itemEntry patch 不改坐标也不丢 count', e2.count === 7 && e2.isBind === 1 && e2.tarIndexY === 9, JSON.stringify(e2));
// 第244轮：食物(packageType=5)下发维度归一 —— 烟熏狼肉详情数量/使用/自动进食修复。
ok('effectiveBag 食物 I0050001 归一到 5', effectiveBag({ bag: 0, tempId: 'I0050001' }) === 5);
ok('effectiveBag 非食物保持存档 bag', effectiveBag({ bag: 0, tempId: 'I0020001' }) === 0 && effectiveBag({ bag: 4, tempId: 'E001' }) === 4);
ok('itemEntry 食物 currIndexX=5', itemEntry({ bag: 0, slot: 18, tempId: 'I0050001', uuid: 'u5', count: 10 }).currIndexX === 5);

// ---------------- B) 源码守卫（防再写回稠密下标 / 少带 tar） ----------------
const SRC = 'server/src/';
// r324 S1：handler 已按模块搬到 server/src/modules/，源码守卫必须把模块一并扫描，
// 否则「C2S_51/52 走 firstFreeSlot(4)」「登录走 slotViewOf」这类断言会因为代码搬走而假红。
// r330 Batch 6A：模块已目录化（modules/<域>/index.ts + 同域逻辑文件），平铺扫描会静默失明，
// 改为递归遍历 server/src（口径与 tools/lib/server-src.mjs 一致）。
const files = [];
(function walk(dir, rel) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(dir + e.name + '/', r);
    else if (e.name.endsWith('.ts')) files.push(r);
  }
})(SRC, '');
files.sort();
const text = new Map(files.map((f) => [f, readFileSync(SRC + f, 'utf8')]));
const idx = [...text.values()].join('\n');
const forbidden = [
  ['const slot = p.items.length', 'p.items.length 当 bag0 格子号'],
  ['const slot = p.items.filter(', 'filter().length 当格子号'],
  ['slot = p.items.length - 1', 'p.items.length-1 当格子号'],
  ['currIndexY: p.items.filter(', '稠密 indexOf 当 currIndexY'],
];
for (const [needle, why] of forbidden) {
  const hit = files.filter((f) => (text.get(f) ?? '').includes(needle));
  ok('源码守卫：禁止 ' + why + '（' + needle + '）', hit.length === 0, hit.join(','));
}
ok('源码守卫：登录全量走 slotViewOf', idx.includes('slotViewOf(bagItems, it)'));
// 第 225 轮 P0 回归守卫：脱装备/换装必须显式分配装备包空位，不能硬编码 slot=0。
ok('源码守卫：C2S_51 脱装备走 firstFreeSlot(4)', idx.includes('firstFreeSlot(p.items.filter((x) => x !== it), 4)'));
// r317：C2S_52 的 addList 改走 bagItemInfoOf（回包要带实例属性 itemLv/zhanli/mainAttr…），
// 于是「同一坐标」不再表现为字面量 currIndexY/tarIndexX，而表现为 bagItemInfoOf(occupied, 4, occupiedSlot, …)
// —— 语义要求不变：空位由 firstFreeSlot 分配，且下发的 bag/slot 就是那个空位。
const PUTON_SLOT_LITERAL = 'currIndexY: occupiedSlot, tarIndexX: 4, tarIndexY: occupiedSlot';
const PUTON_SLOT_HELPER = 'bagItemInfoOf(occupied, 4, occupiedSlot';
ok('源码守卫：C2S_52 换下的装备分配空位并下发同一坐标',
  idx.includes('firstFreeSlot(p.items.filter((x) => x !== occupied), 4)')
  && (idx.includes(PUTON_SLOT_LITERAL) || idx.includes(PUTON_SLOT_HELPER)));
ok('源码守卫：禁止把装备包格子写死成 4#0', idx.indexOf('it.slot = 0;') < 0);

// uptList 每条都必须带 tar（空数组除外）
const uptBad = [];
for (const f of files) {
  const ls = (text.get(f) ?? '').split('\n');
  ls.forEach((line, i) => {
    if (!line.includes('uptList')) return;
    const isProducer = line.includes('uptList.push({') || /uptList: \[\{/.test(line);
    if (!isProducer) return;
    const multi = line.includes('uptList.push({') ? line : line;
    if (!multi.includes('tarIndexX')) uptBad.push(f + ':' + (i + 1));
  });
}
ok('源码守卫：uptList 产出点全部带 tarIndexX', uptBad.length === 0, uptBad.join(','));

// ---------------- C) 真实存档只读不变量 ----------------
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
let bagsChecked = 0; let displaced = 0; let overCap = 0;
for (const p of world.players ?? []) {
  const byBag = new Map();
  for (const it of p.items ?? []) {
    const b = it.bag ?? 0;
    if (!byBag.has(b)) byBag.set(b, []);
    byBag.get(b).push(it);
  }
  for (const [bag, list] of byBag) {
    const cap = bagCap(bag);
    const view = slotViewOf(list, bag);
    bagsChecked++;
    const inCap = view.filter((y) => y < cap);
    if (inCap.length !== Math.min(list.length, cap)) ok('存档视图容量内件数 = min(件数, cap) bag=' + bag + ' player=' + p.id, false, inCap.length + ' vs ' + Math.min(list.length, cap));
    else pass++;
    if (new Set(view).size !== view.length) ok('存档视图坐标全局唯一 bag=' + bag + ' player=' + p.id, false);
    else pass++;
    for (let i = 0; i < list.length; i++) {
      const s = list[i].slot;
      if (typeof s === 'number' && s >= 0 && s < cap && view[i] !== s) displaced++;
    }
    if (list.length > cap) overCap += list.length - cap;
  }
}
ok('存档：至少检查了一个背包', bagsChecked > 0, 'bags=' + bagsChecked);
console.log('INFO 存档 displaced=' + displaced + ' overCap=' + overCap + '（displaced>0 说明存档里有 slot 冲突，需 SAVEFIX=1 启动自愈；overCap 是件数超容量的硬约束，不可凭空虚删）');

// ---------------- D) e2e：登录全量坐标 + 用道具增量帧 ----------------
const E2E = process.env.SLOT_SYNC_E2E !== '0';
const PORT = Number(process.env.PORT ?? 9100);
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (E2E) {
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
    return t.toObject(t.decode(buf), { longs: Number, defaults: false });
  };
  // 存档里可能有多个 accountId=test1 的角色（当前是两个），find() 取到哪个取决于数组顺序；
  // 取件数最多的那个，保证 e2e 一定有可用道具（slotsync-review P1-5）。
  const test1s = (world.players ?? []).filter((p) => p.accountId === 'test1');
  const p1 = test1s.slice().sort((x, y) => (y.items?.length ?? 0) - (x.items?.length ?? 0))[0];
  ok('e2e 前提：存档里有 test1', !!p1 && (p1.items?.length ?? 0) > 0, JSON.stringify(test1s.map((p) => [p.id, p.items?.length ?? 0])));
  if (p1) {
    const ws = new WebSocket('ws://127.0.0.1:' + PORT);
    const inbox = [];
    let seq = 900;
    let connected = false;
    ws.on('message', (raw) => {
      const b = Buffer.from(raw);
      const id = b.readUInt16LE(6);
      const len = b.readInt32LE(0);
      const code = b.readInt32LE(10);
      if (!msgmap.resp[String(id)]) return;
      inbox.push({ id, code, body: len > 0 ? Buffer.from(b.subarray(14)) : null });
    });
    ws.on('error', () => {});
    await new Promise((res) => { const t = setTimeout(res, 3000); ws.on('open', () => { connected = true; clearTimeout(t); res(); }); ws.on('error', () => { clearTimeout(t); res(); }); });
    if (!connected) {
      console.log('SKIP e2e（连不上 127.0.0.1:' + PORT + '，只跑离线部分）');
    } else {
      const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(120); };
      const wait = async (id, ms = 3000) => {
        const t0 = Date.now();
        while (Date.now() - t0 < ms) {
          const i = inbox.findIndex((x) => x.id === id);
          if (i >= 0) return inbox.splice(i, 1)[0];
          await sleep(40);
        }
        return null;
      };
      await send(1, { accId: 'test1' });
      await send(3, { str: p1.id });
      await sleep(1200);
      inbox.length = 0;
      // 盘上口径必须现读：模块加载时的 world 可能是几秒前的快照（slotsync-review P1-5）。
      const freshWorld = JSON.parse(readFileSync(WORLD, 'utf8'));
      const diskPlayer = (freshWorld.players ?? []).find((p) => p.id === p1.id) ?? p1;
      const diskBags = new Map();
      for (const it of diskPlayer.items ?? []) {
        const b = effectiveBag(it); // 第244轮：食物(packageType=5)按 weidu=5 分组，与服务端 S2C_8 一致
        if (!diskBags.has(b)) diskBags.set(b, []);
        diskBags.get(b).push(it);
      }
      const loginCoord = new Map();
      let sawBag0 = false;
      for (const bag of [0, 1, 4, 5, 7, 8]) {
        await send(8, { it: bag });
        const resp = await wait(8);
        const d = resp && resp.body && resp.body.length ? dec(8, resp.body) : null;
        const got = (d && d.items) || [];
        const disk = diskBags.get(bag) ?? [];
        if (bag === 0) sawBag0 = got.length > 0;
        const cap = bagCap(bag);
        const coords = got.map((x) => Number(x.currIndexY ?? -1));
        ok('e2e S2C_8 bag=' + bag + ' 件数 = 存档件数', got.length === disk.length, got.length + ' vs ' + disk.length);
        ok('e2e S2C_8 bag=' + bag + ' 坐标唯一', new Set(coords).size === coords.length, JSON.stringify(coords.slice(0, 12)));
        if (bag === 5) {
          // 第244轮：食物沿存档原始 slot（存 bag=0 cap560），且与 S2C_10 增量同源。
          let mism = 0;
          for (let i = 0; i < Math.min(got.length, disk.length); i++) {
            const y = Number(got[i]?.currIndexY);
            if (y !== Number((disk[i] ?? {}).slot ?? 0)) mism++;
            else loginCoord.set(got[i]?.uuid, y);
          }
          ok('e2e S2C_8 bag=5 食物坐标=存档原始 slot', mism === 0, 'mismatch=' + mism);
          const inFood = got.filter((x) => Number(x.currIndexX) === 5).length;
          ok('e2e S2C_8 bag=5 食物 currIndexX 全为5', inFood === got.length && got.length > 0, inFood + '/' + got.length);
        } else {
          const inCap = coords.filter((y) => y >= 0 && y < cap).length;
          ok('e2e S2C_8 bag=' + bag + ' 容量内件数 = min(件数, cap)', inCap === Math.min(got.length, cap), inCap + ' vs ' + Math.min(got.length, cap));
          const expect = slotViewOf(disk, bag);
          let mism = 0;
          for (let i = 0; i < Math.min(got.length, expect.length); i++) {
            const y = Number(got[i]?.currIndexY);
            if (y !== expect[i]) mism++;
            else loginCoord.set(got[i]?.uuid, y);
          }
          ok('e2e S2C_8 bag=' + bag + ' 坐标 = slotViewOf(存档)（含冲突件搬位）', mism === 0 && got.length === expect.length, 'mismatch=' + mism + ' got=' + got.length + ' expect=' + expect.length);
        }
      }
      ok('e2e 登录后 bag0 非空', sawBag0);
      // 用道具：C2S_6 扣 1 个 → S2C_10 的 uptList 必须 tar==curr 且坐标 == 登录格位
      const candidates = (p1.items ?? []).filter((it) => effectiveBag(it) === 0 && Number(it.count) >= 2 && loginCoord.has(it.uuid)).slice(0, 8);
      let verified = false;
      for (const cand of candidates) {
        inbox.length = 0;
        await send(6, { tid: cand.tempId, uuid: cand.uuid, count: 1 });
        const t0 = Date.now();
        while (Date.now() - t0 < 2500 && !verified) {
          const i = inbox.findIndex((x) => x.id === 10);
          if (i >= 0) {
            const f = inbox.splice(i, 1)[0];
            const d = f.body ? dec(10, f.body) : null;
            const upt = (d && d.uptList) || [];
            const hit = upt.find((u) => String(u.uuid) === String(cand.uuid));
            if (hit) {
              ok('e2e 用道具后 uptList 带 tar', hit.tarIndexX !== undefined && hit.tarIndexY !== undefined, JSON.stringify(hit));
              ok('e2e uptList tar == curr（不搬到别处）', Number(hit.tarIndexX) === Number(hit.currIndexX) && Number(hit.tarIndexY) === Number(hit.currIndexY), JSON.stringify({ c: [hit.currIndexX, hit.currIndexY], t: [hit.tarIndexX, hit.tarIndexY] }));
              ok('e2e uptList 坐标 == 登录格位', Number(hit.currIndexX) === effectiveBag(cand) && Number(hit.currIndexY) === loginCoord.get(cand.uuid), 'got=' + [hit.currIndexX, hit.currIndexY] + ' want=' + [effectiveBag(cand), loginCoord.get(cand.uuid)]);
              ok('e2e uptList count 只减 1', Number(hit.count) === Number(cand.count) - 1, 'got=' + hit.count + ' want=' + (Number(cand.count) - 1));
              verified = true;
            }
          }
          await sleep(40);
        }
        if (verified) break;
      }
      ok('e2e 找到可用道具并验证增量帧', verified);
      ws.close();
    }
  }
}

console.log('SLOT_SYNC ' + (fails.length === 0 ? 'OK' : 'FAIL') + ' pass=' + pass + ' fail=' + fails.length);
if (fails.length) { console.log('failed: ' + fails.join(' | ')); process.exit(1); }
