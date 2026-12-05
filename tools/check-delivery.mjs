#!/usr/bin/env node
// 交付链门禁（第 258 轮）：把「官方基线或补丁 spec 一升级，构建腿静默失效」这件事变成红灯。
//
// 为什么需要：tools/build-hotpatch.py 与 tools/realdevice/rd-build-bundle.mjs 的锚点断言都在
// **构建时**才跑（且需要人工记得跑）。基线被换、spec 里锚点漂移、bundle 脚本的上游锚点改名，
// 三种情况都能让交付链断掉而全量验收（只看两个服务端进程）全绿。本探针只读仓库内已入库的
// 官方热更基线 + spec，不碰设备、不碰 input/，1 秒内可跑，因此能进 acceptance。
//
// 覆盖：
//   1) src_expect：基线 index.js / project.manifest 的 size + md5（与 build-hotpatch 第 1 步同口径）
//   2) patches[]：replace 锚点在基线里必须命中（>=1），absent 列表必须确实不存在
//   3) append 补丁：payload 非空且其唯一标记尚未出现在基线里（防重复 append）
//   4) bundle 锚点：AIManager / MyLog / FORCE_SHOW / cdnUrl 四个上游锚点在基线里存在，
//      且在 rd-build-bundle.mjs 源码里命中（两边同源，防止「改了 bundle 脚本没改门禁」）
//   5) 交付脚本齐备 + 参数化未回退（DELIVER_* / ADB / APK / RD_BUNDLE_SRC 必须仍在脚本里）
//
// 用法：node tools/check-delivery.mjs [--json]
// 退出码：0 = 全绿（打印 DELIVERY_OK）；1 = 有 FAIL。
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SPEC = 'tools/hotpatch-patches-m4.json';
const BASE_DIR = 'backups/official-full-20261123/files/update_res';
const BUNDLE_SCRIPT = 'tools/realdevice/rd-build-bundle.mjs';

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);
const md5 = (buf) => createHash('md5').update(buf).digest('hex');
const rd = (rel) => readFileSync(path.join(REPO, rel));

let spec = null;
try {
  spec = JSON.parse(readFileSync(path.join(REPO, SPEC), 'utf8'));
  ck('spec 可解析且 schema=1', spec.schema === 1, 'schema=' + spec.schema);
} catch (e) {
  ck('spec 可解析且 schema=1', false, String(e.message));
}

const base = {};
if (spec) {
  for (const [rel, want] of Object.entries(spec.src_expect ?? {})) {
    const abs = path.join(REPO, BASE_DIR, rel);
    if (!existsSync(abs)) { ck('基线存在 ' + rel, false, '缺文件'); continue; }
    const buf = rd(path.join(BASE_DIR, rel));
    ck('基线存在 ' + rel, true);
    ck('基线 size ' + rel, buf.length === want.size, 'got=' + buf.length + ' want=' + want.size);
    if (want.md5) ck('基线 md5 ' + rel, md5(buf) === want.md5, 'got=' + md5(buf));
    base[rel] = buf;
  }
}

// 2) 补丁锚点（逐条按 spec 声明的目标文件算命中数）
if (spec) {
  for (const p of spec.patches ?? []) {
    const buf = base[p.file];
    if (!buf) { ck('锚点文件已加载 ' + p.id, false, p.file); continue; }
    const text = buf.toString('latin1');
    if (p.mode === 'replace') {
      const n = p.anchor ? text.split(p.anchor).length - 1 : -1;
      ck('replace 锚点命中 ' + p.id, n >= 1, 'count=' + n);
      for (const [i, a] of (p.absent ?? []).entries()) {
        ck('absent 已不存在 ' + p.id + '#' + i, !text.includes(a), 'len=' + a.length);
      }
    } else if (p.mode === 'append') {
      const marker = (p.payload ?? '').match(/__[A-Z0-9_]+/)?.[0] ?? '';
      ck('append payload 非空 ' + p.id, (p.payload ?? '').length > 10, 'len=' + (p.payload ?? '').length);
      ck('append 未重复注入 ' + p.id, marker ? !text.includes(marker) : true, 'marker=' + marker);
    } else {
      ck('未知 mode ' + p.id, false, String(p.mode));
    }
  }
}

// 3) bundle 锚点：与 tools/realdevice/rd-build-bundle.mjs 同源
const bundleSrc = existsSync(path.join(REPO, BUNDLE_SCRIPT)) ? readFileSync(path.join(REPO, BUNDLE_SCRIPT), 'latin1') : '';
const BUNDLE_ANCHORS = [
  ['AIManager 段', 'chunks:///_virtual/AIManager.ts'],
  ['MyLog 段', 'chunks:///_virtual/MyLog.ts'],
  ['AIManager 守卫点', 'd.player.node.on('],
  ['FORCE_SHOW 开关', 'FORCE_SHOW=!1'],
  ['出厂 CDN 域名', 'http://192.168.5.77/Azeroth/Game/subres/'],
];
const jsBuf = base['assets/script/index.js'];
if (jsBuf) {
  const text = jsBuf.toString('latin1');
  for (const [name, a] of BUNDLE_ANCHORS) {
    ck('bundle 锚点在基线 ' + name, text.includes(a));
    ck('bundle 锚点在脚本 ' + name, bundleSrc.includes(a.split('|')[0].slice(0, 24)) || bundleSrc.includes(a), 'script=' + BUNDLE_SCRIPT);
  }
} else {
  ck('基线已加载（bundle 锚点前置）', false);
}

// 4) 交付脚本齐备 + 参数化未回退
const REQUIRED = [
  'tools/deliver.sh',
  'tools/deliver/cdn-proxy.mjs',
  'tools/deliver/tcp-relay.py',
  'tools/build-hotpatch.py',
  'tools/deploy-m4-prepare.py',
  'tools/deploy-m4.sh',
  'tools/realdevice/rd-cycle.sh',
  'tools/realdevice/rd-serve.sh',
  'docs/delivery.md',
];
for (const rel of REQUIRED) ck('交付脚本齐备 ' + rel, existsSync(path.join(REPO, rel)));

const PARAMS = [
  ['tools/deploy-m4-prepare.py', 'DELIVER_DEPLOY'],
  ['tools/deploy-m4.sh', 'DELIVER_DEPLOY'],
  ['tools/deploy-m4.sh', 'ADB:-'],
  ['tools/build.sh', 'ADB:-'],
  ['tools/build.sh', 'APK:-'],
  ['tools/realdevice/rd-build-bundle.mjs', 'RD_BUNDLE_SRC'],
  ['tools/realdevice/rd-cycle.sh', 'DELIVER_ROOT'],
];
for (const [rel, needle] of PARAMS) {
  const abs = path.join(REPO, rel);
  ck('参数化未回退 ' + rel + ' :: ' + needle, existsSync(abs) && readFileSync(abs, 'latin1').includes(needle));
}

// 5) 侧车脚本自带默认根（不再依赖 /workspace/.tmp/r230 里的隐式文件）
const cdnSrc = existsSync(path.join(REPO, 'tools/deliver/cdn-proxy.mjs')) ? readFileSync(path.join(REPO, 'tools/deliver/cdn-proxy.mjs'), 'latin1') : '';
ck('cdn-proxy 读 CDN_ROOT/CDN_PORT', cdnSrc.includes('CDN_ROOT') && cdnSrc.includes('CDN_PORT'));
const relaySrc = existsSync(path.join(REPO, 'tools/deliver/tcp-relay.py')) ? readFileSync(path.join(REPO, 'tools/deliver/tcp-relay.py'), 'latin1') : '';
ck('tcp-relay 可传 --listen/--target', relaySrc.includes('--listen') && relaySrc.includes('--target'));

const pass = checks.filter((c) => c[1]).length;
const json = process.argv.includes('--json');
if (json) {
  console.log(JSON.stringify({ ok: pass === checks.length, pass, total: checks.length,
    fails: checks.filter((c) => !c[1]).map((c) => ({ name: c[0], extra: c[2] })) }, null, 1));
} else {
  for (const [name, ok, extra] of checks) if (!ok) console.log('  FAIL ' + name + (extra ? '  (' + extra + ')' : ''));
  console.log('DELIVERY_CHECKS pass=' + pass + '/' + checks.length + ' baselines=' + Object.keys(base).length);
}
if (pass === checks.length) { console.log('DELIVERY_OK'); process.exit(0); }
console.log('DELIVERY_RED'); process.exit(1);
