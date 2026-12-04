#!/usr/bin/env node
// tools/parallel-acceptance.mjs — Batch 6P：并行验收（tools/acceptance-parallel.sh）的静态守卫 / 分片发射 / 汇总器。
//
// 为什么要有这个文件：
//   1) 计划与 acceptance.sh 可能漂移（新增/改名探针）→ check 对拍两者，漂移即红（不许为变绿删断言）；
//   2) 分片端口/目录旋钮只在运行期存在 → emit-shard 把它们烘焙进每条命令（TSV），分片脚本零数组体操；
//   3) 汇总必须与串行版逐项可比 → summarize 按 plan.serialIndex 重排 OK/FAIL 行并输出同格式 SUMMARY。
//
// 子命令：
//   node tools/parallel-acceptance.mjs check [--shards N]                 # 计划守卫（acceptance-parallel.sh 起分片前强制调用）
//   node tools/parallel-acceptance.mjs emit-shard --shard N --log-dir D   # 输出该分片 TSV：name<TAB>cmd（A 项已烘焙旋钮）
//   node tools/parallel-acceptance.mjs summarize --log-dir D --shards N   # 汇总各分片 probes.tsv → 串行顺序 SUMMARY
//
// 分组依据（详见 tools/plan-parallel-acceptance.json 的 _comment）：
//   A 自起服 25 项（脚本自带独立端口/world 副本，旋钮见 KNOBS）；B 共享服 160 项（分片自起 HOT/OLD 对，探针只读 PORT）；
//   C 双表对比 4 项（读 HOT_PORT+OLD_PORT，固定 shard0 尾部）。唯一与串行的命令差异：official_parity 的 --in 固定 /dev/null
//   （串行版取 ls -t /workspace/.tmp/acc-*/hot-traffic.jsonl 最新；并行分片目录不匹配恒空 → 同为 /dev/null，verdict 均绿）。
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';

const PLAN_FILE = process.env.PLAN_FILE || 'tools/plan-parallel-acceptance.json';
const ACC_FILE = 'tools/acceptance.sh';
const A_PORT_BASE = 9360; // 分片 S 的 A 项端口 = 9360 + S*10 + 序号（<9400，与 92x0/192x0 及各 run 脚本缺省段不重叠）

// A 类自起服探针的旋钮真源（与各 run-*.sh 的默认变量一一对应；与 plan JSON 双向核对，漂移即红）。
const KNOBS = {
  teamfuben_unlock: { port: "TEAMFUBEN_PORT", dir: "TEAMFUBEN_DIR" },
  forge_unit: { port: "FORGE_PORT", dir: "FORGE_DIR" },
  talent: { port: "TALENT_PORT", dir: "TALENT_DIR" },
  equipstat_e2e: { port: "EQUIPSTAT_PORT", dir: "EQUIPSTAT_DIR" },
  official_replay: { port: "REPLAY_PORT", dir: "REPLAY_DIR" },
  official_replay_1902: { port: "REPLAY_PORT", dir: "REPLAY_DIR" },
  tuoguan404_e2e: { port: "TUOGUAN404_PORT", dir: "TUOGUAN404_DIR" },
  killreward_e2e: { port: "KILLREWARD_PORT", dir: "KILLREWARD_DIR" },
  droploot_e2e: { port: "DROPLOOT_PORT", dir: "DROPLOOT_DIR" },
  tuoguanpersist: { port: "PORT", dir: "DIR" },
  rd_items_e2e: { port: "RD_ITEMS_E2E_PORT", dir: "RD_ITEMS_E2E_DIR" },
  s3_items_e2e: { port: "S3_E2E_PORT", dir: "S3_E2E_DIR" },
  s4_task_e2e: { port: "S4_E2E_PORT", dir: "S4_E2E_DIR" },
  daily_task_e2e: { port: "DAILY_E2E_PORT", dir: "DAILY_E2E_DIR" },
  herojiyuan_e2e: { port: "HJY_E2E_PORT", dir: "HJY_E2E_DIR" },
  chathist_e2e: { port: "CHATHIST_E2E_PORT", dir: "CHATHIST_E2E_DIR" },
  spring_donate_e2e: { port: "SPRING_DONATE_E2E_PORT", dir: "SPRING_DONATE_E2E_DIR" },
  springreal_e2e: { port: "SPRINGREAL_E2E_PORT", dir: "SPRINGREAL_E2E_DIR" },
  slot_sync_e2e: { port: "SLOT_E2E_PORT", dir: "SLOT_E2E_DIR" },
  equip_slot_e2e: { port: "EQUIP_E2E_PORT", dir: "EQUIP_E2E_DIR" },
  recharge_e2e: { port: "RECHARGE_E2E_PORT", dir: "RECHARGE_E2E_DIR" },
  gift2133_e2e: { port: "GIFT2133_E2E_PORT", dir: "GIFT2133_E2E_DIR" },
  magicbox1304_e2e: { port: "MB1304_E2E_PORT", dir: "MB1304_E2E_DIR" },
  sweep_e2e: { port: "SWEEP_E2E_PORT" },
  quickbar_e2e: { port: "QUICKBAR_E2E_PORT" }
};

const loadPlan = () => JSON.parse(readFileSync(PLAN_FILE, "utf8"));
const serialNames = () => readFileSync(ACC_FILE, "utf8")
  .split("\n").map((l) => (l.match(/^run\s+([A-Za-z0-9_]+)\s/) || [])[1]).filter(Boolean);
const getArg = (argv, name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const fail = (msg) => { console.error(msg); process.exit(1); };
const knobsEqual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function cmdCheck(argv) {
  const plan = loadPlan();
  const serial = serialNames();
  const names = plan.probes.map((p) => p.name);
  const problems = [];
  const shardsN = Number(getArg(argv, "--shards") ?? plan.shards.length);
  if (names.length !== serial.length) problems.push(`项数不一致 plan=${names.length} serial=${serial.length}`);
  const miss = serial.filter((n) => !names.includes(n));
  const extra = names.filter((n) => !serial.includes(n));
  if (miss.length) problems.push(`计划缺项: ${miss.join(",")}`);
  if (extra.length) problems.push(`计划多项: ${extra.join(",")}`);
  if (miss.length === 0 && extra.length === 0 && JSON.stringify(names) !== JSON.stringify(serial)) problems.push("计划顺序与 acceptance.sh 不一致");
  const dups = names.filter((n, i) => names.indexOf(n) !== i);
  if (dups.length) problems.push(`重复项: ${[...new Set(dups)].join(",")}`);
  const maxShard = Math.max(...plan.probes.map((p) => p.shard));
  if (shardsN < maxShard + 1) problems.push(`SHARDS=${shardsN} 小于计划所需分片数 ${maxShard + 1}`);
  for (const p of plan.probes) {
    if (!["A", "B", "C"].includes(p.cat)) problems.push(`${p.name}: cat 非法 ${p.cat}`);
    if (!Number.isInteger(p.shard) || p.shard < 0 || p.shard >= shardsN) problems.push(`${p.name}: shard 非法 ${p.shard}`);
    if (!p.cmd || /\s$/.test(p.cmd)) problems.push(`${p.name}: cmd 为空`);
    if (p.cat === "A") {
      if (!knobsEqual(p.knobs, KNOBS[p.name])) problems.push(`${p.name}: knobs 与 KNOBS 真源不一致`);
      const isRun = /(^|\s)(bash tools\/run-|node tools\/check-tuoguanpersist)/.test(p.cmd);
      if (!isRun) problems.push(`${p.name}: A 类命令未见自起服脚本`);
    } else {
      if (p.knobs) problems.push(`${p.name}: ${p.cat} 类不应有 knobs`);
      if (/(^|\s)(bash tools\/run-|node tools\/check-tuoguanpersist)/.test(p.cmd)) problems.push(`${p.name}: ${p.cat} 类命令含自起服脚本`);
    }
    if (p.cat === "C" && p.shard !== 0) problems.push(`${p.name}: C 类必须固定 shard0`);
    if (p.dependsOn) {
      const dep = plan.probes.find((q) => q.name === p.dependsOn);
      if (!dep) problems.push(`${p.name}: dependsOn ${p.dependsOn} 不存在`);
      else if (dep.shard !== p.shard) problems.push(`${p.name}: dependsOn ${p.dependsOn} 必须同分片（${dep.shard} vs ${p.shard}）`);
      else if (dep.serialIndex >= p.serialIndex) problems.push(`${p.name}: dependsOn ${p.dependsOn} 必须在其之前`);
    }
  }
  // 每分片内保持串行顺序（serialIndex 严格递增）
  for (let s = 0; s <= maxShard; s++) {
    const idxs = plan.probes.filter((p) => p.shard === s).map((p) => p.serialIndex);
    for (let i = 1; i < idxs.length; i++) if (idxs[i] <= idxs[i - 1]) problems.push(`shard${s}: 顺序乱（serialIndex 非递增）`);
    const ports = plan.probes.filter((p) => p.shard === s && p.cat === "A").map((p) => p.basePort);
    if (new Set(ports).size !== ports.length) problems.push(`shard${s}: A 项 basePort 重复`);
    if (ports.length > 10) problems.push(`shard${s}: A 项 ${ports.length} 超过端口步进 10`);
  }
  for (const sh of plan.shards) {
    if (sh.hotPort !== 9200 + sh.id * 10 || sh.oldPort !== 19200 + sh.id * 10) problems.push(`shard${sh.id}: 端口段不符合 92x0/192x0 约定`);
  }
  if (problems.length) fail("PARALLEL_PLAN_GATE_RED\n  " + problems.join("\n  "));
  const cnt = (c) => plan.probes.filter((p) => p.cat === c).length;
  const per = plan.shards.map((sh) => plan.probes.filter((p) => p.shard === sh.id).length);
  console.log(`PARALLEL_PLAN_GATE_OK shards=${plan.shards.length} probes=${plan.probes.length} A=${cnt("A")} B=${cnt("B")} C=${cnt("C")} perShard=${per.join("/")}`);
}

function cmdEmitShard(argv) {
  const shard = Number(getArg(argv, "--shard"));
  const logDir = getArg(argv, "--log-dir");
  if (!Number.isInteger(shard) || !logDir) fail("emit-shard 需要 --shard N --log-dir D");
  const plan = loadPlan();
  const list = plan.probes.filter((p) => p.shard === shard);
  if (!list.length) fail(`emit-shard: 分片 ${shard} 无探针`);
  let ai = 0;
  const used = new Set();
  for (const p of list) {
    let cmd = p.cmd;
    if (p.cat === "A") {
      const port = A_PORT_BASE + shard * 10 + ai++;
      if (port > A_PORT_BASE + shard * 10 + 9) fail(`emit-shard: shard${shard} A 端口池溢出 ${port}`);
      if (used.has(port)) fail(`emit-shard: shard${shard} 端口重复 ${port}`);
      used.add(port);
      const dir = `${logDir}/shard-${shard}/acc/${p.name}`;
      cmd = `${p.knobs.port}=${port} ` + (p.knobs.dir ? `${p.knobs.dir}=${dir} ` : "") + cmd;
    }
    process.stdout.write(`${p.name}\t${cmd}\n`);
  }
}

function cmdSummarize(argv) {
  const logDir = getArg(argv, "--log-dir");
  if (!logDir) fail("summarize 需要 --log-dir D");
  const plan = loadPlan();
  const maxShard = Math.max(...plan.probes.map((p) => p.shard));
  const rows = new Map();
  for (let s = 0; s <= maxShard; s++) {
    const f = `${logDir}/shard-${s}/probes.tsv`;
    if (!existsSync(f)) continue;
    for (const line of readFileSync(f, "utf8").split("\n")) {
      if (!line.trim()) continue;
      const [name, st, secs] = line.split("\t");
      rows.set(name, [st, Number(secs) || 0]);
    }
  }
  let pass = 0, failN = 0, failed = "";
  for (const p of plan.probes) {
    const row = rows.get(p.name);
    const ok = !!row && row[0] === "OK";
    const secs = row ? row[1] : 0;
    if (ok) { pass++; console.log(`OK   ${p.name} (${secs}s)`); }
    else { failN++; failed += ` ${p.name}`; console.log(`FAIL ${p.name} (${secs}s) log=${logDir}/shard-${p.shard}/logs/${p.name}.log`); }
    rows.delete(p.name);
  }
  for (const [name] of rows) { failN++; failed += ` ${name}`; console.log(`FAIL ${name} (0s) unknown-probe-not-in-plan`); }
  try {
    for (const f of readdirSync("captures")) {
      if (!f.endsWith(".jsonl")) continue;
      if (Date.now() - statSync(`captures/${f}`).mtimeMs < 2 * 3600 * 1000) {
        console.log("WARN captures/ 有近期改写的抓包文件——起服请设 TRAFFIC_LOG=/workspace/.tmp/<dir>/traffic.jsonl");
        break;
      }
    }
  } catch {}
  console.log(`SUMMARY pass=${pass} fail=${failN} failed:${failed}  logs=${logDir}`);
  if (failN === 0) console.log("ACCEPTANCE_ALL_GREEN");
  else { console.log("ACCEPTANCE_RED"); process.exitCode = 1; }
}

export function runCheck(argv) { cmdCheck(argv); }

const argv = process.argv.slice(2);
const sub = argv[0];
if (sub === "check") cmdCheck(argv.slice(1));
else if (sub === "emit-shard") cmdEmitShard(argv.slice(1));
else if (sub === "summarize") cmdSummarize(argv.slice(1));
else if (sub) fail("未知子命令: " + sub);

