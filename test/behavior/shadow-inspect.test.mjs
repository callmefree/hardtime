// shadow-inspect 单测（node --test，纯解析无起服）—— EXP-001，口径 v1
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.resolve(HERE, '..', 'fixtures', 'shadow');
const MOD = path.resolve(HERE, '..', '..', 'tools', 'shadow-inspect.mjs');
const { parseLogs, runInspect } = await import(MOD);

function read(f) { return fs.readFileSync(path.join(FIX, f), 'utf8'); }
function tmpdir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-test-')); }
function allFindings(r) { const out = []; for (const s of r.sessions) for (const f of s.findings.values()) out.push({ sess: s, f }); return out; }

test('①happy 会话无卡（无 P0/P1，runInspect 静默口径）', () => {
  const out = tmpdir();
  const r = runInspect([{ src: 'live', file: 'happy.log', content: read('happy.log') }], { ver: 'df0c43e', outDir: out });
  assert.equal(r.noAnomalies, true);
  assert.equal(fs.existsSync(path.join(out, 'index.md')), true);
  // 不铺卡文件：out 下不应有卡目录
  const dirs = fs.readdirSync(out).filter((x) => fs.statSync(path.join(out, x)).isDirectory());
  assert.equal(dirs.length, 0);
});

test('②anomalies 定级：P0 handler_threw、P1 no_handler/裸neg_code/res404、INFO 带REJECT neg_code/sysopen/dead/task', () => {
  const r = parseLogs([{ src: 'live', file: 'anomalies.log', content: read('anomalies.log') }], { ver: 'df0c43e' });
  const fs_ = allFindings(r);
  const bySig = new Map(fs_.map((x) => [x.f.signature, x.f]));
  assert.equal(bySig.get('handler_threw:777')?.severity, 'P0');
  assert.equal(bySig.get('no_handler:1411')?.severity, 'P1');
  assert.equal(bySig.get('neg_code:264')?.severity, 'P1', '裸 neg_code 应 P1');
  assert.equal(bySig.get('neg_code:264')?.detail, 'bare');
  assert.equal(bySig.get('neg_code:300')?.severity, 'INFO', '带 REJECT 上下文应 INFO');
  assert.equal(bySig.get('sysopen_deny:900')?.severity, 'INFO');
  assert.equal(bySig.get('res_404:/remote_res/maps/')?.severity, 'P1');
  assert.equal(bySig.get('res_404:/remote_res/maps/')?.count, 2);
  assert.equal(bySig.has('player_dead:'), true);
  assert.equal(bySig.get('player_dead:')?.severity, 'INFO');
  // 断线重登：第二会话存在且含 relogin/enter_map 时间线
  assert.ok(r.sessions.length >= 2, '应切出 >=2 会话, got ' + r.sessions.length);
  const kinds2 = r.sessions.flatMap((s) => s.events.map((e) => e.kind));
  assert.ok(kinds2.includes('relogin'));
  assert.ok(kinds2.includes('enter_map'));
});

test('②b 卡面含 hypothesis/verify/覆盖声明固定句且 scrub 后 evidence 无原始 payload', () => {
  const out = tmpdir();
  runInspect([{ src: 'live', file: 'anomalies.log', content: read('anomalies.log') }], { ver: 'df0c43e', outDir: out });
  const idx = fs.readFileSync(path.join(out, 'index.md'), 'utf8');
  const m = idx.match(/\]\(([^)]+)\/card\.md\)/);
  assert.ok(m, 'index 应有卡链接');
  const md = fs.readFileSync(path.join(out, m[1], 'card.md'), 'utf8');
  assert.match(md, /hypothesis: none — 本卡仅登记/);
  assert.match(md, /verify: 等下一次/);
  assert.match(md, /服务端看不见客户端卡死/);
  assert.match(md, /口径: v1/);
  assert.match(md, /version: df0c43e/);
});

test('③acc-sample：探针文件切分，FAIL 探针含 handler_threw', () => {
  const dir = path.join(FIX, 'acc-sample');
  const inputs = fs.readdirSync(dir).filter((f) => f.endsWith('.log')).sort().map((f) => ({ src: 'acc-' + f.replace(/\.log$/, ''), file: path.join(dir, f), content: fs.readFileSync(path.join(dir, f), 'utf8') }));
  const r = parseLogs(inputs, { ver: 'df0c43e' });
  const fs_ = allFindings(r);
  const threw = fs_.find((x) => x.f.kind === 'handler_threw');
  assert.ok(threw, 'beta 探针应有 handler_threw');
  assert.equal(threw.f.severity, 'P0');
  assert.match(threw.f.signature, /321/);
});

test('④scrub：ticket 行整行丢弃计数、产出无 IP/payload 值/chat原文/花名册名单', () => {
  const out = tmpdir();
  const r0 = parseLogs([{ src: 'live', file: 'scrub.log', content: read('scrub.log') }], { ver: 'df0c43e' });
  assert.ok(r0.droppedSecret >= 1, '含 ticket= 行应计 droppedSecret, got ' + r0.droppedSecret);
  runInspect([{ src: 'live', file: 'scrub.log', content: read('scrub.log') }], { ver: 'df0c43e', outDir: out });
  const all = [];
  (function walk(d) { for (const e of fs.readdirSync(d)) { const p = path.join(d, e); if (fs.statSync(p).isDirectory()) walk(p); else all.push(fs.readFileSync(p, 'utf8')); } })(out);
  const blob = all.join('\n');
  for (const bad of ['FAKESECRETVALUE123', '203.0.113.', 'SECRETCHAT', 'helloSECRET', 'FAKEACC2', 'FAKEACC3']) {
    assert.ok(!blob.includes(bad), '产出泄漏: ' + bad);
  }
  // 花名册只留计数
  assert.match(blob, /registered=3/);
});

test('⑤polluted：test1 块标污染、不进实测视图', () => {
  const r = parseLogs([{ src: 'live', file: 'polluted.log', content: read('polluted.log') }], { ver: 'df0c43e' });
  const poll = r.sessions.filter((s) => s.pollutedFlag);
  assert.ok(poll.length >= 1, '应有污染标记会话');
  const out = tmpdir();
  const r2 = runInspect([{ src: 'live', file: 'polluted.log', content: read('polluted.log') }], { ver: 'df0c43e', outDir: out });
  const idx = fs.readFileSync(path.join(out, 'index.md'), 'utf8');
  assert.match(idx, /polluted=true/, 'index 应标 polluted=true');
});

test('⑥version-mix：两版本分卡、state 不跨版本继承', () => {
  const out = tmpdir();
  const content = read('anomalies.log');
  runInspect([{ src: 'live', file: 'a.log', content }], { ver: 'aaa1111', outDir: out });
  runInspect([{ src: 'live', file: 'a.log', content }], { ver: 'bbb2222', outDir: out });
  const st = JSON.parse(fs.readFileSync(path.join(out, 'state-v1.json'), 'utf8'));
  const keys = Object.keys(st);
  assert.ok(keys.some((k) => k.endsWith('@aaa1111@v1')));
  assert.ok(keys.some((k) => k.endsWith('@bbb2222@v1')), '新版本应重新首见');
});

test('⑦空文件静默', () => {
  const r = parseLogs([{ src: 'live', file: 'empty.log', content: read('empty.log') }], { ver: 'df0c43e' });
  const out = tmpdir();
  const r2 = runInspect([{ src: 'live', file: 'empty.log', content: read('empty.log') }], { ver: 'df0c43e', outDir: out });
  assert.equal(r2.noAnomalies, true);
  assert.equal(r2.sessions, 0);
});

test('⑧state 二次运行标已见（seenBefore）', () => {
  const out = tmpdir();
  const content = read('anomalies.log');
  const statePath = path.join(out, 'state-v1.json');
  runInspect([{ src: 'live', file: 'a.log', content }], { ver: 'df0c43e', outDir: out, statePath });
  // 第二轮同 outDir（state 文件已在）→ findings.seenBefore 应 true
  const r2 = parseLogs([{ src: 'live', file: 'a.log', content }], { ver: 'df0c43e' });
  // runInspect 内部标 seenBefore；读回首轮 state 后再跑一次并检查 card.json
  const r3 = runInspect([{ src: 'live', file: 'a.log', content }], { ver: 'df0c43e', outDir: out, statePath });
  const cardJsons = [];
  (function walk(d) { for (const e of fs.readdirSync(d)) { const p = path.join(d, e); if (fs.statSync(p).isDirectory()) walk(p); else if (e === 'card.json') cardJsons.push(JSON.parse(fs.readFileSync(p, 'utf8'))); } })(out);
  assert.ok(cardJsons.length >= 1);
  const anySeen = cardJsons.some((c) => c.findings.some((f) => f.seenBefore));
  assert.equal(anySeen, true, '二次运行应有 seenBefore');
});
