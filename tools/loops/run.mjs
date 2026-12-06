// tools/loops/run.mjs — P6-3 主循环场景跑批入口（只测不修；不接入 189 验收）。
//
// 用法：
//   node tools/loops/run.mjs                # 全部循环
//   node tools/loops/run.mjs --only L1,L5   # 只跑指定循环
//   node tools/loops/run.mjs --port 9390    # 起始端口（每条循环独立端口 + 独立 world 副本）
//
// 输出：「主循环可玩：N/M」，每条失败打印卡在哪一步。产物落 /workspace/.tmp/<LOOPS_TMP>/<Lx>/。
import { copyFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, TMP, loadCodec, startServer, sleep } from './lib.mjs';
import { seedFive } from '../mp5/seed5.mjs';

const args = process.argv.slice(2);
const argOf = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const ONLY = argOf('--only', '') ? new Set(argOf('--only', '').split(',').map((s) => s.trim())) : null;
const BASE_PORT = Number(argOf('--port', 9390));
const OUT = process.env.LOOPS_TMP || join(TMP, 'loops');

const MODULES = [
  ['L1', './scenarios/l1-newbie.mjs', '新号创建→新手引导→主线任务→升级'],
  ['L2', './scenarios/l2-daily.mjs', '日常任务：面板→领取→活跃度档位'],
  ['L3', './scenarios/l3-fuben-solo.mjs', '副本单人：建房→进本→战斗→结算发奖'],
  ['L4', './scenarios/l4-fuben-team.mjs', '组队 310/312 匹配→进本→结算发奖'],
  ['L5', './scenarios/l5-arena.mjs', '竞技场：报名→挑战→结算→排行/战报'],
  ['L6', './scenarios/l6-guild.mjs', '公会：创建→加入→捐献→公会 boss'],
  ['L7', './scenarios/l7-auction.mjs', '拍卖：挂牌→购买→卖家入账'],
  ['L8', './scenarios/l8-mail.mjs', '邮件：列表→详情→领取'],
  ['L9', './scenarios/l9-shop-exchange.mjs', '商店购买 + 活动兑换'],
  ['L10', './scenarios/l10-equip.mjs', '装备：强化→穿戴'],
  ['L11', './scenarios/l11-persist.mjs', '重登：存档不丢'],
  ['L12', './scenarios/l12-mainline.mjs', '新号圣骑士主线走查：剿灭鼠人→卡雷厄→去金砂乡（lv10 左右）'],
  ['L13', './scenarios/l13-register-login.mjs', '注册→登录→建角→进 m1001（通用包入口）'],
  ['L14', './scenarios/l14-newbie-look.mjs', '创角：新兵套装已穿 + 官方皮肤 + lv1/lv2 血上限 176/243'],
];

const codec = loadCodec('hot');
const results = [];
let port = BASE_PORT;

for (const [id, rel, title] of MODULES) {
  if (ONLY && !ONLY.has(id)) continue;
  const modPath = new URL(rel, import.meta.url);
  if (!existsSync(modPath)) { console.log('SKIP ' + id + ' (no ' + rel + ')'); continue; }
  const dir = join(OUT, id);
  mkdirSync(dir, { recursive: true });
  const worldPath = join(dir, 'world.json');
  copyFileSync(join(ROOT, 'server/data/world.json'), worldPath);
  let roles = [];
  try { roles = seedFive(worldPath); } catch (e) { roles = []; }
  const myPort = port++;
  const logPath = join(dir, 'server.log');
  const trafficLog = join(dir, 'traffic.jsonl');
  let server = null;
  const start = async () => {
    // Batch 16B：除 L13（专门验票据链路）外，主循环用的测试号走「隔离实例免票」开关，
    // 避免每条循环都要先 HTTP 登录拿票；线上 compose 显式 0（见 docker/docker-compose.yml）。
    server = await startServer({
      port: myPort, worldFile: worldPath, trafficLog, logFile: logPath,
      env: { ALLOW_TICKETLESS_LOGIN: id === 'L13' ? '0' : '1' },
    });
    return server;
  };
  const stop = async () => { if (server) { await server.stop(); server = null; } };
  const restart = async () => { await stop(); await sleep(200); return start(); };
  let tr = null;
  const t0 = Date.now();
  try {
    await start();
    const mod = await import(modPath.href);
    const env = {
      id, dir, port: myPort, worldPath, logPath, trafficLog, codec, roles,
      start, stop, restart,
      serverLog: () => server?.log() ?? '',
    };
    tr = await mod.run(env);
  } catch (e) {
    const { tracker } = await import('./lib.mjs');
    tr = tracker();
    tr.step('运行期异常', false, String(e?.message ?? e).slice(0, 300));
  } finally {
    await stop();
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const rep = { id, title, port: myPort, seconds: Number(secs), ok: tr.ok, stuckAt: tr.stuckAt, steps: tr.steps };
  writeFileSync(join(dir, 'report.json'), JSON.stringify(rep, null, 2));
  const md = [
    '# ' + id + ' ' + title + '（port ' + myPort + ', ' + secs + 's）',
    '',
    tr.ok ? '结论：完整玩通' : '结论：卡在「' + tr.stuckAt + '」',
    '',
    '| # | 步骤 | 结果 | 证据 |',
    '|---|---|---|---|',
    ...tr.steps.map((s, i) => '| ' + (i + 1) + ' | ' + s.name + ' | ' + (s.ok ? 'ok' : 'FAIL') + ' | ' + String(s.evidence).replace(/\|/g, '/').slice(0, 300) + ' |'),
  ].join('\n');
  writeFileSync(join(dir, 'report.md'), md + '\n');
  results.push(rep);
  console.log('');
  console.log('== ' + id + ' ' + title + ' (' + secs + 's) ' + (tr.ok ? 'OK' : 'STUCK: ' + tr.stuckAt));
  for (const s of tr.steps) console.log('   [' + (s.ok ? 'ok' : 'FAIL') + '] ' + s.name + (s.evidence ? ' — ' + String(s.evidence).slice(0, 200) : ''));
}

const pass = results.filter((r) => r.ok).length;
const total = results.length;
const out = join(OUT, 'summary.json');
writeFileSync(out, JSON.stringify(results, null, 2));
console.log('');
console.log(pass + '/' + total + ' 条主循环完整玩通');
console.log('主循环可玩：' + pass + '/' + total);
for (const r of results.filter((x) => !x.ok)) console.log('  STUCK ' + r.id + ' ' + r.title + ' → ' + r.stuckAt);
console.log('LOOPS_SUMMARY ' + out);
process.exit(pass === total ? 0 : 1);