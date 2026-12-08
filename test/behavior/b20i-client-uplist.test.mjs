// r390 Batch 20I：用 **client-hot 的真实 JS** 回放新旧 S2C_10 帧，证明「换装后装备页不刷新」的机器原因与新帧的效果。
//
// 抽的是真函数体（花括号配平，逐字来自 bundle），依赖用夹具：
//   client-hot/ItemManager.ts  changeItemInfo / getItemIcon
//   client-hot/RoleZhuangBeiView.ts  onItemChange / onEquipTabEvent / updateEquipCell
//   client-hot/Tab.ts  selectIndexWithNotify / set selectIndex
//   client-hot/ItemCell.ts  init / setIcon
// 常量也从 bundle 里抽（client-hot/ItemConst.ts 的 ItemIndex / ItemAction），不手抄。
//
// 断言链：
//   ① 旧帧（addList+delList，operate=1）⇒ ITEM_CHANGE 第二参 u=-1 ⇒ 装备页链一步都不走；
//   ② 新帧（uptList 双端位移，operate=0）⇒ u=3(bodyEquip2) ⇒ onItemChange → selectIndexWithNotify →
//      onEquipTabEvent → updateEquipCell() + updatePlayer() 各 1 次；
//   ③ 装备页格 10 在 upt 帧后拿到**新对象** ⇒ ItemCell.init 不再早退 ⇒ setIcon 重新 loadIconImg；
//   ④ 反证 20H 的永久空白机制：池里的格子 dataSource 没变（同对象）再 init ⇒ 早退、0 次图标请求。
//
// client-hot/ 在 .gitignore 里（官方客户端源码不入库）：干净树里 skip。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NEED = ['ItemManager.ts', 'RoleZhuangBeiView.ts', 'Tab.ts', 'ItemCell.ts', 'ItemConst.ts'];
const MISSING = NEED.filter((f) => !existsSync(path.join(ROOT, 'client-hot', f)));
const SKIP = MISSING.length ? '缺少 client-hot/（gitignored）: ' + MISSING.join(',') : false;
const read = (f) => readFileSync(path.join(ROOT, 'client-hot', f), 'utf8');

/** 按名字抽函数体（含参数表），花括号配平；找不到/不配平直接抛（不许静默跳过）。 */
function extract(src, name) {
  const pat = new RegExp('(?<![.\\w$])' + name + '\\s*\\(', 'g');
  let m;
  while ((m = pat.exec(src))) {
    const start = src.indexOf('{', m.index + m[0].length);
    if (start < 0) continue;
    let depth = 0;
    let i = start;
    for (; i < src.length; i += 1) {
      const c = src[i];
      if (c === '{') depth += 1;
      else if (c === '}') { depth -= 1; if (depth === 0) break; }
    }
    if (depth !== 0) continue;
    return { head: src.slice(m.index, start).trim(), body: src.slice(start, i + 1) };
  }
  throw new Error('client fn not found: ' + name);
}

/** 抽一个对象字面量（如 ItemIndex），marker 用带引号的名字。 */
function extractLiteral(src, marker) {
  const i = src.indexOf(marker);
  if (i < 0) throw new Error('client literal not found: ' + marker);
  const start = src.indexOf('{', i);
  let depth = 0;
  let e = start;
  for (; e < src.length; e += 1) {
    const c = src[e];
    if (c === '{') depth += 1;
    else if (c === '}') { depth -= 1; if (depth === 0) break; }
  }
  if (depth !== 0) throw new Error('client literal unbalanced: ' + marker);
  return src.slice(start, e + 1);
}

function compileFn(src, name, deps, ctx, params) {
  const { head, body } = extract(src, name);
  const p = params ?? head.slice(head.indexOf('(') + 1, head.lastIndexOf(')')).trim();
  const names = Object.keys(deps);
  const maker = new Function(...names, 'return function ' + name + '(' + p + ')' + body + ';');
  const fn = maker(...names.map((k) => deps[k]));
  return ctx ? fn.bind(ctx) : fn;
}

/** 万能 UI 桩：任意属性都回一个可当对象/函数用的同款桩，set 原样记住。 */
function anyObj() {
  const store = Object.create(null);
  const p = new Proxy(function () {}, {
    get(t, k) {
      if (k in store) return store[k];
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'then' || k === 'toJSON') return undefined;
      const v = anyObj();
      store[k] = v;
      return v;
    },
    set(t, k, v) { store[k] = v; return true; },
    has() { return true; },
    apply() { return anyObj(); },
  });
  return p;
}

const hasClient = !SKIP;

function buildWorld() {
  const icons = [];
  const calls = { updateEquipCell: 0, updatePlayer: 0, updateEquipIndexStatus: 0, showEquipLv: 0, changeLv: 0, updateBagNum: 0, refreshList: 0, initBgList: 0, changeBg: 0 };
  const emitted = [];

  const itemConst = read('ItemConst.ts');
  const ItemIndex = new Function('return ' + extractLiteral(itemConst, '\"ItemIndex\"') + ';')();
  const ItemAction = new Function('return ' + extractLiteral(itemConst, '\"ItemAction\"') + ';')();

  // ── ItemManager（真 changeItemInfo）─────────────────────────────
  const imSrc = read('ItemManager.ts');
  const mgr = {
    itemsInfo: [], pteEqupsBagNums: 0, pBagNums: 0, pteItemBagNums: 0,
    pteEquipNewItemsMap: new Map(), pBagNewItemsMap: new Map(), pteItemNewItemsMap: new Map(),
    getInstance() { return mgr; },
    isShowKuaiJieEquip() { return false; },
    addEquip2Use() {}, addItem2Use() {}, checkStorageChange() {},
    getItemRichName(t) { return String(t); },
    getItemsInfo(w) { return mgr.itemsInfo[w]; },
    getCfgById(t) { return t === 'F02000027' ? { tempId: t, iconId: 'F01000027', quality: 2, mainType: 4, subType: 0 } : { tempId: t, iconId: t, quality: 1, mainType: 4, subType: 0 }; },
    isEquipment(t) { return !!t && (t.charAt(0) === 'E' || t.charAt(0) === 'F'); },
  };
  mgr.changeItemInfo = compileFn(imSrc, 'changeItemInfo', {
    g: ItemIndex, p: ItemAction,
    P: { dating: false },
    o: { debugStopDispatchItemChange: false },
    f: { getitem: '' },
    M: { addMsgLog() {} },
    r: { instance: { emit(...args) { emitted.push(args); } } },
    I: { ITEM_CHANGE: 'ITEM_CHANGE' },
    k: mgr,
  }, mgr);
  mgr.getItemIcon = compileFn(imSrc, 'getItemIcon', {
    k: mgr,
    x: { getImgUrl: (p) => 'cdn://' + p },
  }, mgr, 't');

  const seed = () => {
    const a = [];
    for (let i = 0; i < 11; i += 1) a[i] = [];
    mgr.itemsInfo = a;
    a[4][18] = { tempId: 'F02000027', uuid: 'old', count: 1, currIndexX: 4, currIndexY: 18, tarIndexX: 4, tarIndexY: 18 };
    a[4][20] = { tempId: 'F01010027', uuid: 'new', count: 1, currIndexX: 4, currIndexY: 20, tarIndexX: 4, tarIndexY: 20 };
    a[3][10] = null;
  };

  // ── ItemCell（真 init / setIcon）────────────────────────────────
  const cellSrc = read('ItemCell.ts');
  const makeCell = () => {
    const cell = {
      isValid: true, uid: 1,
      dataSource: null, itemCfg: null, inOption: null, option: {}, iconUrl: '', txture: null,
      node: anyObj(), icon: anyObj(), bg: anyObj(), sybg: anyObj(), tbcbg: anyObj(), txtNum: anyObj(),
      redPoint: anyObj(), selectBg: anyObj(), iconBetter: anyObj(), meng: anyObj(), weiduTag: anyObj(),
      cangNode1: anyObj(), cangNode2: anyObj(), pub_max: anyObj(), monengTag: anyObj(), startIcon: anyObj(),
      tipsCom: { setData() {} },
      setOption(o) { cell.option = o ?? {}; }, refreshItemCount() {}, registerTips() {},
      setLocked() {}, setOptionAll() {}, registerHandler() {},
      showBetterIcon() {}, showCanUnlockHuanTag() {}, showNotWear() {}, showWeiduTag() {},
      showLv() {}, showJingZaoAnim() {}, showHuahua() {}, showFuwenJob() {}, showMonengIcon() {}, showStart() {},
      clearTouchState() {},
    };
    cell.isOptionChange = compileFn(cellSrc, 'isOptionChange', {}, cell, 't');
    cell.decRef = compileFn(cellSrc, 'decRef', {}, cell);
    cell.reset = compileFn(cellSrc, 'reset', { c: { stopAllByTag() {} }, d: ['q0', 'q1', 'q2', 'q3', 'q4', 'q5'] }, cell);
    cell.setIcon = compileFn(cellSrc, 'setIcon', {
      C: { isNotEmpty: (s) => s !== null && s !== undefined && s !== '' },
      b: { getInstance: () => ({ loadIconImg: (url) => icons.push(url) }) },
      u: class FakeTexture { constructor() { this.texture = null; } },
      w: mgr,
    }, cell, 't');
    cell.init = compileFn(cellSrc, 'init', {
      w: mgr,
      d: ['q0', 'q1', 'q2', 'q3', 'q4', 'q5'],
      p: { TBC_TYPE: 999 },
    }, cell, 't, i = null');
    return cell;
  };

  // ── Tab（真 selectIndexWithNotify / set selectIndex）───────────
  const tabSrc = read('Tab.ts');
  const tab = { _curSelect: 1, isRepeatEvent: false, toggleArr: [anyObj(), anyObj()], onSelectHandler: null };
  {
    const idx = tabSrc.indexOf('set selectIndex(');
    assert.ok(idx > 0, 'anchor missing: Tab.ts 里 set selectIndex( 不在了');
    const start = tabSrc.indexOf('{', idx);
    let depth = 0;
    let e = start;
    for (; e < tabSrc.length; e += 1) {
      const c = tabSrc[e];
      if (c === '{') depth += 1;
      else if (c === '}') { depth -= 1; if (depth === 0) break; }
    }
    assert.equal(depth, 0, 'anchor broken: Tab 的 set selectIndex 体不配平');
    const body = tabSrc.slice(start, e + 1);
    const makeSetter = new Function('c', 'h', 'return function selectIndex(e)' + body + ';');
    const fn = makeSetter({ error() {} }, {});
    Object.defineProperty(tab, 'selectIndex', { get() { return tab._curSelect; }, set: fn.bind(tab), configurable: true });
  }
  tab.selectIndexWithNotify = compileFn(tabSrc, 'selectIndexWithNotify', { c: { error() {} } }, tab, 'e');

  // ── RoleZhuangBeiView（真 onItemChange / onEquipTabEvent / updateEquipCell）──
  const rzbSrc = read('RoleZhuangBeiView.ts');
  const children = [];
  for (let i = 0; i < 16; i += 1) {
    children.push({ ItemCell: makeCell(), ItemCellNode: anyObj(), icon_buweiNode: anyObj() });
  }
  const view = {
    weidu: 3,
    node: { isValid: true, activeInHierarchy: true },
    tabLock2: { active: 0 },
    equipTab: tab,
    equipBox: { children },
    resonanceNode: anyObj(), txt_zd: { string: '' }, gongmingArr: [{ num: 1 }],
    node_zd: anyObj(),
    getChild(parent, name, comp) { return comp ? parent[name] : parent[name + 'Node']; },
    updateBagNum() { calls.updateBagNum += 1; },
    refreshList() { calls.refreshList += 1; },
    initBgList() { calls.initBgList += 1; },
    changeBg() { calls.changeBg += 1; },
    updateEquipIndexStatus() { calls.updateEquipIndexStatus += 1; },
    updatePlayer() { calls.updatePlayer += 1; },
    showEquipLv() { calls.showEquipLv += 1; },
    changeLv() { calls.changeLv += 1; },
  };
  const realUpdateEquipCell = compileFn(rzbSrc, 'updateEquipCell', { B: mgr, v: {} }, view);
  void realUpdateEquipCell;
  view.updateEquipCell = () => { calls.updateEquipCell += 1; return realUpdateEquipCell.call(view); };
  view.onEquipTabEvent = compileFn(rzbSrc, 'onEquipTabEvent', {
    w: { playerData: { level: 1, getNetValue: () => 0 } },
    L: { getPreciseDecimal: (v) => String(v) },
    f: { net_EquipLv: 'net_EquipLv' },
    B: mgr,
    I: ItemIndex,
  }, view, 't');
  view.onItemChange = compileFn(rzbSrc, 'onItemChange', { I: ItemIndex, b: { XunXiangBao: 'I0010003' } }, view, 't, e, i, s, n');
  tab.onSelectHandler = function (e) { return view.onEquipTabEvent(e); };

  return { mgr, view, tab, icons, calls, emitted, seed, ItemIndex, children };
}

const OLD_FRAME = {
  operate: 1,
  addList: [
    { tempId: 'F01010027', uuid: 'new', count: 1, currIndexX: 3, currIndexY: 10, tarIndexX: 3, tarIndexY: 10 },
    { tempId: 'F02000027', uuid: 'old', count: 1, currIndexX: 4, currIndexY: 18, tarIndexX: 4, tarIndexY: 18 },
  ],
  delList: [{ tempId: 'F01010027', uuid: 'new', count: 1, currIndexX: 4, currIndexY: 20 }],
  uptList: [],
};

const NEW_FRAME = {
  operate: 0, addList: [], delList: [],
  uptList: [
    { tempId: 'F01010027', uuid: 'new', count: 1, currIndexX: 4, currIndexY: 20, tarIndexX: 3, tarIndexY: 10, isBind: 1, isLock: 0 },
    { tempId: 'F02000027', uuid: 'old', count: 1, currIndexX: 3, currIndexY: 10, tarIndexX: 4, tarIndexY: 18, isBind: 1, isLock: 0 },
  ],
};

test('b20i-client :: 旧帧（add+del）⇒ ITEM_CHANGE 的页号 u=-1，装备页链一步都不走', { skip: SKIP }, () => {
  const w = buildWorld();
  w.seed();
  w.mgr.changeItemInfo(JSON.parse(JSON.stringify(OLD_FRAME)));
  assert.equal(w.emitted.length, 1, 'changeItemInfo 必须派发一次 ITEM_CHANGE');
  const args = w.emitted[0];
  assert.equal(args[2], -1, 'add/del 支不写已穿页号 ⇒ u 仍是初值 -1（20H §2.3）');
  // cocos EventTarget 的监听器只收到 emit(type, ...) 里 type 之后的参数
  w.view.onItemChange(...args.slice(1));
  assert.equal(w.calls.updateEquipCell, 0, 'u=-1 ⇒ onItemChange 不触发 equipTab.selectIndexWithNotify');
  assert.equal(w.calls.updatePlayer, 0, 'u=-1 ⇒ updatePlayer 不被调用');
  assert.equal(w.icons.length, 0, '装备页不重画 ⇒ 一个图标请求都不发（对上 20H 的 3h 零请求）');
});

test('b20i-client :: 新帧（uptList）⇒ u=3 ⇒ onItemChange → selectIndexWithNotify → updateEquipCell + updatePlayer', { skip: SKIP }, () => {
  const w = buildWorld();
  w.seed();
  w.mgr.changeItemInfo(JSON.parse(JSON.stringify(NEW_FRAME)));
  const args = w.emitted[0];
  assert.equal(args[2], w.ItemIndex.bodyEquip2, 'upt 支按 tarIndexX=3 命中 bodyEquip2 ⇒ u=3');
  w.view.onItemChange(...args.slice(1));
  assert.equal(w.calls.updateEquipCell, 1, '装备页必须重画一次（updateEquipCell）');
  assert.equal(w.calls.updatePlayer, 1, '人物模型必须重刷一次（updatePlayer）');
  assert.equal(w.calls.updateEquipIndexStatus, 1, 'onEquipTabEvent 的配套刷新也走到了');
});

test('b20i-client :: upt 帧后装备页格子拿到新对象 ⇒ 重新 setIcon/loadIconImg（不再永久空白）', { skip: SKIP }, () => {
  const w = buildWorld();
  w.seed();
  w.mgr.changeItemInfo(JSON.parse(JSON.stringify(NEW_FRAME)));
  w.view.onItemChange(...w.emitted[0].slice(1));
  // 装备页第 10 格：新帧把 F01010027 的**帧对象**写进 itemsInfo[3][10] ⇒ dataSource 换了身份
  const cell = w.children[10].ItemCell;
  assert.equal(cell.dataSource?.uuid, 'new', '格 10 的 dataSource 是帧里那条（新对象）');
  assert.ok(w.icons.some((u) => u.endsWith('itemicon/F01010027.png')), '格 10 重新请求了新装备图标：' + JSON.stringify(w.icons));
  // 背包格（4#18 = 换下的 F02000027）同样拿到帧对象 ⇒ 下一次 init 会重新 setIcon
  const bagItem = w.mgr.itemsInfo[4][18];
  assert.equal(bagItem.uuid, 'old', 'F02000027 被换到 4#18 且是帧对象');
  const c2 = w.children[0].ItemCell;
  c2.init(bagItem, { isShowLv: true, isShowShowHuanHua: true, isShowStart: true });
  assert.ok(w.icons.some((u) => u.endsWith('itemicon/F01000027.png')), 'F02000027 的格子重新请求 itemicon/F01000027.png：' + JSON.stringify(w.icons));
});

test('b20i-client :: 反证 20H 永久空白机制（池复用同对象 init ⇒ 早退、0 次图标请求）', { skip: SKIP }, () => {
  const w = buildWorld();
  w.seed();
  const cell = w.children[0].ItemCell;
  const sameObj = { tempId: 'F02000027', uuid: 'old', count: 1 };
  cell.init(sameObj, { isShowLv: true });
  const first = w.icons.length;
  assert.ok(first > 0, '首次 init 必须发一次图标请求');
  // 模拟对象池：unuse() 只关节点 + 清 spriteFrame，**不清 dataSource**
  cell.icon.spriteFrame = null;
  cell.node.active = false;
  cell.init(sameObj, { isShowLv: true });
  assert.equal(w.icons.length, first, '同 dataSource 再 init 直接早退 ⇒ 不重发图标请求（一次失败即永久空白）');
});
