import { readServerSource } from './lib/server-src.mjs';
/**
 * 生成 P2 覆盖度报告：docs/p2-coverage.md
 *
 * - 已实现 handler：扫 `server/src/**/*.ts`（index + modules）里 `  <数字>: (` 形式的表项
 * - 实测次数：扫 `captures/traffic-*.jsonl` 里 kind=c2s 的 msgId
 * - 类型/名称：来自 proto/msgmap.json
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const src = readServerSource();
const handlers = new Set([...src.matchAll(/^\s{2}(\d+):\s*\(/gm)].map((m) => Number(m[1])));

const seen = new Map();
const responses = new Map();
for (const f of readdirSync('captures')) {
  if (!f.startsWith('traffic-') || !f.endsWith('.jsonl')) continue;
  for (const line of readFileSync(`captures/${f}`, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o.kind === 'c2s') seen.set(o.msgId, (seen.get(o.msgId) ?? 0) + 1);
    if (o.kind === 's2c') responses.set(o.msgId, (responses.get(o.msgId) ?? 0) + 1);
  }
}

const allReq = Object.keys(msgmap.req).map(Number);
const done = [...handlers].sort((a, b) => a - b);
const seenIds = [...seen.keys()].sort((a, b) => seen.get(b) - seen.get(a));
const seenDone = seenIds.filter((id) => handlers.has(id));
const seenTodo = seenIds.filter((id) => !handlers.has(id));

const row = (id) => `| ${id} | \`${msgmap.req[String(id)] ?? '—'}\` | \`${msgmap.resp[String(id)] ?? '—'}\` | ${seen.get(id) ?? 0} |`;
const rowSeen = (id) => `| ${id} | \`${msgmap.req[String(id)] ?? '（无请求体）'}\` | \`${msgmap.resp[String(id)] ?? '—'}\` | ${seen.get(id)} |`;

const out = [
  '# P2 覆盖度：C2S 消息实现进度',
  '',
  '> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。',
  '',
  `- \`proto/msgmap.json\` 里带请求体的 C2S 编号：**${allReq.length}** 条（另有 ${done.filter((id) => !msgmap.req[String(id)]).length} 条无请求体的 C2S，客户端直接发空包）`,
  `- 服务端已写 handler：**${done.length}** 条`,
  `- 客户端实测发过：**${seenIds.length}** 条，其中已实现 ${seenDone.length} 条、未实现 ${seenTodo.length} 条`,
  '',
  '## 已实现（按实测次数排序）',
  '',
  '| msgId | 请求 | 响应 | 实测次数 |',
  '|---|---|---|---|',
  ...seenDone.sort((a, b) => seen.get(b) - seen.get(a)).map(rowSeen),
  '',
  '### 已实现但客户端本次没发过',
  '',
  done.filter((id) => !seen.has(id)).map((id) => `- ${id} \`${msgmap.req[String(id)] ?? '—'}\` → \`${msgmap.resp[String(id)] ?? '—'}\``).join('\n'),
  '',
  '## 客户端在发、尚未实现',
  '',
  '| msgId | 请求 | 响应 | 实测次数 |',
  '|---|---|---|---|',
  ...seenTodo.map(rowSeen),
  '',
  '## 完全没实现也没见过的',
  '',
  `共 ${allReq.length - allReq.filter((id) => handlers.has(id)).length - seenTodo.length} 条，见 \`proto/msgmap.json\` 的 \`req\` 键。`,
  '',
].join('\n');

writeFileSync('docs/p2-coverage.md', out);
console.log(`handlers=${done.length} seen=${seenIds.length} seenTodo=${seenTodo.length} -> docs/p2-coverage.md`);

// ---- S2C 覆盖：msgmap 里定义了响应类型、但服务端从未下发过的 id ----
const sentS2C = new Set();
for (const f of readdirSync('captures').filter((n) => n.startsWith('traffic-'))) {
  for (const line of readFileSync(`captures/${f}`, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r.kind === 's2c') sentS2C.add(String(r.msgId)); } catch {}
  }
}
const never = Object.keys(msgmap.resp).filter((k) => !sentS2C.has(k)).map(Number).sort((a, b) => a - b);
console.log(`## S2C 未下发（${never.length} / ${Object.keys(msgmap.resp).length}）`);
console.log(never.slice(0, 40).join(' '));
