// Batch29D (BG-015/016): 符文落 9 号包 + 下发归一 + 四计数语义拆分。
//
// 客户端证据（client-hot/ 直读）：
//  - ItemConst.ts ItemIndex{runePackage:9}；ItemManager.getCountByIndexX(runePackage) =
//    getConstantIntVal('runePackage')，ConstantData.txt runePackage=1200 ⇒ 9 号包 1200 格。
//  - NetClient.ts S2C_3 回包里遍历 [pBag,pteEquipBag,storage,bodyEquip1,bodyEquip2,foodBag,
//    bank,tuoguan,pteItemBag,runePackage,qingjiao] 逐个 sendMsg(C2S_8,{it}) ⇒ 登录真请求 9 号包。
//  - FuwenPackageDlg.refresh 只读 getItemsByItemType(0, runePackage=9) ⇒ 符文本体必须在 9 号包。
//  - ItemData.txt：mainType=20 的 IFW 共 1500 行，packageType 全为 9。
//  - FuwenCallDlg.onUpdateView：lbCallHint 直显 zhaoHuanCount(e==0)/csCount(e==1)，
//    e=totalCountValue(totalCount)= t>0 ? floor(t/100)%2 : 0；
//    红点判 zhjCount>=singleCallCount(1)；SCRIPTFANYI000501/000502 = 再召唤%s次必出史诗+/传说。
//  ⇒ zhaoHuanCount = 距下一次史诗/传说保底剩余，csCount = 距下一次传说保底剩余，
//    zhjCount = 当前券余额（I0020009），totalCount = 累计抽数（保底抽取逻辑本批不做）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';

const fuwen = HAS_DATA ? await import('../../server/src/modules/bag_equip/fuwen.ts') : null;
const bagslot = HAS_DATA ? await import('../../server/src/core/bagslot.ts') : null;
const items = HAS_DATA ? await import('../../server/src/core/items.ts') : null;
const savefix = HAS_DATA ? await import('../../server/src/core/savefix.ts') : null;

const loadH = HAS_DATA ? await (async () => {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const sink = { saves: 0 };
  const countItem = (p, id) => (p.items ?? []).filter((x) => String(x.tempId) === String(id)).reduce((n, x) => n + (Number(x.count) || 0), 0);
  const consumeItems = (p, list) => {
    for (const c of list) {
      let need = Number(c.count) || 0;
      for (const it of p.items ?? []) {
        if (need <= 0) break;
        if (String(it.tempId) !== String(c.tempId)) continue;
        const take = Math.min(need, Number(it.count) || 0);
        it.count -= take; need -= take;
      }
      if (need > 0) return false;
    }
    p.items = (p.items ?? []).filter((x) => Number(x.count) > 0);
    return true;
  };
  const world = { players: [], auction: [], save: () => { sink.saves += 1; } };
  const { deps } = makeDeps({
    world, countItem, consumeItems,
    pushItemStock: () => {}, pushMoneyAll: () => {}, pushAttrs: () => {},
    addItemToBag: (ctx, tempId, count) => {
      const p = ctx.player; if (!p) return false;
      const spell = bagslot.getItem?.(tempId) ?? items.getItem(tempId);
      const isRune = spell?.packageType === 9;
      const bag = isRune ? 9 : 0;
      const rec = (p.items ?? []).find((x) => x.tempId === tempId && (x.bag ?? 0) === bag);
      if (rec) { rec.count += count; return true; }
      const slot = bagslot.firstFreeSlot(p.items ?? [], bag);
      p.items.push({ uuid: 'u-' + tempId + '-' + slot, tempId, count, bag, slot });
      return true;
    },
    equipLvOf: () => 0, strenBonus: () => 0, strenBonusSplit: () => ({ atk: 0, mag: 0 }),
    applyExp: () => ({}), attrsOf: () => [], zhanliOf: () => 0, dailyPush: () => {},
    pushPlayerStyle: () => {},
    itemEntry: (it, patch) => Object.assign({ tempId: it.tempId, uuid: it.uuid, count: it.count, currIndexX: bagslot.effectiveBag(it), currIndexY: it.slot ?? 0 }, patch ?? {}),
    bagItemInfoOf: (it, x, y) => ({ tempId: it.tempId, uuid: it.uuid, count: it.count ?? 1, currIndexX: x, currIndexY: y, tarIndexX: x, tarIndexY: y, mainAttr: [], specificAttr: [] }),
  });
  registerBagEquip(deps);
  return { sink, world, countItem,
    h8: resolveHandler(8), h981: resolveHandler(981), h982: resolveHandler(982), h984: resolveHandler(984) };
})() : null;

function ctxFor(p) {
  const { ctx, frames } = makeCtx(p);
  ctx.maxHp = 2000; ctx.hp = 2000; ctx.maxMp = 1000; ctx.mp = 1000;
  return { ctx, frames };
}
const BAG_IDS_ANCHOR = HAS_DATA ? (async () => { const fs = await import('node:fs'); const src = fs.readFileSync(new URL('../../server/src/modules/bag_equip/index.ts', import.meta.url), 'utf8'); return src.includes('const BAG_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9]'); })() : false;
const cntOf = (p, id) => (p.items ?? []).filter((x) => String(x.tempId) === String(id)).reduce((n, x) => n + (Number(x.count) || 0), 0);
const TODAY = (() => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); })();
function fwPlayer(over = {}) {
  const p = makePlayer({ lv: 35, vocation: 10, gold: 73290, items: [
    { uuid: 'u-ticket', tempId: 'I0020009', count: 19, bag: 0, slot: 0 },
  ], ...over });
  p.fuwen = { runes: {}, free: 0, ad: 0, total: 73, today: 73, day: TODAY };
  return p;
}

// ---- BG-015 前提：配置表事实（IFW 全 packageType=9、容量 1200、登录请求 9）----
test('BG-015前提 :: IFW 符文 packageType 全 9 且容量 1200', { skip: SKIP }, () => {
  const def = items.getItem('IFW010101011');
  assert.ok(def, '夹具前提：IFW010101011 存在');
  assert.equal(def.packageType, 9, 'ItemData IFW010101011 packageType 应为 9，实得 ' + def.packageType);
  assert.equal(def.mainType, 20, 'mainType 应为 20');
  assert.equal(savefix.BAG_SLOT_CAP[9], 1200, 'BAG_SLOT_CAP[9] 应 = ConstantData runePackage=1200，实得 ' + savefix.BAG_SLOT_CAP[9]);
});

// ---- BG-015：effectiveBag 归一（存量 bag=0 的 IFW 下发到 9）----
test('BG-015 :: effectiveBag 把 packageType=9 的符文归一到 9 号包', { skip: SKIP }, () => {
  assert.equal(bagslot.effectiveBag({ tempId: 'IFW010101011', bag: 0, slot: 59 }), 9, '存量 bag=0 的 IFW 应归一到 9');
  assert.equal(bagslot.effectiveBag({ tempId: 'IFW010101011', bag: 9, slot: 0 }), 9, '已在 9 号包的 IFW 仍为 9');
  assert.equal(bagslot.effectiveBag({ tempId: 'I0020009', bag: 0, slot: 0 }), 0, '符文券不是符文本体，应留在 0 号包');
  assert.equal(bagslot.effectiveBag({ tempId: 'I0050001', bag: 0, slot: 1 }), 5, '食物归一到 5 号包不回归');
});

// ---- BG-015：itemEntry 坐标（S2C_10 增量坐标走 effectiveBag）----
test('BG-015 :: itemEntry 对 IFW 下发 currIndexX=9、tar 一致', { skip: SKIP }, () => {
  const e = bagslot.itemEntry({ tempId: 'IFW010101011', bag: 0, slot: 7, uuid: 'u-x', count: 2 });
  assert.equal(e.currIndexX, 9, '符文增量坐标应为 9，实得 ' + JSON.stringify(e));
  assert.equal(e.tarIndexX, 9, 'tar 应等于 curr（原地更新），实得 ' + JSON.stringify(e));
  assert.equal(e.currIndexY, 7);
});

// ---- BG-015：firstFreeSlot 按 effectiveBag 统计（存量 bag=0 的 IFW 占 9 号包格位，不误判空位）----
test('BG-015 :: firstFreeSlot(items,9) 区分已归一的存量符文与 0 号包', { skip: SKIP }, () => {
  const itemsArr = [
    { tempId: 'IFW010101011', bag: 0, slot: 0, uuid: 'a', count: 1 },
    { tempId: 'I0020009', bag: 0, slot: 1, uuid: 'b', count: 19 },
  ];
  const s9 = bagslot.firstFreeSlot(itemsArr, 9);
  assert.notEqual(s9, 0, '存量 IFW（bag=0）已归一占 9 号包 0 格，新符文不得复用 0 格，实得 ' + s9);
  const s0 = bagslot.firstFreeSlot(itemsArr, 0);
  assert.equal(s0, 0, '0 号包里没有任何 0 号包件（目测券在 1、IFW 归 9），首空位应 0，实得 ' + s0);
});

// ---- BG-015：slotViewOf 9 号包视图不撞格（容量内唯一）----
test('BG-015 :: slotViewOf 对 9 号包归一视图逐件唯一、容量内', { skip: SKIP }, () => {
  const rows = Array.from({ length: 73 }, (_, i) => ({ tempId: 'IFW010101011', bag: 0, slot: 59 + i, uuid: 'u' + i, count: 1 }));
  const view = bagslot.slotViewOf(rows, 9);
  assert.equal(new Set(view).size, 73, '73 件视图格位必须互不相同，实得 ' + new Set(view).size);
  assert.ok(Math.min(...view) >= 0 && Math.max(...view) < 1200, '视图必须落在 [0,1200)，实得 min=' + Math.min(...view) + ' max=' + Math.max(...view));
});

// ---- BG-015：8 号 9 包查询（协议 8）----
test('BG-015 :: C2S_8{weidu:9} 回包含存量符文（协议 8）', { skip: SKIP }, async () => {
  const p = fwPlayer({ items: [
    { uuid: 'u-ticket', tempId: 'I0020009', count: 19, bag: 0, slot: 0 },
    { uuid: 'u-f1', tempId: 'IFW010101011', count: 1, bag: 0, slot: 59 },
    { uuid: 'u-f2', tempId: 'IFW040102021', count: 2, bag: 0, slot: 60 },
  ] });
  const { ctx, frames } = ctxFor(p);
  loadH.h8({ it: 9 }, ctx, 88);
  // 首批延迟 1.2s 回帧（handler 既有纪律），轮询等帧出现
  for (let i = 0; i < 40 && !frames.some((x) => x.id === 8); i++) await new Promise((r) => setTimeout(r, 50));
  const f = frames.find((x) => x.id === 8 && x.body?.weidu === 9);
  assert.ok(f, '应回 C2S_8{weidu:9} 应答，实得 ' + JSON.stringify(frames.map((x) => [x.id, x.body?.weidu])));
  const ids = (f.body.items ?? []).map((x) => x.tempId);
  assert.deepEqual(ids.sort(), ['IFW010101011', 'IFW040102021'].sort(), '9 号包应含两件存量符文，实得 ' + JSON.stringify(ids));
  assert.ok((f.body.items ?? []).every((x) => x.currIndexX === 9), '回包坐标 currIndexX 应全 9');
});

// ---- BG-015：8 号 0 包不混入符文（协议 8 互补）----
test('BG-015 :: C2S_8{weidu:0} 不含符文本体', { skip: SKIP }, async () => {
  const p = fwPlayer({ items: [
    { uuid: 'u-ticket', tempId: 'I0020009', count: 19, bag: 0, slot: 0 },
    { uuid: 'u-f1', tempId: 'IFW010101011', count: 1, bag: 0, slot: 59 },
  ] });
  const { ctx, frames } = ctxFor(p);
  loadH.h8({ it: 0 }, ctx, 89);
  for (let i = 0; i < 40 && !frames.some((x) => x.id === 8); i++) await new Promise((r) => setTimeout(r, 50));
  const f = frames.find((x) => x.id === 8 && x.body?.weidu === 0);
  assert.ok(f, '应回 0 号包应答');
  const ids = (f.body.items ?? []).map((x) => x.tempId);
  assert.ok(!ids.includes('IFW010101011'), '0 号包不得再混符文本体，实得 ' + JSON.stringify(ids));
  assert.ok(ids.includes('I0020009'), '0 号包应含符文券');
});

// ---- BG-015：982 抽中符文落 9 号包（协议 982 + 纯函数）----
test('BG-015 :: fwDraw 产出符文经 addItemToBag 落 9 号包（纯函数+handler 同口径）', { skip: SKIP }, () => {
  const p = fwPlayer();
  const r = fuwen.fwDraw(p, '1', false, 1, (id) => cntOf(p, id));
  assert.ok(r.ok, '应抽成');
  assert.equal(r.gained.length, 1, '单抽应产 1 件');
  assert.ok(String(r.gained[0]).startsWith('IFW'), '产出应为 IFW，实得 ' + r.gained[0]);
});

test('BG-015 :: 982 handler 抽中符文落盘 bag=9（协议 982）', { skip: SKIP }, () => {
  const p = fwPlayer();
  const beforeRows = (p.items ?? []).length;
  const { ctx, frames } = ctxFor(p);
  loadH.h982({ strValue: '1', intValue: 0, intValue2: 1 }, ctx, 982);
  assert.ok(frames.some((x) => x.id === 982 && x.code === 0), '982 应成功，实得 ' + JSON.stringify(frames.map((x) => [x.id, x.code])));
  const newIfw = (p.items ?? []).filter((x) => String(x.tempId).startsWith('IFW'));
  assert.equal(newIfw.length, 1, '应新增 1 件符文行，实得 ' + JSON.stringify(p.items));
  assert.equal(newIfw[0].bag, 9, '新符文必须落 9 号包（存档 bag=9），实得 bag=' + newIfw[0].bag + ' slot=' + newIfw[0].slot);
  assert.equal((p.items ?? []).length, beforeRows + 1, '券行应保留');
});

// ---- BG-015：十连落 9 号包 + 同种叠加不串包 ----
test('BG-015 :: 982 十连十件全落 9 号包（协议 982）', { skip: SKIP }, () => {
  const p = fwPlayer({ items: [{ uuid: 'u-ticket', tempId: 'I0020009', count: 30, bag: 0, slot: 0 }] });
  const { ctx, frames } = ctxFor(p);
  loadH.h982({ strValue: '1', intValue: 1, intValue2: 1 }, ctx, 982);
  assert.ok(frames.some((x) => x.id === 982 && x.code === 0), '十连应成功');
  const ifw = (p.items ?? []).filter((x) => String(x.tempId).startsWith('IFW'));
  assert.ok(ifw.length >= 1, '应至少产符文');
  assert.ok(ifw.every((x) => x.bag === 9), '十连符文必须全落 9 号包，实得 ' + JSON.stringify(ifw.map((x) => [x.tempId, x.bag])));
  const slots = ifw.map((x) => x.slot);
  assert.equal(new Set(slots).size, slots.length, '9 号包内 slot 不得撞格，实得 ' + JSON.stringify(slots));
});

// ---- BG-015：984 激活吃 9 号包本体（协议 984）----
test('BG-015 :: 984 激活消耗 9 号包里的符文本体（协议 984）', { skip: SKIP }, () => {
  // IFW010101011 playerLv=35，夹具 lv 必须 >=35（否则被激活门禁拒，与包号无关）
  const p = fwPlayer({ lv: 40, items: [
    { uuid: 'u-f1', tempId: 'IFW010101011', count: 1, bag: 9, slot: 3 },
  ] });
  const { ctx, frames } = ctxFor(p);
  loadH.h984({ str: 'IFW010101011' }, ctx, 984);
  const ok = frames.find((x) => x.id === 984 && x.code === 0);
  assert.ok(ok, '本体在 9 号包应能激活，实得 ' + JSON.stringify(frames.map((x) => [x.id, x.code, x.body])));
  assert.equal(cntOf(p, 'IFW010101011'), 0, '激活应吃掉 1 件本体');
});

// ---- BG-016：981 四计数语义（协议 981）----
test('BG-016 :: 981 计数语义：zhj=券余额、zhaoHuan/cs=保底剩余、total/today 保留（协议 981）', { skip: SKIP }, () => {
  // 奈何桥同型：total=73、today=73、券=19。客户端分段 e=floor(73/100)%2=0 ⇒ 显示 zhaoHuanCount，
  // 文案「再召唤%s次必出史诗+」⇒ zhaoHuan=100-73=27；cs=200-73=127。
  const p = fwPlayer();
  const payload = fuwen.fwInfoPayload(p, (id) => cntOf(p, id));
  const row = (payload.prizeList ?? []).find((x) => String(x.prizeId) === '1') ?? payload.prizeList?.[0];
  assert.ok(row, 'prizeList 应有池 1');
  assert.equal(row.totalCount, 73, 'totalCount=累计，实得 ' + row.totalCount);
  assert.equal(row.todayCount, 73, 'todayCount=今日已抽（保留），实得 ' + row.todayCount);
  assert.equal(row.zhaoHuanCount, 27, '距下一次史诗保底剩余=100-(73%100)=27，实得 ' + row.zhaoHuanCount);
  assert.equal(row.csCount, 127, '距传说保底剩余=200-(73%200)=127，实得 ' + row.csCount);
  assert.equal(row.zhjCount, 19, 'zhjCount=券余额（红点判 >=singleCall=1），实得 ' + row.zhjCount);
});

test('BG-016 :: 981 边界：total=0/100/200 分段公式（协议 981）', { skip: SKIP }, () => {
  const cases = [
    // [total, 期望 zhaoHuan, 期望 cs]  客户端 e: t=0→0 显示 zhaoHuan；t=100→1 显示 cs；t=200→0 显示 zhaoHuan
    [0, 100, 200],
    [1, 99, 199],
    [99, 1, 101],
    [100, 100, 100],
    [101, 99, 99],
    [199, 1, 1],
    [200, 100, 200],
    [201, 99, 199],
  ];
  for (const [total, zh, cs] of cases) {
    const p = fwPlayer();
    p.fuwen = { runes: {}, free: 0, ad: 0, total, today: total, day: TODAY };
    const payload = fuwen.fwInfoPayload(p, (id) => cntOf(p, id));
    const row = payload.prizeList.find((x) => String(x.prizeId) === '1') ?? payload.prizeList[0];
    assert.equal(row.zhaoHuanCount, zh, 'total=' + total + ' zhaoHuanCount 应 ' + zh + '，实得 ' + row.zhaoHuanCount);
    assert.equal(row.csCount, cs, 'total=' + total + ' csCount 应 ' + cs + '，实得 ' + row.csCount);
    assert.equal(row.totalCount, total, 'totalCount 保留累计');
  }
});

test('BG-016 :: 981 zhjCount 随券余额变化、与 total 解耦', { skip: SKIP }, () => {
  const p = fwPlayer({ items: [{ uuid: 'u-t', tempId: 'I0020009', count: 0, bag: 0, slot: 0 }] });
  p.items = [];
  p.fuwen = { runes: {}, free: 0, ad: 0, total: 500, today: 5, day: TODAY };
  let row = fuwen.fwInfoPayload(p, (id) => cntOf(p, id)).prizeList.find((x) => String(x.prizeId) === '1');
  assert.equal(row.zhjCount, 0, '无券时 zhjCount 应 0（红点灭），实得 ' + row.zhjCount);
  p.items.push({ uuid: 'u-t2', tempId: 'I0020009', count: 1, bag: 0, slot: 0 });
  row = fuwen.fwInfoPayload(p, (id) => cntOf(p, id)).prizeList.find((x) => String(x.prizeId) === '1');
  assert.equal(row.zhjCount, 1, '1 张券时 zhjCount 应 1（红点亮），实得 ' + row.zhjCount);
});

// ---- BG-016：982 回包四计数同口径（协议 982）----
test('BG-016 :: 982 回包计数与 981 同口径（协议 982）', { skip: SKIP }, () => {
  const p = fwPlayer();
  const r = fuwen.fwDraw(p, '1', false, 1, (id) => cntOf(p, id));
  assert.ok(r.ok, '应抽成');
  // 抽后 total=74：zhaoHuan=26、cs=126；zhj=券余额注意：fwDraw 纯函数不扣券（handler 扣），
  // 纯函数口径下券 cnt 仍 19 ⇒ zhj=19。handler 路径另测（扣后余额）。
  assert.equal(r.body.totalCount, 74, 'totalCount=74，实得 ' + r.body.totalCount);
  assert.equal(r.body.todayCount, 74, 'todayCount=74，实得 ' + r.body.todayCount);
  assert.equal(r.body.zhaoHuanCount, 26, 'zhaoHuan=100-74=26，实得 ' + r.body.zhaoHuanCount);
  assert.equal(r.body.csCount, 126, 'cs=200-74=126，实得 ' + r.body.csCount);
  assert.equal(r.body.zhjCount, 19, 'zhjCount=券余额 cnt(I0020009)=19（纯函数未扣），实得 ' + r.body.zhjCount);
  const { ctx, frames } = ctxFor(p);
  // handler 新玩家：73→74，且 handler 扣券后 zhj 应为扣后余额
  const p2 = fwPlayer();
  const c2 = ctxFor(p2);
  loadH.h982({ strValue: '1', intValue: 0, intValue2: 1 }, c2.ctx, 982);
  const f982 = c2.frames.find((x) => x.id === 982 && x.code === 0);
  assert.ok(f982, '982 应同带计数回成功帧');
  assert.equal(f982.body.zhjCount, 18, 'handler 扣券后 zhjCount 应为扣后余额 18，实得 ' + f982.body.zhjCount);
  assert.equal(f982.body.zhaoHuanCount, 26, 'handler 回包保底剩余应 26，实得 ' + f982.body.zhaoHuanCount);
  assert.equal(f982.body.totalCount, 74, 'handler totalCount 应 74，实得 ' + f982.body.totalCount);
});

test('BG-016 :: 981 handler 与纯函数同口径（协议 981）', { skip: SKIP }, () => {
  const p = fwPlayer();
  const { ctx, frames } = ctxFor(p);
  loadH.h981({}, ctx, 981);
  const f = frames.find((x) => x.id === 981 && x.code === 0);
  assert.ok(f, '981 应回成功帧');
  const row = (f.body.prizeList ?? []).find((x) => String(x.prizeId) === '1') ?? f.body.prizeList?.[0];
  assert.equal(row.zhaoHuanCount, 27, 'handler 981 zhaoHuan 应 27，实得 ' + row.zhaoHuanCount);
  assert.equal(row.zhjCount, 19, 'handler 981 zhj 应 19，实得 ' + row.zhjCount);
});

// ---- BG-015/016 回归护栏：非符文不串包、失败回包不变 ----
test('BG-015护栏 :: 非符文 I 道具仍落 0 号包', { skip: SKIP }, () => {
  // 经 bagslot 归一验证：普通道具 effectiveBag 不被误判到 9
  assert.equal(bagslot.effectiveBag({ tempId: 'I0030108', bag: 0, slot: 0 }), 0);
  assert.equal(bagslot.effectiveBag({ tempId: 'IFW010101011', bag: 0, slot: 0 }), 9);
});

test('BG-016护栏 :: 抽失败（无券）回包计数仍按新口径、total 不变', { skip: SKIP }, () => {
  const p = fwPlayer({ items: [] });
  p.fuwen = { runes: {}, free: 0, ad: 0, total: 73, today: 73, day: TODAY };
  const r = fuwen.fwDraw(p, '1', false, 1, (id) => cntOf(p, id));
  assert.equal(r.ok, false, '无券应失败');
  assert.equal(r.body.totalCount, 73, '失败不增 total，实得 ' + r.body.totalCount);
  assert.equal(r.body.zhaoHuanCount, 27, '失败回包保底剩余仍 27，实得 ' + r.body.zhaoHuanCount);
  assert.equal(r.body.zhjCount, 0, '失败回包 zhj=券余额 0，实得 ' + r.body.zhjCount);
});

