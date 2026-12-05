// tools/mp5/run.mjs — 5 人可玩性体检跑批入口（只诊断，不接入 189 验收）。
// 用法：node tools/mp5/run.mjs [--only s1,s2] [--port 9360] [--keep]
// 每个场景独立端口 + 独立 world 副本 + 独立 TRAFFIC_LOG，产物在 /workspace/.tmp/b11a/mp5/<场景>/。
import { copyFileSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, TMP, loadCodec, startServer, summarize, sleep } from './lib.mjs';
import { seedFive } from './seed5.mjs';

const args = process.argv.slice(2);
const argOf = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const ONLY = argOf('--only', '') ? new Set(argOf('--only', '').split(',').map((s) => s.trim())) : null;
const BASE_PORT = Number(argOf('--port', '9360'));
const KEEP = args.includes('--keep');

const MODULES = [
  ['s1', './scenarios/s1-login-scene.mjs'],
  ['s2', './scenarios/s2-chat.mjs'],
  ['s3', './scenarios/s3-friend.mjs'],
  ['s4', './scenarios/s4-team.mjs'],
  ['s5', './scenarios/s5-room-fuben.mjs'],
  ['s6', './scenarios/s6-guild.mjs'],
  ['s7', './scenarios/s7-market.mjs'],
  ['s8', './scenarios/s8-arena.mjs'],
  ['s9', './scenarios/s9-persist.mjs'],
];

const codec = loadCodec('hot');
const summary = [];
let port = BASE_PORT;

for (const [id, rel] of MODULES) {
  if (ONLY && !ONLY.has(id)) continue;
  const modPath = new URL(rel, import.meta.url);
  if (!existsSync(modPath)) { console.log(`SKIP ${id} (no ${rel})`); continue; }
  const dir = join(TMP, id);
  mkdirSync(dir, { recursive: true });
  const worldPath = join(dir, 'world.json');
  copyFileSync(join(ROOT, 'server/data/world.json'), worldPath);
  const roles = seedFive(worldPath);
  const logPath = join(dir, 'server.log');
  const trafficLog = join(dir, 'traffic.jsonl');
  const myPort = port++;
  let server = null;
  const start = async () => {
    server = await startServer({ port: myPort, worldFile: worldPath, trafficLog, logFile: logPath });
    return server;
  };
  const stop = async () => { if (server) { await server.stop(); server = null; } };
  const restart = async () => { await stop(); await sleep(200); return start(); };
  let items = [];
  const t0 = Date.now();
  try {
    await start();
    const mod = await import(modPath.href);
    const env = {
      id, dir, port: myPort, worldPath, logPath, trafficLog, codec, roles,
      start, stop, restart,
      serverLog: () => server?.log() ?? '',
    };
    items = await mod.run(env);
  } catch (e) {
    items = [{ name: `${id} 运行`, status: 'broken', evidence: `runner error: ${String(e?.message ?? e).slice(0, 300)}`, detail: String(e?.stack ?? '').slice(0, 800) }];
  } finally {
    await stop();
  }
  const dt = ((Date.now() - t0) / 1000).toFixed(1);
  const rep = { id, title: id, port: myPort, seconds: Number(dt), roles, items, counts: summarize(items) };
  writeFileSync(join(dir, 'report.json'), JSON.stringify(rep, null, 2));
  const md = [
    `# ${id} 体检报告（port ${myPort}, ${dt}s）`,
    '',
    '| # | 检查项 | 状态 | 证据 |',
    '|---|---|---|---|',
    ...items.map((x, i) => `| ${i + 1} | ${x.name} | ${x.status} | ${String(x.evidence).replace(/\|/g, '/').slice(0, 400)} |`),
  ].join('\n');
  writeFileSync(join(dir, 'report.md'), md + '\n');
  summary.push({ id, port: myPort, seconds: Number(dt), counts: rep.counts, items });
  console.log(`\n== ${id} (port ${myPort}, ${dt}s) ${JSON.stringify(rep.counts)}`);
  for (const x of items) console.log(`  [${x.status}] ${x.name} — ${String(x.evidence).slice(0, 220)}`);
  if (!KEEP) {
    // 保留 world/log 作为证据；只清理明显的大文件不做处理（traffic 通常 < 1MB）。
  }
}

const out = join(TMP, 'summary.json');
writeFileSync(out, JSON.stringify(summary, null, 2));
console.log(`\nSUMMARY ${out}`);
