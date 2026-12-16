// r390 Batch 20I：穿/脱/替换装备的 S2C_10 必须是官服同形的 uptList 位移帧（addList/delList 全空、operate=0）。
//
// 20H 诊断（/workspace/.tmp/20h/report.md §2.3/§4-A）：我方穿脱装备发 add+del，官服发 uptList 双端位移；
// client-hot/ItemManager.ts:1 changeItemInfo 的 add/del 两支**不写**已穿页号 u，只有 upt 支按
// currIndexX/tarIndexX 命中 bodyEquip1(2)/bodyEquip2(3) 才令 u=该维度；ITEM_CHANGE 的第二参就是 u，
// RoleZhuangBeiView.ts:1 onItemChange 只有 e==bodyEquip1/2 才 selectIndexWithNotify -> onEquipTabEvent
// -> updateEquipCell() + updatePlayer()。故 add+del 帧下换装后人物模型与装备页格子停在打开时快照。
//
// 本文件不用抄一份 bagItemInfoOf：从 server/src/index.ts 原文按花括号配平抽出真实实现（锚点缺失即红），
// 再用它 + 官服样本 frames-decoded.jsonl 的 seq4867 做**逐字节重建**（389B，mine.equals(official)）。
//
// 坏样本口径：checkUptFrame() 是本次要立的形状判据；喂旧 add+del 形状必须抛错（见最后一个用例），
// 因此把 52/51 改回 add+del 时本文件必红。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import protobuf from 'protobufjs';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';
/** 官服样本目录在 .gitignore 里（captures/official/）：干净树/CI 上不存在，逐字节重建那条按缺素材 skip。 */
const CAPTURE = path.join(ROOT, 'captures/official/20261123-1902/frames-decoded.jsonl');
const SKIP_CAPTURE = existsSync(CAPTURE) ? false : '缺少 captures/official/（gitignored 的官服录包）';

/** 从 server/src/index.ts 原文抽出 bagItemInfoOf 的真实实现（不 import index.ts：会起服）。
 *  锚点：`function bagItemInfoOf(` + `): Record<string, unknown> {`，花括号配平取体；任一锚点缺失都抛错。 */
function realBagItemInfoOf(equips) {
  const src = readFileSync(path.join(ROOT, 'server/src/index.ts'), 'utf8');
  const i = src.indexOf('function bagItemInfoOf(');
  assert.ok(i > 0, 'anchor missing: index.ts 里没有 function bagItemInfoOf(');
  const tail = '): Record<string, unknown> {';
  const b = src.indexOf(tail, i);
  assert.ok(b > i, 'anchor missing: bagItemInfoOf 签名尾 Record<string, unknown> { 不在了');
  const start = b + tail.length - 1;
  let depth = 0;
  let end = start;
  for (; end < src.length; end += 1) {
    const c = src[end];
    if (c === '{') depth += 1;
    else if (c === '}') { depth -= 1; if (depth === 0) break; }
  }
  assert.equal(depth, 0, 'anchor broken: bagItemInfoOf 花括号不配平');
  const body = src.slice(start, end + 1).replace(/:\s*Record<string,\s*unknown>/g, '');
  // batch55：bagItemInfoOf 新增 fgEnsureInitialForge 依赖（挑战装备初始精造补齐）；
  // 本夹具全部为 F 新兵装（jingZao 空），注入恒 false 桩保持逐字节重建口径。
  const maker = new Function('isEquipId', 'getEquip', 'fgEnsureInitialForge', 'return function bagItemInfoOf(it, bag, slot, createdAt, opts)' + body + ';');
  return maker(equips.isEquipId, equips.getEquip, () => false);
}

const protoRoot = protobuf.loadSync(path.join(ROOT, 'proto/hot/gamepb.proto'));
const T10 = protoRoot.lookupType('ItemsChangeResp');

const load = HAS_DATA ? await (async () => {
  const equips = await import('../../server/src/modules/shared/equip/equips.ts');
  const { encodeResp } = await import('../../server/src/core/proto.ts');
  const { registerHandler, resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerBlacksmith } = await import('../../server/src/modules/blacksmith/index.ts');
  const { registerGm } = await import('../../server/src/modules/gm/index.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const info = realBagItemInfoOf(equips);
  const deps = makeDeps({
    bagItemInfoOf: info,
    world: { players: [], save: () => {} },
    applyExp: () => ({}),
    attrsOf: () => [],
    equipLvOf: () => 0,
    strenBonus: () => 0,
    pushAttrs: () => {},
    pushPlayerStyle: () => {},
  }).deps;
  registerBlacksmith(deps);
  registerGm(deps);
  registerBagEquip(deps);
  return { info, encodeResp, resolveHandler };
})() : null;

/** 官服 seq4867 的 ItemInfo 条目（captures/official/20261123-1902）→ 我方存档记录形状 */
function recOf(entry, extra = {}) {
  return {
    uuid: entry.uuid, tempId: entry.tempId, count: entry.count,
    bag: entry.currIndexX, slot: entry.currIndexY, itemLv: entry.itemLv,
    random: { mainAttr: entry.mainAttr, specificAttr: entry.specificAttr, appAttr: entry.appAttr, zhanli: entry.zhanli },
    ...extra,
  };
}

/** 形状判据（坏样本就在这一层被拒）：只允许 uptList 非空、addList/delList 必须为空、operate=0、条目不得带 createTime。 */
function checkUptFrame(body, where) {
  assert.ok(body, where + '：没有 S2C_10 帧');
  assert.deepEqual(body.addList ?? [], [], where + '：addList 必须为空（官服位移帧不带 add）');
  assert.deepEqual(body.delList ?? [], [], where + '：delList 必须为空（官服位移帧不带 del）');
  assert.equal(Number(body.operate ?? 0), 0, where + '：operate 必须是 0');
  const upt = body.uptList ?? [];
  assert.ok(upt.length > 0, where + '：uptList 不能为空');
  for (const e of upt) {
    assert.ok(!('createTime' in e) || e.createTime === undefined, where + '：upt 条目不得带 createTime（官服 25 键）');
    assert.ok(e.tarIndexX !== undefined && e.tarIndexY !== undefined, where + '：upt 条目必须带 tar（withTar: true）');
  }
  return upt;
}

const at = (e) => [Number(e.currIndexX), Number(e.currIndexY), Number(e.tarIndexX), Number(e.tarIndexY)];

test('b20i :: 官服 seq4867 逐字节重建（真实 bagItemInfoOf + upt 形状 = 389B 全同）', { skip: SKIP || SKIP_CAPTURE }, () => {
  const lines = readFileSync(CAPTURE, 'utf8')
    .split('\n').filter(Boolean).map((s) => JSON.parse(s));
  const off = lines.find((x) => x.dir === 'S2C' && x.msgId === 10 && x.seq === 4867);
  assert.ok(off, 'anchor missing: 官服样本 seq4867 不在 captures/official/20261123-1902');
  const offBuf = Buffer.from(off.hex, 'hex');
  const obj = T10.toObject(T10.decode(offBuf), { longs: String, defaults: false });
  assert.equal(obj.uptList.length, 2, '官服该帧是两条 uptList');
  assert.equal(Number(obj.operate ?? 0), 0, '官服该帧 operate=0');
  // 官服条目 25 键、无 createTime —— 我们的条目必须是同一套键
  for (const e of obj.uptList) assert.equal(Object.keys(e).length, 25, '官服条目应为 25 键');
  const mine = obj.uptList.map((e, i) => {
    const rec = recOf(e);
    const dst = [Number(e.tarIndexX), Number(e.tarIndexY)];
    const src = [Number(e.currIndexX), Number(e.currIndexY)];
    const info = load.info(rec, dst[0], dst[1], 1, { withTar: true });
    info.currIndexX = src[0];
    info.currIndexY = src[1];
    void i;
    return info;
  });
  const body = { addList: [], delList: [], uptList: mine, operate: 0 };
  const myBuf = Buffer.from(T10.encode(T10.create(body)).finish());
  assert.equal(myBuf.length, offBuf.length, '重建帧长度必须与官服一致（389）');
  assert.ok(myBuf.equals(offBuf), '重建帧必须与官服逐字节相同');
});

test('b20i :: 52 换装（目标格已有装备）→ uptList 双端位移 + 存档真互换', { skip: SKIP }, () => {
  const newIt = { uuid: 'b20i-new', tempId: 'F01010027', count: 1, bag: 4, slot: 18, itemLv: 22 };
  const oldIt = { uuid: 'b20i-old', tempId: 'F02000027', count: 1, bag: 3, slot: 10, itemLv: 15 };
  const p = makePlayer({ lv: 60, items: [newIt, oldIt] });
  const { ctx, frames } = makeCtx(p);
  load.resolveHandler(52)({ uuid: 'b20i-new', currIndexX: 4, currIndexY: 18, tarIndexX: 3, tarIndexY: 10 }, ctx, 7);
  const f = frames.filter((x) => x.id === 10);
  assert.equal(f.length, 1, '52 必须且只回一帧 S2C_10');
  const upt = checkUptFrame(f[0].body, '52 换装');
  assert.equal(upt.length, 2, '换装是双端位移（入场件 + 换下件）');
  const a = upt.find((e) => e.uuid === 'b20i-new');
  const b = upt.find((e) => e.uuid === 'b20i-old');
  assert.deepEqual(at(a), [4, 18, 3, 10], '入场件 4#18 -> 3#10');
  assert.deepEqual(at(b), [3, 10, 4, 18], '换下件 3#10 -> 4#18（官服真互换：回到入场件让出的源格）');
  assert.equal(String(a.tempId), 'F01010027', '入场件 tempId');
  assert.equal(newIt.bag, 3); assert.equal(newIt.slot, 10);
  assert.equal(oldIt.bag, 4); assert.equal(oldIt.slot, 18, '换下件落点 = 源格（帧里 tar 与之相同）');
});

test('b20i :: 52 穿到空位 → uptList 单条（不是 add）', { skip: SKIP }, () => {
  const it = { uuid: 'b20i-empty', tempId: 'F01010027', count: 1, bag: 4, slot: 3, itemLv: 22 };
  const p = makePlayer({ lv: 60, items: [it] });
  const { ctx, frames } = makeCtx(p);
  load.resolveHandler(52)({ uuid: 'b20i-empty', currIndexX: 4, currIndexY: 3, tarIndexX: 3, tarIndexY: 5 }, ctx, 8);
  const upt = checkUptFrame(frames.filter((x) => x.id === 10)[0].body, '52 空位穿戴');
  assert.equal(upt.length, 1, '空位穿戴只有一条位移');
  assert.deepEqual(at(upt[0]), [4, 3, 3, 5]);
});

test('b20i :: 51 脱装备 → uptList 单条（身上 -> 装备包 firstFreeSlot）', { skip: SKIP }, () => {
  const it = { uuid: 'b20i-off', tempId: 'F01010027', count: 1, bag: 3, slot: 10, itemLv: 22 };
  const p = makePlayer({ lv: 60, items: [it] });
  const { ctx, frames } = makeCtx(p);
  load.resolveHandler(51)({ uuid: 'b20i-off', currIndexX: 3, currIndexY: 10 }, ctx, 9);
  const upt = checkUptFrame(frames.filter((x) => x.id === 10)[0].body, '51 脱装');
  assert.equal(upt.length, 1, '脱装只有一条位移');
  assert.deepEqual(at(upt[0]), [3, 10, 4, 0], '3#10 -> 装备包 4#0（firstFreeSlot）');
});

test('b20i :: 57 背包两格互换 → uptList 两条（入场件 + 换下件）', { skip: SKIP }, () => {
  const a = { uuid: 'b20i-57a', tempId: 'F01010027', count: 1, bag: 0, slot: 2 };
  const b = { uuid: 'b20i-57b', tempId: 'F02000027', count: 1, bag: 0, slot: 7 };
  const p = makePlayer({ lv: 60, items: [a, b] });
  const { ctx, frames } = makeCtx(p);
  load.resolveHandler(57)({ Id: 'b20i-57a', currIndexX: 0, currIndexY: 2, tarIndexX: 0, tarIndexY: 7 }, ctx, 10);
  const upt = checkUptFrame(frames.filter((x) => x.id === 10)[0].body, '57 背包互换');
  assert.equal(upt.length, 2, '互换是两条位移');
  const ea = upt.find((e) => e.uuid === 'b20i-57a');
  const eb = upt.find((e) => e.uuid === 'b20i-57b');
  assert.deepEqual(at(ea), [0, 2, 0, 7]);
  assert.deepEqual(at(eb), [0, 7, 0, 2]);
});

test('b20i :: 551 银行存入 → uptList 单条（4#slot -> 6#页内空格）', { skip: SKIP }, () => {
  const it = { uuid: 'b20i-bank', tempId: 'F01010027', count: 1, bag: 4, slot: 6 };
  const p = makePlayer({ lv: 60, items: [it] });
  const { ctx, frames } = makeCtx(p);
  load.resolveHandler(551)({ type: 1, id: 'b20i-bank', tabIndex: 0 }, ctx, 11);
  const upt = checkUptFrame(frames.filter((x) => x.id === 10)[0].body, '551 存入');
  assert.equal(upt.length, 1);
  assert.deepEqual(at(upt[0]), [4, 6, 6, 0]);
});

test('b20i :: 555 银行页一键清空 → uptList 逐件位移（6#slot -> 背包）', { skip: SKIP }, () => {
  const a = { uuid: 'b20i-c1', tempId: 'F01010027', count: 1, bag: 6, slot: 0 };
  const b = { uuid: 'b20i-c2', tempId: 'F02000027', count: 1, bag: 6, slot: 1 };
  const p = makePlayer({ lv: 60, items: [a, b] });
  const { ctx, frames } = makeCtx(p);
  load.resolveHandler(555)({ it1: 6, it2: 0 }, ctx, 12);
  const upt = checkUptFrame(frames.filter((x) => x.id === 10)[0].body, '555 清空银行页');
  assert.equal(upt.length, 2, '两件都搬回 → 两条位移');
  for (const e of upt) {
    assert.equal(Number(e.currIndexX), 6, '出发维度是银行 6');
    assert.ok([0, 4].includes(Number(e.tarIndexX)), '到达维度是背包 0 / 装备包 4');
  }
});

test('b20i :: 坏样本（旧 add+del 形状）必须被判据拒绝', { skip: SKIP }, () => {
  const legacy = {
    addList: [{ uuid: 'x', tempId: 'F01010027', count: 1, currIndexX: 3, currIndexY: 10, tarIndexX: 3, tarIndexY: 10 }],
    delList: [{ uuid: 'x', tempId: 'F01010027', count: 1, currIndexX: 4, currIndexY: 18 }],
    uptList: [], operate: 1,
  };
  assert.throws(() => checkUptFrame(legacy, '坏样本'), /addList 必须为空/, '旧 add+del 形状必须被判据拒绝');
  // 反证：把 upt 条目加回 createTime 也要被拒
  const withCt = { addList: [], delList: [], operate: 0, uptList: [{ uuid: 'x', tempId: 'F01010027', currIndexX: 4, currIndexY: 18, tarIndexX: 3, tarIndexY: 10, createTime: '1' }] };
  assert.throws(() => checkUptFrame(withCt, '坏样本2'), /不得带 createTime/);
});
