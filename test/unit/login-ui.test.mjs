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

/** 极简 cc 假实现：只要补丁真正用到的 API。 */
function makeCC(log) {
  class FakeLabel { constructor() { this.string = ''; } }
  class FakeEditBox {
    constructor(node) { this.node = node; this.string = ''; this.maxLength = 0; this.inputFlag = -1; }
    getComponent(C) { return this; }
  }
  FakeEditBox.InputFlag = { PASSWORD: 0, DEFAULT: 5 };
  class FakeButton { constructor() { this.interactable = true; this.clickEvents = [{}]; } }
  class FakeNode {
    constructor(name) {
      this.name = name; this.active = true; this.children = []; this.parent = null;
      this.position = { x: 0, y: 0, z: 0 };
      this.handlers = {}; this.comps = {};
    }
    setPosition(x, y, z) { this.position = { x, y, z }; }
    getChildByName(n) { return this.children.find((c) => c.name === n) ?? null; }
    getComponent(C) { return this.comps[C && C.__id] ?? null; }
    on(evt, fn, target) { (this.handlers[evt] ||= []).push(fn.bind(target)); }
    emit(evt) { for (const f of this.handlers[evt] ?? []) f(); }
    addChild(c) { c.parent = this; this.children.push(c); return c; }
  }
  FakeNode.EventType = { TOUCH_END: 'touch-end' };
  class FakeComponent { }
  FakeComponent.__id = 'Component';
  return {
    Node: FakeNode, Label: FakeLabel, EditBox: FakeEditBox, Button: FakeButton,
    Component: FakeComponent,
    instantiate(node) {
      const copy = new FakeNode(node.name);
      copy.position = { ...node.position };
      copy.children = node.children.map((c) => { const n = new FakeNode(c.name); n.parent = copy; n.comps = { ...c.comps }; return n; });
      log.push('instantiate:' + node.name);
      return copy;
    },
    FakeNode,
  };
}

/** 造一个 LogInTest 实例：只放补丁真正读的字段。 */
function makeInstance(cc, opts = {}) {
  const parent = new cc.FakeNode('root');
  const accNode = parent.addChild(new cc.FakeNode('txtAccount'));
  accNode.comps = { Label: null };
  const accComp = new cc.EditBox(accNode); accComp.string = ''; accNode.comps[cc.EditBox.__id ?? 'EditBox'] = accComp;
  accNode.position = { x: 12.807, y: -447.89, z: 0 };
  const ph = accNode.addChild(new cc.FakeNode('PLACEHOLDER_LABEL'));
  const phLabel = new cc.Label(); phLabel.string = '输入账号'; ph.comps[cc.Label.__id ?? 'Label'] = phLabel;

  const parNode = parent.addChild(new cc.FakeNode('txtPar'));
  const parComp = new cc.EditBox(parNode); parComp.string = '127.0.0.1:9100&tok&xgame&1';
  parNode.comps[cc.EditBox.__id ?? 'EditBox'] = parComp;

  const btnNode = parent.addChild(new cc.FakeNode('btnLogin'));
  btnNode.position = { x: 0, y: -505.88, z: 0 };
  const btn = new cc.Button(); btnNode.comps[cc.Button.__id ?? 'Button'] = btn;
  const btnLabel = new cc.Label(); btnLabel.string = '登录';
  btnNode.addChild(new cc.FakeNode('Label')).comps[cc.Label.__id ?? 'Label'] = btnLabel;

  const errNode = parent.addChild(new cc.FakeNode('lbError'));
  const errLabel = new cc.Label(); errLabel.string = ''; errNode.comps[cc.Label.__id ?? 'Label'] = errLabel;
  errNode.active = false; errNode.isValid = true;

  const inst = {
    txtAccount: accComp, txtPar: parComp, btnLogin: btn, lbError: errLabel,
    node: parent, lbErrorNode: errNode,
  };
  // lbError 是 Label，补丁里用 this.lbError.node.active —— Label.node 指回自己的节点
  errLabel.node = errNode;
  btnNode.node = btnNode;
  return { inst, parent, accNode, parNode, btnNode, errNode };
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

test('Patch L: 密码框的 placeholder 先摘掉 i18n 组件再写文案', { skip: SKIP && '缺少官方 update_res' }, () => {
  // 背景（真机才会暴露的坑）：txtAccount 的 PLACEHOLDER_LABEL 上挂着官方 i18n 组件 LabelCustomComp，
  // 它在节点首次激活的 __preload 里用 textKey 覆盖 Label.string；而 EditBox._updateLabels 在
  // string 置空时正好会激活 PLACEHOLDER_LABEL。若顺序反了，密码框的占位符会变回「输入账号」。
  const block = methodBlock(bundle);
  const removeAt = block.indexOf('removeComponent');
  const setPwAt = block.indexOf('pw.string=');
  const parentAt = block.indexOf('pwNode.parent=');
  assert.notEqual(removeAt, -1, '没有摘掉 LabelCustomComp，占位符会被 i18n 覆盖回「输入账号」');
  assert.notEqual(setPwAt, -1, '没有设置 pw.string');
  assert.notEqual(parentAt, -1, '没有挂 parent');
  // 关键：挂 parent 会立刻激活节点并跑 i18n 的 __preload，所以摘除必须早于挂 parent
  assert.ok(removeAt < parentAt, '摘 i18n 必须发生在 pwNode.parent= 之前（挂 parent 即激活）');
  assert.ok(parentAt < setPwAt, '先挂 parent 再写 string（EditBox._updateLabels 依赖激活后状态）');
  assert.match(block, /LabelCustomComp/, '摘除判断要按 LabelCustomComp 类名');
  // 兜底：下一帧再写一次（激活可能由 parent 赋值触发，早于本行）
  assert.ok(block.includes('scheduleOnce(()=>{if(ph&&ph.isValid)'), '缺少下一帧兜底重写');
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
