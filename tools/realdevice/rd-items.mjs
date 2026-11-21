#!/usr/bin/env node
// tools/realdevice/rd-items.mjs — 真机验收「可自动项」runner（ws 驱动为主，设备只做截图项）。
//
// 设计：每个用例是 { id, name, device?, run(api) -> { pass, evidence, note } }，
// pass=null 表示 SKIP（无设备/前置缺失）。用例按组放在 tools/realdevice/rdcases/*.mjs。
//
// 用法：
//   node tools/realdevice/rd-items.mjs                # 跑全部可自动项（无设备项真跑，device 项 SKIP）
//   node tools/realdevice/rd-items.mjs --only 0.4,3.2 # 只跑指定项
//   node tools/realdevice/rd-items.mjs --list         # 只列清单
//   node tools/realdevice/rd-items.mjs --json         # 末尾输出 JSON
//
// 环境：PORT=9100 HOST=127.0.0.1 WORLD_FILE=/workspace/.tmp/r231/world.json
//       TRAFFIC_LOG=/workspace/.tmp/r231/hot-traffic.jsonl SERVER_LOG=/workspace/.tmp/r231/hot.log
// 判据纪律（第 220 轮 F33）：禁用固定 sleep 断言，一律 api.wait 有界轮询。
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { connect, sleep } from './rd-proto.mjs';
import { WORLD } from './rd-case-lib.mjs';
import { items as p1 } from './rdcases/p1-basic.mjs';
import { items as p2 } from './rdcases/p2-gm.mjs';
import { items as p3 } from './rdcases/p3-misc.mjs';
import { items as p4 } from './rdcases/p4-remaining.mjs';

const ITEMS = [...p1, ...p2, ...p3, ...p4];

const argv = process.argv.slice(2);
const onlyArg = argv[argv.indexOf('--only') + 1];
const only = argv.includes('--only') && onlyArg && !onlyArg.startsWith('--')
  ? onlyArg.split(',').map((s) => s.trim()) : null;
const asJson = argv.includes('--json');
const listOnly = argv.includes('--list');

// F54 / 第236轮审计 P1-5：带 mutates:true 的用例会**不可逆**改动存档（领奖、扣材料、推进层链、
// 写充值台账）。如果 WORLD_FILE 指向仓库共享存档 server/data/world.json，跑一次就污染基线，
// 之后所有「领过/已满/已签」分支都会退化成假红或假绿。这里直接拒绝执行，降级成 SKIP 并写明原因；
// 正确跑法是 tools/run-rd-items-e2e.sh（复制存档到独立目录再起服）。
// 审计 P1-5 补强（第236轮）：旧写法用字符串全等比较，而 WORLD 来自环境变量，可以是
// 'server/data/world.json'、'./server/data/world.json'、'/workspace/hardtime/server/data/world.json'、
// 尾随斜杠、含 '..' 或双斜杠 —— 只要不是那一个精确字面量就 BYPASS，而 tools/acceptance.sh:44
// 的回退默认值恰恰是相对路径 server/data/world.json。这里改用 realpathSync 归一后比较，
// 路径不存在时（还没建副本）回退到 resolve，保证两侧都是绝对真实路径。
function realOf(p) {
  if (!p) return '';
  try { return realpathSync(p); } catch { return resolve(p); }
}
const REPO_WORLD = realOf(new URL('../../server/data/world.json', import.meta.url).pathname);
const sharedWorld = realOf(WORLD) === REPO_WORLD;

const picked = ITEMS.filter((it) => !only || only.includes(it.id));

if (listOnly) {
  for (const it of ITEMS) console.log((it.device ? 'DEV ' : 'AUTO') + ' ' + it.id + ' ' + it.name);
  process.exit(0);
}

if (!picked.length) {
  console.log('RD_SUMMARY pass=0 fail=0 skip=0 (no item matched ' + (only ? only.join(',') : '-') + ')');
  process.exit(2);
}

const results = [];
for (const it of picked) {
  let api = null;
  if (it.device) {
    results.push({ id: it.id, name: it.name, pass: null, evidence: [], note: 'device=true 需真机，本轮不作为自动项' });
  } else if (it.mutates && sharedWorld) {
    results.push({
      id: it.id, name: it.name, pass: null, evidence: ['WORLD_FILE=' + WORLD],
      note: 'SKIP：本项会不可逆写存档，而 WORLD_FILE 指向仓库共享存档（F54）。用 tools/run-rd-items-e2e.sh 跑独立副本',
    });
  } else {
    try {
      api = await connect({ login: true });
      const r = await it.run(api);
      results.push({ id: it.id, name: it.name, pass: r.pass, evidence: r.evidence ?? [], note: r.note ?? '' });
    } catch (e) {
      // 用例内部抛异常（ReferenceError / 读不到存档 / 断言写错）一律判 FAIL：
      // 曾经写成 pass:null（SKIP），"logMark is not defined" 就伪装成「跳过」；
      // SKIP 只能由用例自己显式 return pass:null 表达（配置缺失等真实前提不足）。
      results.push({ id: it.id, name: it.name, pass: false, evidence: [], note: 'harness: ' + (e?.message ?? String(e)) });
    } finally {
      try { api?.close(); } catch { /* ignore */ }
    }
  }
  const last = results[results.length - 1];
  const tag = last.pass === true ? 'PASS' : last.pass === false ? 'FAIL' : 'SKIP';
  console.log('RD_ITEM ' + last.id + ' ' + tag + ' ' + last.note);
  for (const e of last.evidence) console.log('  · ' + e);
  await sleep(120);
}

const pass = results.filter((r) => r.pass === true).length;
const fail = results.filter((r) => r.pass === false).length;
const skip = results.filter((r) => r.pass === null).length;
console.log('RD_SUMMARY pass=' + pass + ' fail=' + fail + ' skip=' + skip);
if (asJson) console.log(JSON.stringify(results, null, 2));
process.exitCode = fail > 0 ? 1 : 0;
