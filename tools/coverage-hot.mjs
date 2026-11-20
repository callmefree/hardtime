#!/usr/bin/env node
// 热更表（1.0.482）全协议覆盖度测绘：C2S 727 / S2C 1064 的可达面与已实现面。
//
// 口径（三轮修订后的最终定义，写进 docs/proto-coverage-hot.md）：
//  - 「客户端可达」= client-hot/ 源码里真实引用过该 msgId（排除 MessageProto.ts：它是消息号表
//    本身的枚举定义，把 1101 个 C2S_* / 1329 个 S2C_* 全列了一遍，算进来的话可达面恒等于全表）。
//  - 「无请求体的 C2S」不在 proto/hot/msgmap.json 的 req 里（req 只收有请求类型的号）；这类号
//    客户端照样会发，因此判定 handler 是否合法时用 req ∪ resp 的并集，而不是只用 req。
//  - 「已下发」= server/src/index.ts 里 ctx.send(<字面量 id>) / sendAs(<字面量 id>)。
//
// 用法：
//   node tools/coverage-hot.mjs                 # 摘要 + 缺口清单
//   node tools/coverage-hot.mjs --json out.json # 机器可读
//   node tools/coverage-hot.mjs --md docs/proto-coverage-hot.md  # 生成文档表格
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const argv = process.argv.slice(2);
const argOf = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : '');
const jsonOut = argOf('--json');
const mdOut = argOf('--md');
const NL = String.fromCharCode(10);

const hot = JSON.parse(fs.readFileSync(path.join(ROOT, 'proto/hot/msgmap.json'), 'utf8'));
const reqMap = hot.req || {};
const respMap = hot.resp || {};
const reqIds = new Set(Object.keys(reqMap).map(Number));
const respIds = new Set(Object.keys(respMap).map(Number));
const allIds = new Set([...reqIds, ...respIds]);

// 旧表（默认表）只用来判定「结构上能否下发」：两表都没有 resp 类型时 encodeResp 直接抛
// no response type for msgId，客户端即便写了消费者也永远收不到，属协议不可下发而非待实现。
const oldMap = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'proto/msgmap.json'), 'utf8')); } catch { return { req: {}, resp: {} }; }
})();
const oldRespMap = oldMap.resp || {};

const src = fs.readFileSync(path.join(ROOT, 'server/src/index.ts'), 'utf8');
const srcLines = src.split(NL);

// ---- handler 表：缩进 2 空格的 "id: (" ----
const handled = new Map();
for (let i = 0; i < srcLines.length; i++) {
  const line = srcLines[i];
  let p = 0;
  while (p < line.length && line[p] === ' ') p++;
  if (p !== 2) continue;
  const st = p;
  while (p < line.length && line[p] >= '0' && line[p] <= '9') p++;
  if (p === st) continue;
  if (line.slice(p, p + 3) !== ': (') continue;
  handled.set(Number(line.slice(st, p)), i + 1);
}

// ---- 服务端下发点 ----
const sent = new Map();
// 第 78 轮：Ctx.push() 是「只推不收」的 S2C 下发口（如 554 改名成功通知，该号在热更表里
// 只有请求类型、没有 resp 类型，走不了 encodeResp 严格的 ctx.send），同样算已下发。
for (const needle of ['ctx.send(', 'sendAs(', 'ctx.push(']) {
  let pos = 0;
  while ((pos = src.indexOf(needle, pos)) !== -1) {
    let i = pos + needle.length;
    const st = i;
    while (i < src.length && src[i] >= '0' && src[i] <= '9') i++;
    if (i === st) { pos = i; continue; }
    const id = Number(src.slice(st, i));
    if (!sent.has(id)) sent.set(id, src.slice(0, pos).split(NL).length);
    pos = i;
  }
}
// 第 77 轮：广播式下发（for (const c of liveCtxs) c.send(235, ...)）不是 ctx.send，
// 上面按 needle 扫不到。这里补一条「任意接收者 .send(<数字>」的扫描：
// ws.send(buildS2C(...)) 的首参不是字面量数字，天然不会命中；Ctx.send 才是这种形态。
{
  const re = /\b([A-Za-z_$][\w$]*)\s*\.\s*send\s*\(\s*(\d+)/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (m[1] === 'ws') continue;
    const id = Number(m[2]);
    if (!sent.has(id)) sent.set(id, src.slice(0, m.index).split(NL).length);
  }
}
// 第 174 轮：<x>.push(<字面量 id>) 同样是真实 S2C 下发口。708/1150/1157/1160/1162/2092 六条
// 只以 c.push(...) 形式发出（广播扇出），此前全被算成 S2C 缺口。只认热更表里存在的协议号，
// 避免把数组 push(数字) 误判成下发。
{
  const re = /\b([A-Za-z_$][\w$]*)\s*\.\s*push\s*\(\s*(\d+)/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const id = Number(m[2]);
    if (m[1] === 'ws' || !allIds.has(id)) continue;
    if (!sent.has(id)) sent.set(id, src.slice(0, m.index).split(NL).length);
  }
}

// 第 215 轮：ctx.ack(<id>) / ackCode(ctx, <id> 也是真实 S2C 帧（buildS2C(msgId, code, 空 body)
// 走 ws.send，不经 encodeResp）。客户端对「两表均无 resp 类型」的回调式号本来就只读 code
// （如 GuildJuanXianUI 的 sendMsgCallBack(C2S_239, cb) 里 cb 只判 code）。第 78 轮已把
// ctx.push() 空帧按同一理由计入下发，ack 属同一类下发口，此前只因不在 needle 列表里漏计。
// 两套口径分开记：sentAs 含 ack 帧；bodySent 只算带 body 的 ctx.send/sendAs/push。
const ackSent = new Map();
{
  const pats = [
    /\backCode\s*\(\s*[A-Za-z_$][\w$.]*\s*,\s*(\d+)/g,
    /\back\s*\(\s*(\d+)\s*,/g,
  ];
  for (const re of pats) {
    let m;
    while ((m = re.exec(src)) !== null) {
      const id = Number(m[1]);
      if (!allIds.has(id)) continue;
      if (!ackSent.has(id)) ackSent.set(id, src.slice(0, m.index).split(NL).length);
    }
  }
}
// 第 215 轮：变量形参下发。1631/1811 的 handler 是 `(d,ctx,uuid) => glStartReq('long', 1631, d, ctx, uuid)`，
// glStartReq(scene, msgId, ...) 内 ackCode(ctx, msgId, ...) 用的形参 → 运行时确实发帧，但字面量扫描抓不到。
// 这里用「调用点字面量必须仍在源码里」自校验，代码一改就自动失效、重新计为缺口。
const VAR_ACK = [
  { id: 1631, needle: "glStartReq('long', 1631" },
  { id: 1811, needle: "glStartReq('ult', 1811" },
];
for (const v of VAR_ACK) if (src.includes(v.needle) && allIds.has(v.id) && !ackSent.has(v.id)) ackSent.set(v.id, 1);

const bodySent = new Set(sent.keys());
for (const id of ackSent.keys()) if (!sent.has(id)) sent.set(id, ackSent.get(id));

// ---- 客户端源码引用 ----
function scanRefs(prefix) {
  const out = new Map();
  for (const f of fs.readdirSync(path.join(ROOT, 'client-hot'))) {
    if (!f.endsWith('.ts') || f === 'MessageProto.ts') continue;
    const text = fs.readFileSync(path.join(ROOT, 'client-hot', f), 'utf8');
    const re = new RegExp(prefix + '_([0-9]+)', 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
      const id = Number(m[1]);
      if (!out.has(id)) out.set(id, new Set());
      out.get(id).add(f);
    }
  }
  return out;
}
const c2sRefs = scanRefs('C2S');
const s2cRefs = scanRefs('S2C');

const nameOf = (id) => reqMap[String(id)] || respMap[String(id)] || '?';

// C2S：客户端可达（有体 + 无体）∩ 服务端 handler
const c2sReachable = [...c2sRefs.keys()].filter((id) => allIds.has(id)).sort((a, b) => a - b);
const c2sHandled = c2sReachable.filter((id) => handled.has(id));
const c2sGap = c2sReachable.filter((id) => !handled.has(id));
const bodyless = c2sReachable.filter((id) => !reqIds.has(id));

// S2C：客户端有消费者 ∩ 服务端已下发
const s2cConsumed = [...s2cRefs.keys()].filter((id) => allIds.has(id)).sort((a, b) => a - b);
const s2cSent = s2cConsumed.filter((id) => sent.has(id));
const s2cGap = s2cConsumed.filter((id) => !sent.has(id));
const s2cUnsendable = s2cGap.filter((id) => !respMap[String(id)] && !oldRespMap[String(id)]);
const s2cSendableGapList = s2cGap.filter((id) => respMap[String(id)] || oldRespMap[String(id)]);
const s2cSendable = s2cConsumed.length - s2cUnsendable.length;

// 合法性：handler / send 的号必须存在于热更表（req ∪ resp）
const deadHandlers = [...handled.keys()].filter((id) => !allIds.has(id)).sort((a, b) => a - b);
const deadSends = [...sent.keys()].filter((id) => !allIds.has(id)).sort((a, b) => a - b);

// 按客户端模块归组缺口（便于分批铺开）
function groupByModule(ids) {
  const g = new Map();
  for (const id of ids) {
    const mods = [...(c2sRefs.get(id) || [])];
    const key = mods[0] || '(仅表定义)';
    if (!g.has(key)) g.set(key, []);
    g.get(key).push(id);
  }
  return [...g.entries()].sort((a, b) => b[1].length - a[1].length);
}

const pct = (a, b) => (b === 0 ? '0.0' : ((a / b) * 100).toFixed(1));

const summary = {
  generatedAt: new Date().toISOString(),
  hotReqTotal: reqIds.size,
  hotRespTotal: respIds.size,
  handlers: handled.size,
  sentLiteralTotal: sent.size,
  sentBodyTotal: bodySent.size,
  ackOnlyTotal: [...ackSent.keys()].filter((id) => !bodySent.has(id)).length,
  c2s: { reachable: c2sReachable.length, handled: c2sHandled.length, gap: c2sGap.length, bodyless: bodyless.length },
  s2c: {
    consumed: s2cConsumed.length,
    sent: s2cSent.length,
    gap: s2cGap.length,
    unsendable: s2cUnsendable.length,
    sendable: s2cSendable,
    sendableGap: s2cSendableGapList.length,
  },
  deadHandlers,
  deadSends,
};

console.log('HOT_REQ_TOTAL=' + reqIds.size + ' HOT_RESP_TOTAL=' + respIds.size + ' HOT_IDS_TOTAL=' + allIds.size);
console.log('HANDLERS=' + handled.size + ' SEND_LITERAL_IDS=' + sent.size + ' (带 body ' + bodySent.size + ' / 仅 ack 空帧 ' + [...ackSent.keys()].filter((id) => !bodySent.has(id)).length + ')');
console.log('C2S_REACHABLE=' + c2sReachable.length + ' (有请求体 ' + (c2sReachable.length - bodyless.length) + ' / 无请求体 ' + bodyless.length + ')');
console.log('C2S_HANDLED=' + c2sHandled.length + ' (' + pct(c2sHandled.length, c2sReachable.length) + '%) C2S_GAP=' + c2sGap.length);
console.log('S2C_CONSUMED=' + s2cConsumed.length + ' S2C_SENT=' + s2cSent.length + ' (' + pct(s2cSent.length, s2cConsumed.length) + '%) S2C_GAP=' + s2cGap.length);
console.log('S2C_UNSENDABLE=' + s2cUnsendable.length + ' (两表均无 resp 类型，协议层不可下发) S2C_SENDABLE_GAP=' + s2cSendableGapList.length + ' S2C_SENDABLE=' + s2cSendable + ' (' + pct(s2cSent.length, s2cSendable) + '% 可下发口径)');
if (s2cUnsendable.length) console.log('S2C_UNSENDABLE_IDS=' + s2cUnsendable.join(','));
console.log('DEAD_HANDLERS=' + deadHandlers.length + ' DEAD_SENDS=' + deadSends.length);

if (jsonOut) {
  fs.writeFileSync(jsonOut, JSON.stringify({
    ...summary,
    c2sGap: c2sGap.map((id) => ({ id, name: nameOf(id), bodyless: !reqIds.has(id), mods: [...(c2sRefs.get(id) || [])].slice(0, 3) })),
    s2cGap: s2cGap.map((id) => ({ id, name: nameOf(id), unsendable: s2cUnsendable.includes(id), mods: [...(s2cRefs.get(id) || [])].slice(0, 3) })),
    ackOnly: [...ackSent.keys()].filter((id) => !bodySent.has(id)).sort((a, b) => a - b).map((id) => ({ id, name: nameOf(id) })),
  }, null, 2) + NL);
  console.log('JSON_WRITTEN=' + jsonOut);
}

if (mdOut) {
  const L = [];
  L.push('# 热更表全协议覆盖度（C2S 727 / S2C 1064）');
  L.push('');
  L.push('> 由 `node tools/coverage-hot.mjs --md docs/proto-coverage-hot.md` 生成，勿手改表格数字。');
  L.push('> 机器可读：`node tools/coverage-hot.mjs --json /workspace/.tmp/coverage-hot.json`；门禁：`node tools/check-coverage-hot.mjs`。');
  L.push('');
  L.push('## 0. 结论速览');
  L.push('');
  L.push('| 维度 | 数值 | 口径 |');
  L.push('|---|---|---|');
  L.push('| 热更表消息号 | req ' + reqIds.size + ' / resp ' + respIds.size + ' / 并集 ' + allIds.size + ' | `proto/hot/msgmap.json` |');
  L.push('| 服务端 handler | **' + handled.size + '** | `server/src/index.ts` handler 表 |');
  L.push('| 服务端字面量下发号 | **' + sent.size + '** | `ctx.send(<id>)` / `sendAs(<id>)` |');
  L.push('| C2S 客户端可达 | **' + c2sReachable.length + '**（有请求体 ' + (c2sReachable.length - bodyless.length) + ' + 无请求体 ' + bodyless.length + '） | client-hot 源码引用 ∩ 热更表 |');
  L.push('| C2S 已实现 / 缺口 | **' + c2sHandled.length + ' / ' + c2sGap.length + '**（' + pct(c2sHandled.length, c2sReachable.length) + '%） | 可达 ∩ handler |');
  L.push('| S2C 客户端有消费者 | **' + s2cConsumed.length + '** | client-hot 源码引用 ∩ 热更表 |');
  L.push('| S2C 已下发 / 缺口 | **' + s2cSent.length + ' / ' + s2cGap.length + '**（' + pct(s2cSent.length, s2cConsumed.length) + '%） | 消费者 ∩ 字面量下发（含 ack 空帧） |');
  L.push('| 其中带 body / 仅 ack 空帧 | **' + bodySent.size + ' / ' + [...ackSent.keys()].filter((id) => !bodySent.has(id)).length + '** | `ctx.send`+`push` 有体 vs `ctx.ack`/`ackCode` 空帧（第 215 轮口径补充） |');
  L.push('| S2C 协议不可下发 / 可下发缺口 | **' + s2cUnsendable.length + ' / ' + s2cSendableGapList.length + '**（可下发口径 ' + pct(s2cSent.length, s2cSendable) + '%） | 两表均无 resp 类型者单列，不计入待实现 |');
  L.push('| 表外死号 | handler ' + deadHandlers.length + ' / send ' + deadSends.length + ' | 号不在 req ∪ resp |');
  L.push('');
  L.push('## 1. 为什么不是「727 条全写 handler」');
  L.push('');
  L.push('- 727 是**热更表里注册了请求类型的 C2S 号**，不等于客户端会发的号：客户端实际可达 ' + c2sReachable.length + ' 个（含 ' + bodyless.length + ' 个无请求体、客户端发空包的号）。');
  L.push('- 727 个里有 ' + (c2sReachable.length - bodyless.length) + ' 个客户端真的会发（另有 ' + bodyless.length + ' 个无请求体号同样会发）；剩下 ' + (reqIds.size - (c2sReachable.length - bodyless.length)) + ' 个在 client-hot 里没有任何发送点，属官方保留/服务端专用；给它们写 handler 只会增加死代码，' + deadHandlers.length + ' 个表外死号已由门禁守住。');
  L.push('- S2C 同理：1064 个号里客户端只有 ' + s2cConsumed.length + ' 个消费者（`netFun` / `addEvent` / `RECEIVE_MSG` 三机制并集），剩下的是服务端侧或弃用号。');
  L.push('');
  L.push('## 2. C2S 缺口按客户端模块归组（前 25）');
  L.push('');
  L.push('| 模块 | 缺口号数 | 号列表（前 12） |');
  L.push('|---|---|---|');
  for (const [mod, ids] of groupByModule(c2sGap).slice(0, 25)) {
    L.push('| `' + mod + '` | ' + ids.length + ' | ' + ids.slice(0, 12).join(', ') + (ids.length > 12 ? ' …' : '') + ' |');
  }
  L.push('');
  L.push('## 3. S2C 缺口按响应类型归组（前 20）');
  L.push('');
  const byType = new Map();
  for (const id of s2cSendableGapList) {
    const t = nameOf(id);
    if (!byType.has(t)) byType.set(t, []);
    byType.get(t).push(id);
  }
  const typeRows = [...byType.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 20);
  L.push('> 只统计**可下发**缺口（' + s2cSendableGapList.length + ' 个）；另有 ' + s2cUnsendable.length + ' 个号在两表都没有 resp 类型（encodeResp 会抛 no response type），协议层不可下发，见 §3.1。');
  L.push('');
  L.push('| 响应类型 | 缺口号数 | 号列表（前 10） |');
  L.push('|---|---|---|');
  for (const [t, ids] of typeRows) L.push('| `' + t + '` | ' + ids.length + ' | ' + ids.slice(0, 10).join(', ') + (ids.length > 10 ? ' …' : '') + ' |');
  L.push('');
  L.push('### 3.1 协议不可下发（' + s2cUnsendable.length + ' 号）');
  L.push('');
  L.push('两表（`proto/hot/msgmap.json` 与 `proto/msgmap.json`）都**没有 resp 类型**：`proto.ts` 的 encodeResp 会抛 `no response type for msgId`，帧发不出去，客户端写了消费者也收不到。这些号只能走 C2S 的 `ack`（14 字节空体），不应算作待实现缺口。');
  L.push('');
  L.push('`' + s2cUnsendable.join(' ') + '`');
  L.push('');
  L.push('## 4. 复现与门禁');
  L.push('');
  L.push('```bash');
  L.push('cd /workspace/hardtime');
  L.push('node tools/coverage-hot.mjs                    # 摘要 + 数字');
  L.push('node tools/check-coverage-hot.mjs              # 门禁（死号=0 / 真机发过的号全有 handler / 棘轮不回退）');
  L.push('node tools/coverage-hot.mjs --md docs/proto-coverage-hot.md   # 重生成本文');
  L.push('```');
  L.push('');
  L.push('> 诚实边界：本文只统计「可达面 / 已实现面」，不代表语义正确。已实现 handler 的字段级正确性由 ' +
    '`tools/check-proto-compat-full.mjs`（读键/写键比对）与各系统探针保证；缺口号当前的客户端行为是' +
    '`GENERIC_RESP` 兜底（回全零合法包或跳过空包），不会让 UI 卡死，但面板是空的。');
  fs.writeFileSync(path.join(ROOT, mdOut), L.join(NL) + NL);
  console.log('MD_WRITTEN=' + mdOut);
}
