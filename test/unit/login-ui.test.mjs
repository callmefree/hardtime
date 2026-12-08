// Batch 16A：登录界面补丁的行为单测（不依赖真机、不依赖引擎）。
//
// 做法：从打好的 hotfix bundle 里切出 LogInTest 的 __ht* 方法体，塞进一个 class，
// 用一个最小 cc 假实现（Node/instantiate/EditBox/Label/Button/EventType）跑真逻辑，
// 断言「注册/登录按钮怎么发请求、错误怎么显示、通过后怎么写 accountId 并进场景」。
//
// 为什么要这样测：补丁是字符串注入到 9.8MB 的 bundle 里，语法错只有真机才炸；
// 这里用 node 直接把注入结果编译执行，语法错与逻辑错都在 CI 阶段红。
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC_INDEX = join(ROOT, 'backups/official-full-20261123/files/update_res/assets/script/index.js');
const PATCH = join(ROOT, 'tools/realdevice/patch-login-ui.py');
// 同 account-api：不能写死 /workspace（CI runner 上没有），用 os.tmpdir()。
const TMP = join(tmpdir(), 'hardtime-b16a-login-ui');

/** 用 patch-login-ui.py 打一份补丁后的 index.js，返回文本（缓存到 TMP）。 */
function patchedBundle() {
  if (!existsSync(SRC_INDEX)) return null;
  mkdirSync(TMP, { recursive: true });
  const out = join(TMP, 'index-patched.js');
  const py = [
    'import importlib.util, io, sys',
    `spec = importlib.util.spec_from_file_location("plui", ${JSON.stringify(PATCH)})`,
    'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
    `t = io.open(${JSON.stringify(SRC_INDEX)}, encoding="utf-8").read()`,
    'out = m.apply_login_ui(t, "http://127.0.0.1:9100", False)',
    `io.open(${JSON.stringify(out)}, "w", encoding="utf-8").write(out)`,
    'print("PATCHED", len(out))',
  ].join('\n');
  execFileSync('python3', ['-c', py], { stdio: 'pipe' });
  return readFileSync(out, 'utf8');
}

/** 从 bundle 里切出 __ht* 方法块（到 showError 为止）。 */
function methodBlock(bundle) {
  const start = bundle.indexOf('__htBuildLogin(){');
  assert.notEqual(start, -1, 'bundle 里找不到 __htBuildLogin（Patch L 没打上）');
  const end = bundle.indexOf('showError(t){this.lbError', start);
  assert.notEqual(end, -1, 'bundle 里找不到 __ht* 方法块的结束锚点');
  return bundle.slice(start, end);
}

/** 极简 cc 假实现：只要补丁真正用到的 API（16C 起含 Widget/UITransform/_components/color）。 */
function makeCC(log) {
  class FakeColor { constructor(r, g, b, a) { this.r = r; this.g = g; this.b = b; this.a = a; } }
  // Batch 20K：最小 localStorage（键值一律按字符串存，与 cc.sys.localStorage 的 getItem/setItem 语义一致）
  const map = new Map();
  const fakeStore = {
    map,
    getItem(k) { const s = String(k); return map.has(s) ? map.get(s) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
  };
  class FakeLabel {
    constructor() { this.string = ''; this.overflow = 0; this.enableWrapText = true; this.node = null; }
    static Overflow = undefined; // 由外部按需挂
  }
  FakeLabel.Overflow = { NONE: 0, CLAMP: 1, SHRINK: 2, RESIZE_HEIGHT: 3 };
  FakeLabel.__id = 'Label';
  class FakeEditBox {
    constructor(node) { this.node = node; this.string = ''; this.maxLength = 0; this.inputFlag = -1; this.placeholderLabel = null; this._placeholderLabel = null; }
    getComponent(C) { return this; }
    _updateLabels() { this.updated = true; }
  }
  FakeEditBox.InputFlag = { PASSWORD: 0, DEFAULT: 5 };
  FakeEditBox.__id = 'EditBox';
  class FakeButton { constructor() { this.interactable = true; this.clickEvents = [{}]; } }
  FakeButton.__id = 'Button';
  class FakeWidget { constructor() { this.enabled = true; this.alignFlags = 45; } }
  FakeWidget.__id = 'Widget';
  class FakeUIObj { constructor() { this.width = 240; this.height = 40; } setContentSize(w, h) { this.width = w; this.height = h; } }
  class FakeNode {
    constructor(name) {
      this.name = name; this.active = true; this.children = []; this._parent = null;
      this.position = { x: 0, y: 0, z: 0 };
      this.handlers = {}; this.comps = {}; this._components = []; this.isValid = true;
      this._uiProps = { uiTransformComp: new FakeUIObj() };
      this.color = new FakeColor(255, 255, 255, 255);
    }
    // 真引擎里 node.parent= 会挂到父节点 children 末尾；补丁正是这么挂克隆节点的，假实现要跟上
    get parent() { return this._parent; }
    set parent(p) {
      if (this._parent === p) return;
      if (this._parent) { const i = this._parent.children.indexOf(this); if (i >= 0) this._parent.children.splice(i, 1); }
      this._parent = p;
      if (p && !p.children.includes(this)) p.children.push(this);
    }
    setPosition(x, y, z) { this.position = { x, y, z }; }
    getChildByName(n) { return this.children.find((c) => c.name === n) ?? null; }
    getComponent(C) { return this.comps[C && C.__id] ?? null; }
    getComponents(C) { return this._components.filter((c) => !C || c instanceof C); }
    removeComponent(c) { const i = this._components.indexOf(c); if (i >= 0) this._components.splice(i, 1); return true; }
    on(evt, fn, target) { (this.handlers[evt] ||= []).push(fn.bind(target)); }
    emit(evt) { for (const f of this.handlers[evt] ?? []) f(); }
    addChild(c) { c.parent = this; return c; }
  }
  FakeNode.EventType = { TOUCH_END: 'touch-end' };
  class FakeComponent { }
  FakeComponent.__id = 'Component';
  const cloneNode = (node, parent) => {
    const copy = new FakeNode(node.name);
    copy.position = { ...node.position };
    copy.active = node.active;
    copy._uiProps.uiTransformComp.width = node._uiProps.uiTransformComp.width;
    copy._uiProps.uiTransformComp.height = node._uiProps.uiTransformComp.height;
    copy.parent = parent;
    for (const c of node._components) {
      let cc2;
      if (c instanceof FakeEditBox) { cc2 = new FakeEditBox(copy); cc2.string = c.string; cc2.inputFlag = c.inputFlag; }
      else if (c instanceof FakeLabel) { cc2 = new FakeLabel(); cc2.string = c.string; cc2.node = copy; }
      else if (c instanceof FakeWidget) { cc2 = new FakeWidget(); }
      else if (c instanceof FakeButton) { cc2 = new FakeButton(); cc2.clickEvents = c.clickEvents.slice(); }
      else { cc2 = new FakeComponent(); }
      copy._components.push(cc2);
      if (cc2.__proto__ && cc2.constructor && cc2.constructor.__id) copy.comps[cc2.constructor.__id] = cc2;
    }
    copy.children = node.children.map((c) => cloneNode(c, copy));
    // 重新指向克隆体内部的占位 Label
    const eb = copy.comps.EditBox;
    if (eb) { const ph = copy.children.find((c) => c.name === 'PLACEHOLDER_LABEL'); eb.placeholderLabel = ph ? ph.comps.Label : null; }
    log.push('instantiate:' + node.name);
    return copy;
  };
  return {
    Node: FakeNode, Label: FakeLabel, EditBox: FakeEditBox, Button: FakeButton,
    Widget: FakeWidget, Component: FakeComponent, color: FakeColor,
    instantiate(node) { return cloneNode(node, null); },
    // Batch 20K：官服 LoginTest 用 cc.sys.localStorage 存 lastAccount（h.localStorage），
    // 记住密码也必须走同一个存储，所以假 cc 要提供它。
    sys: { localStorage: fakeStore },
    store: fakeStore,
    FakeNode, FakeWidget, FakeColor,
  };
}

/** 造一个 LogInTest 实例：只放补丁真正读的字段（16C 起带 Widget / 占位 Label / svrList）。 */
function makeInstance(cc, opts = {}) {
  const parent = new cc.FakeNode('root');
  parent._uiProps.uiTransformComp.setContentSize(750, 1334);

  // txtAccount：UITransform + Widget + EditBox，子节点「Label（账号：）」+「PLACEHOLDER_LABEL」
  const accNode = parent.addChild(new cc.FakeNode('txtAccount'));
  accNode.position = { x: 12.807, y: -447.89, z: 0 };
  const accComp = new cc.EditBox(accNode); accComp.string = '';
  const accWidget = new cc.FakeWidget();
  accNode._components = [accWidget, accComp];
  accNode.comps = { EditBox: accComp };
  const capLabel = new cc.Label(); capLabel.string = '账号：';
  const capNode = accNode.addChild(new cc.FakeNode('Label'));
  capLabel.node = capNode; capNode.comps = { Label: capLabel }; capNode._components = [capLabel];
  const ph = accNode.addChild(new cc.FakeNode('PLACEHOLDER_LABEL'));
  const phLabel = new cc.Label(); phLabel.string = '输入账号';
  phLabel.node = ph; ph.comps = { Label: phLabel }; ph._components = [phLabel];
  accComp.placeholderLabel = phLabel;

  const parNode = parent.addChild(new cc.FakeNode('txtPar'));
  parNode.position = { x: 13.661, y: -399.224, z: 0 };
  const parComp = new cc.EditBox(parNode); parComp.string = '127.0.0.1:9100&tok&xgame&1';
  parNode._components = [parComp]; parNode.comps = { EditBox: parComp };

  const btnNode = parent.addChild(new cc.FakeNode('btnLogin'));
  btnNode.position = { x: 0, y: -505.88, z: 0 };
  const btn = new cc.Button(); btn.node = btnNode;
  const btnWidget = new cc.FakeWidget();
  btnNode._components = [btnWidget, btn];
  btnNode.comps = { Button: btn };
  const btnLabel = new cc.Label(); btnLabel.string = '登录';
  const btnLabelNode = btnNode.addChild(new cc.FakeNode('Label'));
  btnLabel.node = btnLabelNode; btnLabelNode.comps = { Label: btnLabel }; btnLabelNode._components = [btnLabel];

  const errNode = parent.addChild(new cc.FakeNode('lbError'));
  const errLabel = new cc.Label(); errLabel.string = '';
  errLabel.node = errNode; errNode.comps = { Label: errLabel }; errNode._components = [errLabel];
  errNode.active = false;

  const svrListNode = parent.addChild(new cc.FakeNode('svrList'));
  const inst = {
    txtAccount: accComp, txtPar: parComp, btnLogin: btn, lbError: errLabel,
    svrList: { node: svrListNode }, node: parent,
    scheduleOnce(fn) { this.__scheduled = fn; },
  };
  return { inst, parent, accNode, parNode, btnNode, errNode, svrListNode, phLabel };
}

const bundle = patchedBundle();
const SKIP = !bundle;

test('Patch L: 补丁后的 bundle 语法可编译', { skip: SKIP && '缺少官方 update_res（CI 无此文件）' }, () => {
  mkdirSync(TMP, { recursive: true });
  const f = join(TMP, 'syntax-check.js');
  writeFileSync(f, bundle);
  execFileSync(process.execPath, ['--check', f]);
});

test('Patch L: onLoad 会建 密码框与注册按钮，并藏起 txtPar', { skip: SKIP && '缺少官方 update_res' }, () => {
  const block = methodBlock(bundle);
  assert.match(block, /txtPassword/, '没有建密码框');
  assert.match(block, /btnRegister/, '没有建注册按钮');
  assert.match(block, /txtPar\.node\.active=!1/, '没有藏起 txtPar');
  assert.match(block, /__htPost\("\/api\/account\/register"/, '注册没有走 /api/account/register');
  assert.match(block, /__htPost\("\/api\/account\/login"/, '登录没有走 /api/account/login');
});

test('Patch L: 占位文案走 EditBox.placeholderLabel，且先摘 i18n 再写文案', { skip: SKIP && '缺少官方 update_res' }, () => {
  // 背景（真机才会暴露的坑）：16A 用 getChildByName("PLACEHOLDER_LABEL") 取占位节点，
  // 但引擎只在「场景没给 EditBox 指定占位 Label」时才建这个名字的子节点（cc.js _updatePlaceholderLabel），
  // loginTest 已显式赋值 ⇒ 取到 null ⇒ 既没摘 i18n 也没写文案，占位符显示成 i18n 键 UIFANYI000005。
  const block = methodBlock(bundle);
  assert.match(block, /eb\.placeholderLabel\|\|eb\._placeholderLabel/, '没有走 placeholderLabel 取占位 Label');
  assert.ok(!block.includes('getChildByName("PLACEHOLDER_LABEL")'), '又回去按 PLACEHOLDER_LABEL 子节点名取占位 Label 了');
  assert.match(block, /typeof c\.textKey==="string"/, '摘 i18n 要按 textKey 属性认（类名会被压缩）');
  const setPhAt = block.indexOf('const setPh=');
  assert.notEqual(setPhAt, -1, '没有 setPh');
  const seg = block.slice(setPhAt, setPhAt + 400);
  assert.ok(seg.indexOf('noI18n(l.node)') < seg.indexOf('l.string=t'), '必须先摘 i18n 再写文案');
});

test('Patch L: 克隆/移动前先摘 Widget，否则下一帧被 _widgetManager 弹回设计位', { skip: SKIP && '缺少官方 update_res' }, () => {
  // 真机证据（16C）：onLoad 设 acc=(0,-448.7) btn=(-56,-562.7)，下一帧全被对齐回 acc=(12.8,-447.6) btn=(0,-505.5)
  // ⇒ 克隆的密码框与账号框完全重合、btnRegister 与 btnLogin 完全重合（只看到「注册」）。
  const block = methodBlock(bundle);
  assert.match(block, /getComponents\(C\.Widget\)/, '没有按 cc.Widget 摘 Widget 组件');
  assert.ok(block.includes('removeComponent'), '没有真正摘掉组件');
  const dropAt = block.indexOf('drop(accN)');
  assert.notEqual(dropAt, -1, 'accN 没走 drop（它自己也要摘，否则 setPosition 会被弹回）');
  const layoutAt = block.indexOf('__htLayout(0)');
  assert.ok(dropAt < layoutAt, '摘 Widget 必须早于布局');
  assert.ok(block.includes('scheduleOnce(()=>{this.__htLayout(1);this.__htRestorePw()}'),
    '缺少下一帧幂等重排兜底（Batch 20K 起同一趟还要回填密码）');
});

test('Patch L: __htBuildLogin 在假 cc 上真的跑通，两框两按钮落在预期坐标、开发服列表被隐藏', { skip: SKIP && '缺少官方 update_res' }, () => {
  const log = [];
  const cc = makeCC(log);
  globalThis.cc = cc;
  const { inst, parent, accNode, btnNode, svrListNode } = makeInstance(cc);
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  o.__htBuildLogin();

  const names = parent.children.map((c) => c.name);
  assert.ok(names.includes('txtPassword'), '没有建出 txtPassword');
  assert.ok(names.includes('btnRegister'), '没有建出 btnRegister');
  const pwNode = parent.getChildByName('txtPassword');
  const regNode = parent.getChildByName('btnRegister');

  // Widget 必须被摘掉（否则真机上下一帧被弹回原位）
  assert.equal(accNode.getComponents(cc.Widget).length, 0, 'txtAccount 的 Widget 没摘');
  assert.equal(btnNode.getComponents(cc.Widget).length, 0, 'btnLogin 的 Widget 没摘');
  assert.equal(pwNode.getComponents(cc.Widget).length, 0, 'txtPassword 的 Widget 没摘');
  assert.equal(regNode.getComponents(cc.Widget).length, 0, 'btnRegister 的 Widget 没摘');

  // 布局：账号框 (0,-447.89) → 密码框 -56 → 两按钮 -114 并排 ±56
  assert.equal(accNode.position.y, -447.89);
  assert.equal(pwNode.position.y, -447.89 - 56);
  assert.equal(btnNode.position.x, -56);
  assert.equal(regNode.position.x, 56);
  assert.equal(btnNode.position.y, -447.89 - 114);
  assert.equal(regNode.position.y, -447.89 - 114);

  // 开发服列表隐藏 + txtPar 隐藏（票据载体）
  assert.equal(svrListNode.active, false, 'svrList 没隐藏');
  assert.equal(parent.getChildByName('txtPar').active, false, 'txtPar 没隐藏');

  // 占位文案写进去了，且不再含 i18n 键
  assert.equal(accNode.getComponent(cc.EditBox).placeholderLabel.string, '账号 3-16 位字母数字');
  assert.equal(pwNode.getComponent(cc.EditBox).placeholderLabel.string, '密码 6-32 位');
  assert.equal(pwNode.getComponent(cc.EditBox).inputFlag, cc.EditBox.InputFlag.PASSWORD, '密码框没有 PASSWORD 掩码');

  // 按钮文案
  assert.equal(btnNode.getChildByName('Label').getComponent(cc.Label).string, '登录');
  assert.equal(regNode.getChildByName('Label').getComponent(cc.Label).string, '注册');

  // 注册按钮点击走 __htRegister（不残留官方 onEnterGame 的 clickEvents）
  assert.deepEqual(regNode.getComponent(cc.Button).clickEvents, []);
  assert.ok((regNode.handlers['touch-end'] || []).length > 0, '注册按钮没挂 TOUCH_END');

  // 幂等：下一帧再排一遍，坐标不变
  assert.equal(typeof o.__scheduled, 'function', '缺少下一帧兜底重排');
  o.__scheduled();
  assert.equal(pwNode.position.y, -447.89 - 56);
  assert.equal(regNode.position.x, 56);
});

test('Patch L: onEnterGame 改成先校验（不再直接进场景）', { skip: SKIP && '缺少官方 update_res' }, () => {
  assert.match(bundle, /onEnterGame\(t\)\{return this\.__htLogin\(\)\}/, 'onEnterGame 没有改成前置校验');
  assert.match(bundle, /__htEnterOriginal\(t\)\{if\(!this\.txtAccount\.string\)/, '原 onEnterGame 没有被保留成 __htEnterOriginal');
});

test('Patch L: 通用包不自动选角（保留官方选角页）', { skip: SKIP && '缺少官方 update_res' }, () => {
  assert.ok(!bundle.includes('l.selectedRoleId=l.selectedRoleList[0].id,this.login()'), 'Patch K 自动选角仍在');
  assert.ok(bundle.includes('enterRoleDlg(){l.selectedRoleList.length>0?n.instance.showDlg(c.HomeEnterDlg)'), '官方选角页没有恢复');
});

test('Patch L: __htRegister 拦下非法账号/短密码，不发请求', { skip: SKIP && '缺少官方 update_res' }, () => {
  const log = [];
  const cc = makeCC(log);
  globalThis.cc = cc;
  const { inst, accNode } = makeInstance(cc);
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  const errs = [];
  o.__htError = (m) => errs.push(m);
  const posts = [];
  o.__htPost = (p, b) => posts.push({ p, b });
  accNode.comps.EditBox.string = 'ab';           // 太短
  o.__htRegister();
  accNode.comps.EditBox.string = 'bad name!';    // 非法字符
  o.__htRegister();
  accNode.comps.EditBox.string = 'alice';
  o.txtPassword = { string: '123' };             // 密码太短
  o.__htRegister();
  assert.equal(posts.length, 0, '非法输入不应发请求');
  assert.equal(errs.length, 3, '三次非法输入都应给出提示');
  assert.match(errs[0], /3-16/);
  assert.match(errs[1], /3-16/);
  assert.match(errs[2], /6-32/);
});

test('Patch L: __htRegister 合法输入走 /api/account/register 并带 pw2', { skip: SKIP && '缺少官方 update_res' }, () => {
  const log = [];
  const cc = makeCC(log);
  globalThis.cc = cc;
  const { inst, accNode } = makeInstance(cc);
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  o.__htError = () => {};
  o.__htBusy = () => {};
  o.__htEnterOriginal = () => { o.__entered = true; };
  const posts = [];
  o.__htPost = (p, b, cb) => { posts.push({ p, b }); cb({ ok: true, code: 'OK', legacyAdopted: false }); };
  accNode.comps.EditBox.string = 'alice';
  o.txtPassword = { string: 'secret123' };
  o.__htRegister();
  assert.equal(posts.length, 1);
  assert.equal(posts[0].p, '/api/account/register');
  assert.equal(posts[0].b.accId, 'alice');
  assert.equal(posts[0].b.pw, 'secret123');
  assert.equal(posts[0].b.pw2, 'secret123');
  assert.equal(o.__entered, true, '注册成功后应进游戏');
});

test('Patch L: 服务端拒绝时把中文 msg 显示到 lbError，且不进游戏', { skip: SKIP && '缺少官方 update_res' }, () => {
  const log = [];
  const cc = makeCC(log);
  globalThis.cc = cc;
  const { inst, accNode } = makeInstance(cc);
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  o.__htBusy = () => {};
  o.__htEnterOriginal = () => { o.__entered = true; };
  o.__htPost = (p, b, cb) => cb({ ok: false, code: 'ACC_EXISTS', msg: '账号已存在' });
  accNode.comps.EditBox.string = 'alice';
  o.txtPassword = { string: 'secret123' };
  o.__htRegister();
  assert.equal(o.lbError.string, '账号已存在');
  assert.equal(o.lbError.node.active, true);
  assert.equal(o.__entered, undefined, '失败不应进游戏');
});

test('Patch L: __htLogin 校验通过后把 accId 写进 PlatformManager 并进 main', { skip: SKIP && '缺少官方 update_res' }, () => {
  const log = [];
  const cc = makeCC(log);
  globalThis.cc = cc;
  const { inst, accNode } = makeInstance(cc);
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  o.__htBusy = () => {};
  const ticket = 'b'.repeat(64);
  o.__htPost = (p, b, cb) => cb({ ok: true, code: 'OK', ticket });
  o.__htEnterOriginal = () => { o.__entered = true; };
  accNode.comps.EditBox.string = 'alice';
  o.txtPassword = { string: 'secret123' };
  o.__htLogin();
  assert.equal(o.__entered, true, '校验通过后必须走原 onEnterGame（写号 + 进 main）');
  // Batch 16B：票据写回隐藏 txtPar 的第 2 段，原 onEnterGame 解析后进 PlatformManager.token，
  // NetClient.loginCheckReq 原样带进 C2S_1。IP/PID/ServerID 三段必须保持原样。
  const parts = String(o.txtPar.string).split('&');
  assert.equal(parts[1], ticket, '票据没有写进 txtPar 第 2 段');
  assert.equal(parts[0], '127.0.0.1:9100', 'txtPar 的 IP 段被破坏');
  assert.equal(parts[2], 'xgame');
  assert.equal(parts[3], '1');
  // __htEnterOriginal 是原 onEnterGame：真正写 accountId / 进场景，补丁没有改它
  assert.ok(bundle.includes('I.accountId=this.txtAccount.string'), '原 onEnterGame 的写号逻辑被改掉了');
});

// ===== Batch 20K：登录页记住账号密码 =====

/** 造一个已登录成功的假环境：返回实例、假 cc 与 store。 */
function loginOnce(cc, acc, pw) {
  const { inst, accNode } = makeInstance(cc);
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  o.__htBusy = () => {};
  o.__htError = (m) => { o.err = m; };
  o.__htEnterOriginal = () => { o.entered = true; };
  o.__htPost = (p, b, cb) => cb({ ok: true, code: 'OK', ticket: 'c'.repeat(64) });
  accNode.comps.EditBox.string = acc;
  o.txtPassword = { string: pw };
  o.__htLogin();
  return { o, accNode };
}

test('Patch L/20K: 登录成功后把账号密码写进 cc.sys.localStorage（与官服 lastAccount 同一存储）', { skip: SKIP && '缺少官方 update_res' }, () => {
  const cc = makeCC([]);
  globalThis.cc = cc;
  const { o } = loginOnce(cc, 'alice', 'secret123');
  assert.equal(o.entered, true, '记住功能不能挡住登录');
  assert.equal(cc.store.getItem('ht20kPw.alice'), 'secret123', '密码没写进本地存储');
  assert.equal(cc.store.getItem('ht20kLast'), 'alice', '没记住上次账号');
  // 缺省不写勾选位 = 默认勾上（老包升级上来也是「勾上」）
  assert.equal(cc.store.getItem('ht20kRem'), null, '默认不该显式写 ht20kRem=0/1');
  assert.equal(o.__htRememberOn(), true, '默认必须勾上「记住密码」');
});

test('Patch L/20K: 重开 App 后自动回填账号与密码（官服 onLoad 之后的一趟）', { skip: SKIP && '缺少官方 update_res' }, () => {
  const cc = makeCC([]);
  globalThis.cc = cc;
  loginOnce(cc, 'alice', 'secret123');

  // 第二次启动：官服 onLoad 已按 lastAccount 填好账号框（h.localStorage.getItem("lastAccount")）
  const { inst, accNode } = makeInstance(cc);
  accNode.comps.EditBox.string = 'alice';
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  o.__htBuildLogin();
  assert.equal(typeof o.__scheduled, 'function', '缺少下一帧回调（回填就挂在这里）');
  o.__scheduled();                       // 下一帧：layout#1 + __htRestorePw
  assert.equal(o.txtPassword.string, 'secret123', '重开后密码没回填');
  assert.equal(o.txtAccount.string, 'alice', '账号被改坏');
  // 不自动登录：只回填，点「登录」才走网络
  assert.equal(o.entered, undefined, '回填不该自动登录');
});

test('Patch L/20K: 上次成功过、但官服 lastAccount 丢了 —— 用 ht20kLast 把账号也填回去', { skip: SKIP && '缺少官方 update_res' }, () => {
  const cc = makeCC([]);
  globalThis.cc = cc;
  loginOnce(cc, 'alice', 'secret123');
  const { inst, accNode } = makeInstance(cc);
  accNode.comps.EditBox.string = '';     // lastAccount 为空
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  o.__htBuildLogin();
  o.__scheduled();
  assert.equal(o.txtAccount.string, 'alice', '账号没从 ht20kLast 回填');
  assert.equal(o.txtPassword.string, 'secret123');
});

test('Patch L/20K: 勾选框默认勾上、点一下取消（不再保存，并清掉已存的密码）', { skip: SKIP && '缺少官方 update_res' }, () => {
  const cc = makeCC([]);
  globalThis.cc = cc;
  const { inst, parent, accNode } = makeInstance(cc);
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  o.__htBuildLogin();
  const remN = parent.getChildByName('btnRemember');
  assert.ok(remN, '没有建出「记住密码」勾选节点');
  assert.equal(remN.getChildByName('Label').getComponent(cc.Label).string, '[x] 记住密码', '默认没有勾上');
  assert.ok((remN.handlers['touch-end'] || []).length > 0, '勾选节点没挂 TOUCH_END');
  assert.equal(remN.position.x, 0);
  assert.equal(remN.position.y, -447.89 - 160, '勾选行没排在按钮下面一行');

  // 先给 alice 存一份，再取消勾选 ⇒ 必须当场删掉
  loginOnce(cc, 'alice', 'secret123');
  assert.equal(cc.store.getItem('ht20kPw.alice'), 'secret123');
  accNode.comps.EditBox.string = 'alice';
  remN.emit('touch-end');
  assert.equal(cc.store.getItem('ht20kRem'), '0', '取消勾选没落盘');
  assert.equal(cc.store.getItem('ht20kPw.alice'), null, '取消勾选后已存的密码没清掉');
  assert.equal(remN.getChildByName('Label').getComponent(cc.Label).string, '[ ] 记住密码', '取消后文案没变');

  // 取消状态下再登录一次：不许再写盘
  loginOnce(cc, 'bob', 'pw123456');
  assert.equal(cc.store.getItem('ht20kPw.bob'), null, '取消勾选后登录仍在存密码');
});

test('Patch L/20K: 没有 cc.sys.localStorage 时退化成「不记」，不影响登录', { skip: SKIP && '缺少官方 update_res' }, () => {
  const cc = makeCC([]);
  delete cc.sys;
  globalThis.cc = cc;
  const { inst, accNode } = makeInstance(cc);
  const Klass = new Function('return class {' + methodBlock(bundle) + '}')();
  const o = Object.assign(new Klass(), inst);
  o.__htBusy = () => {};
  o.__htError = (m) => { o.err = m; };
  o.__htEnterOriginal = () => { o.entered = true; };
  o.__htPost = (p, b, cb) => cb({ ok: true, code: 'OK' });
  accNode.comps.EditBox.string = 'alice';
  o.txtPassword = { string: 'pw123456' };
  assert.equal(o.__htRememberOn(), true, '无存储时勾选态按「勾上」显示');
  o.__htLogin();
  assert.equal(o.entered, true, '没有本地存储也必须能登录');
});
