// tools/check-legacy-exchange-e2e.mjs — Batch 13D 任务 1 的端到端一条：
// 「存档里带 1.0.486 已删的兑换/礼包/签到 id，仍能正常登录并打开兑换界面」。
//
// 为什么要 e2e：unit 侧（test/behavior/legacy-exchange.test.mjs）只证明 handler 读到旧键不崩；
// 登录链路（1/3/4 + 登录批推送 1317/1311/1315）才是玩家真实遇到的路径，必须真起服、真登录、真解码。
//
// 跑法：node tools/check-legacy-exchange-e2e.mjs
// 隔离服：端口 9381（mp5 段 9360–9368 之外，不撞共享 9100/19100），world 副本与 TRAFFIC_LOG 落在
// /workspace/.tmp/b13d/legacy-exchange/。**不接入 189 验收**（那套的 189 项是冻结基线）。
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, TMP, loadCodec, startServer, MpClient, sleep } from './mp5/lib.mjs';

const PORT = Number(process.env.PORT ?? 9381);
const DIR = process.env.LEGACY_DIR ?? join(TMP, 'legacy-exchange');
const checks = [];
const ck = (name, cond, evidence) => checks.push([name, !!cond, String(evidence ?? '')]);

mkdirSync(DIR, { recursive: true });
const worldPath = join(DIR, 'world.json');
copyFileSync(join(ROOT, 'server/data/world.json'), worldPath);

// 往 test1 的存档里塞「旧表才有」的台账键（模拟 1.0.482 时代玩过的号）。
const LEGACY_EX = { '40': 3, '41': 1, '42': 2 };
const LEGACY_GIFT1 = { '6': 2, '7': 1 };
const LEGACY_GIFT2 = { '9': 1 };
const LEGACY_SIGNED = ['8', '9', '10'];
const LEGACY_APRIL = { 'ny:april:39': 4, 'ny:april:51': 2 };
{
  const w = JSON.parse(readFileSync(worldPath, 'utf8'));
  const p = (w.players ?? []).find((x) => x.accountId === 'test1');
  if (!p) throw new Error('world 里没有 test1');
  p.halfyear = { ...(p.halfyear ?? {}), ex: LEGACY_EX, gift1: LEGACY_GIFT1, gift2: LEGACY_GIFT2, signed: LEGACY_SIGNED, days: 14 };
  p.newyear = { ...(p.newyear ?? {}), ...LEGACY_APRIL };
  // 庆典币 / 翠枝徽章各给足，证明「旧 id 不影响正常兑换」。
  const coin = (p.items ?? []).find((i) => i.tempId === 'I0120071');
  if (coin) coin.count = Math.max(500, Number(coin.count) || 0);
  else (p.items ??= []).push({ uuid: 'legacy-coin', tempId: 'I0120071', count: 500, bag: 0, slot: 200 });
  const april = (p.items ?? []).find((i) => i.tempId === 'I0120070');
  if (april) april.count = Math.max(500, Number(april.count) || 0);
  else (p.items ??= []).push({ uuid: 'legacy-april', tempId: 'I0120070', count: 500, bag: 0, slot: 201 });
  writeFileSync(worldPath, JSON.stringify(w, null, 2));
}

const codec = loadCodec('hot');
const server = await startServer({
  port: PORT, worldFile: worldPath,
  trafficLog: join(DIR, 'traffic.jsonl'), logFile: join(DIR, 'server.log'),
});
const c = new MpClient({ port: PORT, codec, tag: 'legacy' });
try {
  await c.open();
  const login = await c.login('test1', 'pmwfpcy8646b');
  ck('存档带旧兑换 id 仍能登录（C2S_1/C2S_3 code=0）', login.ok, login.ok ? 'ok' : 'step=' + login.step);

  // 1317 兑换界面：面板只列当前表（1.0.486）的档，旧 id 不出现，但 ydAllcount 是真实币数。
  c.clear();
  const u1317 = await c.send(1317, {}, { wait: 0 });
  const f1317 = await c.waitCode(1317, u1317, 6000);
  const ids = (f1317?.body?.huodongdata ?? []).map((x) => String(x.strValue));
  ck('登录后打开兑换界面 1317 code=0', f1317 && f1317.code === 0, 'code=' + f1317?.code + ' rows=' + ids.length);
  ck('1317 面板只含当前表的档（25 行），旧 id 40/41/42 不出现',
    ids.length === 25 && !['40', '41', '42'].some((x) => ids.includes(x)),
    'rows=' + ids.length + ' has40=' + ids.includes('40'));
  ck('1317 ydAllcount = 背包庆典币实时数量（旧 id 不影响）', Number(f1317?.body?.ydAllcount ?? -1) >= 500,
    'ydAllcount=' + f1317?.body?.ydAllcount);

  // 1318 请求被删 id → 同模块既有失败写法（无 resp 类型，只能读原始帧 code）。
  c.clear();
  const before1318 = c.of(1318).length;
  await c.send(1318, { strValue: '40', intValue: 1 }, { wait: 0 });
  let f1318 = null;
  for (let i = 0; i < 100 && !f1318; i += 1) { await sleep(60); f1318 = c.of(1318)[before1318] ?? null; }
  ck('1318 请求被删 id 40 回失败帧 code=-1', f1318 && f1318.code === -1, 'code=' + f1318?.code);

  // 1318 现存 id 正常成交，证明换表后兑换链路本身是通的。
  c.clear();
  const beforeOk = c.of(1318).length;
  await c.send(1318, { strValue: '1', intValue: 1 }, { wait: 0 });
  let f1318ok = null;
  for (let i = 0; i < 120 && !f1318ok; i += 1) { await sleep(60); f1318ok = c.of(1318)[beforeOk] ?? null; }
  ck('1318 现存 id=1 正常成交 code=0', f1318ok && f1318ok.code === 0, 'code=' + f1318ok?.code);

  // 1311 签到面板：1.0.486 只有 7 天，旧已签 id 8/9/10 不出现在面板上。
  c.clear();
  const u1311 = await c.send(1311, {}, { wait: 0 });
  const f1311 = await c.waitCode(1311, u1311, 6000);
  const days = (f1311?.body?.awards ?? []).map((x) => Number(x.qdIndex));
  ck('1311 签到面板 7 天（1.0.486）且不含第 8..14 天', f1311?.code === 0 && days.length === 7 && days[days.length - 1] === 7,
    'days=' + JSON.stringify(days));

  // 908 愚人节兑换：被删 id 39 失败、现存 id 成功。
  c.clear();
  const b908 = c.of(908).length;
  await c.send(908, { strValue: '39', intValue: 1 }, { wait: 0 });
  let f908bad = null;
  for (let i = 0; i < 100 && !f908bad; i += 1) { await sleep(60); f908bad = c.of(908)[b908] ?? null; }
  ck('908 请求被删 id 39 回 code=-1', f908bad && f908bad.code === -1, 'code=' + f908bad?.code);

  // 存档侧：旧键一个都没被删（不崩、不丢）。
  await sleep(1500);
  const w2 = JSON.parse(readFileSync(worldPath, 'utf8'));
  const p2 = (w2.players ?? []).find((x) => x.accountId === 'test1');
  const same = (a, b) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
  // ex 允许新增键（本轮真换过 id=1，次数会 +1），但旧键的值必须一字不差。
  const exKept = Object.entries(LEGACY_EX).every(([k, v]) => Number(p2?.halfyear?.ex?.[k] ?? -1) === v);
  ck('存档里旧兑换台账原样保留（ex 40/41/42 的值不变）', exKept, JSON.stringify(p2?.halfyear?.ex));
  ck('存档里旧礼包台账原样保留（gift1 6/7、gift2 9）',
    same(p2?.halfyear?.gift1, LEGACY_GIFT1) && same(p2?.halfyear?.gift2, LEGACY_GIFT2),
    JSON.stringify(p2?.halfyear?.gift1) + ' / ' + JSON.stringify(p2?.halfyear?.gift2));
  ck('存档里旧签到 id 原样保留（signed 8/9/10）', same(p2?.halfyear?.signed, LEGACY_SIGNED), JSON.stringify(p2?.halfyear?.signed));
  ck('存档里旧愚人节限购台账原样保留（ny:april:39/51）',
    Number(p2?.newyear?.['ny:april:39'] ?? -1) === 4 && Number(p2?.newyear?.['ny:april:51'] ?? -1) === 2,
    JSON.stringify(p2?.newyear));
  ck('服务端日志无 1317/1311 相关异常（不刷屏）',
    !/TypeError|ReferenceError|Cannot read/.test(server.log()), server.log().split('\n').filter((l) => /Error/.test(l)).slice(0, 2).join(' | '));
} finally {
  c.close();
  await server.stop();
}

let pass = 0;
for (const [name, ok, ev] of checks) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ev ? '  [' + ev + ']' : ''));
  if (ok) pass += 1;
}
console.log('legacy-exchange-e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS legacy-exchange-e2e' : 'FAIL legacy-exchange-e2e');
process.exit(pass === checks.length ? 0 : 1);