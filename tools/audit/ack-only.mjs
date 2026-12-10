#!/usr/bin/env node
/**
 * tools/audit/ack-only.mjs
 * Phase 1 疑似假完成（只回 ack/code、无存档写入、无发奖/扣费、无伴随 S2C 推送）静态扫描。
 * 直接引用 docs/empty-ack-audit.md 与 docs/echo-facade-audit.md 已有结论，不重复判定。
 *
 * 用法：
 *   node tools/audit/ack-only.mjs [--client client-hot] [--proto-index docs/parity-matrix/proto-index.json] [--out docs/parity-matrix/ack-only.json] [--selfcheck]
 */
import fs from 'node:fs';
import path from 'node:path';
import { serverSources, declaresHandlerTable } from '../lib/server-src.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const argv = process.argv.slice(2);
const argOf = (name, def = '') => {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
};
const hasFlag = (name) => argv.includes(name);

const clientDirArg = argOf('--client', 'client-hot');
const protoIndexArg = argOf('--proto-index', 'docs/parity-matrix/proto-index.json');
const protoIndexPath = path.isAbsolute(protoIndexArg) ? protoIndexArg : path.join(ROOT, protoIndexArg);
const outArg = argOf('--out', 'docs/parity-matrix/ack-only.json');
const outPath = path.isAbsolute(outArg) ? outArg : path.join(ROOT, outArg);

if (!fs.existsSync(protoIndexPath)) {
  console.error(`ERROR: proto-index not found: ${protoIndexPath}. Run proto-index.mjs first.`);
  process.exit(1);
}
const protoIndex = JSON.parse(fs.readFileSync(protoIndexPath, 'utf8'));
const protocols = protoIndex.protocols || {};

// 1. 已有审计结论（直接引用，不重复判定）
// 来源：docs/empty-ack-audit.md（216 轮 21 号：16 真实 / 4 设计如此 / 1 已修 1054）
const KNOWN_EMPTY_ACK_REAL = new Set([239, 309, 332, 683, 685, 1117, 1630, 1631, 1811, 1794, 1870, 1873, 1982, 2016, 2125, 2128]);
const KNOWN_EMPTY_ACK_DESIGN = new Set([726, 1869, 2124, 1955]);
// 来源：docs/echo-facade-audit.md（218 轮：62 已真做，402/498/500/642/748 为已知回显门面）
const KNOWN_ECHO_FACADE = new Set([402, 498, 500, 642, 748]);

// 2. 提取所有 handler 函数体
const handlers = []; // { id, file, line, body }
for (const { rel, src } of serverSources()) {
  if (!declaresHandlerTable(src)) continue;
  const lines = src.split('\n');
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const hm = line.match(/^  (\d+):\s*\(/);
    if (hm) {
      if (cur) handlers.push(cur);
      cur = { id: Number(hm[1]), file: rel, line: i + 1, lines: [line] };
    } else if (cur) {
      if (/^\};\s*$/.test(line)) {
        handlers.push(cur);
        cur = null;
      } else {
        cur.lines.push(line);
      }
    }
  }
  if (cur) handlers.push(cur);
}

// 3. 判定规则
const RE_WRITE = /\b(?:world\.save|saveWorld|savePlayer|store\.save)\s*\(|\b(?:p|player|g|guild|room|acc|rec)\.[A-Za-z_$][\w$.]*\s*(?:=|\+=|-=|\.push\(|\.set\(|\.delete\(|\.splice\()/;
const RE_REWARD_COST = /\b(?:giveItem|addItem|grant\w*|award\w*|reward\w*|cost\w*|deduct\w*|consume\w*|delItem|removeItem|takeItem|addMoney|addGold|addExp|claim\w*|buy\w*|unlock\w*|upgrade\w*|activate\w*|forge\w*|inlay\w*|hecheng\w*|donate\w*|sign\w*|pushBag|sendBag|pushAttrs|pushCurrency|sendReward|itemChange|rcPush\w*)\s*\(/i;
const RE_DOMAIN_MUT = /\b(?:[a-z]{2,4}[A-Z][A-Za-z0-9]*)\s*\(\s*(?:p|player|ctx|world|g|room)\b/;

const results = [];
let suspectCount = 0;

for (const h of handlers) {
  const body = h.lines.join('\n');
  const id = h.id;
  const pInfo = protocols[String(id)] || {};

  // 已有审计直接引用
  let knownAudit = null;
  if (KNOWN_EMPTY_ACK_REAL.has(id)) knownAudit = 'empty-ack-audit:REAL';
  else if (KNOWN_EMPTY_ACK_DESIGN.has(id)) knownAudit = 'empty-ack-audit:BY_DESIGN';
  else if (KNOWN_ECHO_FACADE.has(id)) knownAudit = 'echo-facade-audit:ECHO_FACADE';

  const hasAck = /\b(?:ackCode\s*\(|ctx\.ack\s*\()/.test(body);
  // 提取所有显式下发的 msgId
  const sentIds = new Set();
  for (const m of body.matchAll(/\b(?:ctx|c)\s*\.\s*(?:send|push|ack)\s*\(\s*(\d+)/g)) sentIds.add(Number(m[1]));
  for (const m of body.matchAll(/\b(?:sendAs|ackCode)\s*\([^,)]*,\s*(\d+)/g)) sentIds.add(Number(m[1]));
  const companionIds = [...sentIds].filter((x) => x !== id);

  // 检查是否发送了非空 payload（不只是 {} 或 code）
  const sendsSameIdWithBody = new RegExp(`\\b(?:ctx|c)\\.send\\(\\s*${id}\\s*,\\s*\\{[^}]{2,}`).test(body);
  const hasCompanionPush = companionIds.length > 0 || /\bpush[A-Z][A-Za-z0-9]*\s*\(/.test(body);
  const hasWrite = RE_WRITE.test(body);
  const hasRewardCost = RE_REWARD_COST.test(body);
  const hasDomainHelper = RE_DOMAIN_MUT.test(body);

  // 是否「疑似只回话」：
  // 1) 未在 empty-ack-audit 确认为 REAL / BY_DESIGN
  // 2) 没有写存档/写玩家状态、没有发奖/扣费、没有伴随 S2C 推送、没有领域变更 helper
  // 3) 仅回 ack/code 或仅回同号空体（或已知 echo-facade）
  let isSuspect = false;
  let reason = '';
  if (knownAudit === 'empty-ack-audit:REAL' || knownAudit === 'empty-ack-audit:BY_DESIGN') {
    isSuspect = false;
    reason = knownAudit;
  } else if (knownAudit === 'echo-facade-audit:ECHO_FACADE') {
    isSuspect = true;
    reason = knownAudit;
  } else if (!hasWrite && !hasRewardCost && !hasCompanionPush && !hasDomainHelper && (hasAck || !sendsSameIdWithBody)) {
    isSuspect = true;
    reason = hasAck ? 'ack_only_no_write_no_push' : 'no_write_no_reward_no_push';
  }

  // 对照客户端回调期望
  const clientRecvs = pInfo.clientReceives || [];
  const clientFieldsRead = [...new Set(clientRecvs.flatMap((r) => r.fieldsRead || []))];
  const expectsRespBody = Boolean(pInfo.respType) || clientFieldsRead.length > 0;
  const expectsRewardOrBagPush = /10\b/.test(JSON.stringify(companionIds)) ? false : (
    (pInfo.clientSends || []).some((s) => /Reward|Award|Gift|Claim|Buy|LingQu|QianDao|Sign/i.test(s.file + ' ' + s.symbol))
  );

  if (isSuspect) suspectCount++;

  results.push({
    msgId: id,
    file: h.file,
    line: h.line,
    isSuspect,
    reason: reason || (hasWrite ? 'has_write' : hasRewardCost ? 'has_reward_cost' : hasCompanionPush ? 'has_companion_push' : 'ok'),
    knownAudit,
    hasAck,
    sendsSameIdWithBody,
    companionIds,
    expectsRespBody,
    clientFieldsRead,
    expectsRewardOrBagPush,
  });
}

const suspects = results.filter((r) => r.isSuspect);
const output = {
  meta: {
    generatedAt: new Date().toISOString(),
    clientDir: clientDirArg,
    totalHandlers: results.length,
    suspectCount: suspects.length,
    knownEmptyAckReal: KNOWN_EMPTY_ACK_REAL.size,
    knownEmptyAckDesign: KNOWN_EMPTY_ACK_DESIGN.size,
    knownEchoFacade: KNOWN_ECHO_FACADE.size,
  },
  suspects,
  all: results,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
console.log(`ACK_ONLY_WRITTEN path=${path.relative(ROOT, outPath)} handlers=${results.length} suspects=${suspects.length}`);

if (hasFlag('--selfcheck')) {
  const byId = new Map(results.map((r) => [r.msgId, r]));
  // 1962 宝石镶嵌有真实写入，不应判为 suspect；498 已知回显门面应为 suspect
  if (byId.get(1962)?.isSuspect !== false) {
    console.error('SELFCHECK FAIL: 1962 should not be suspect');
    process.exit(2);
  }
  if (byId.get(498)?.isSuspect !== true) {
    console.error('SELFCHECK FAIL: 498 should be suspect');
    process.exit(2);
  }
  console.log('SELFCHECK OK');
}
