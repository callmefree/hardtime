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
import { connect, sleep } from './rd-proto.mjs';
import { items as p1 } from './rdcases/p1-basic.mjs';
import { items as p2 } from './rdcases/p2-gm.mjs';
import { items as p3 } from './rdcases/p3-misc.mjs';

const ITEMS = [...p1, ...p2, ...p3];

const argv = process.argv.slice(2);
const onlyArg = argv[argv.indexOf('--only') + 1];
const only = argv.includes('--only') && onlyArg && !onlyArg.startsWith('--')
  ? onlyArg.split(',').map((s) => s.trim()) : null;
const asJson = argv.includes('--json');
const listOnly = argv.includes('--list');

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
