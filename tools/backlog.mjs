import { readServerSource } from './lib/server-src.mjs';
// 生成 P2 待办清单：把未实现的 C2S 按「客户端哪个模块在发」归类
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const mm = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const src = readServerSource();
const handled = new Set([...src.matchAll(/^\s{2}(\d+):\s*\(/gm)].map((m) => Number(m[1])));

// traffic 统计
const seen = new Map();
const capDir = 'captures';
for (const f of readdirSync(capDir).filter((x) => x.endsWith('.jsonl'))) {
  for (const line of readFileSync(join(capDir, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r.kind === 'c2s') seen.set(Number(r.msgId), (seen.get(Number(r.msgId)) ?? 0) + 1);
    } catch {}
  }
}

// 客户端模块索引：msgId -> Set(模块名)
const mods = new Map();
const files = readdirSync('client-js').filter((f) => f.endsWith('.ts'));
const cache = files.map((f) => [f.replace(/\.ts$/, ''), readFileSync(join('client-js', f), 'utf8')]);
for (let id = 1; id <= 800; id++) {
  // 只认「发送点」：sendMsg(...) / sendMsgCallBack(...) 里引用的 C2S_xx，
  // 避免 MessageProto.ts（集中定义枚举）把几百条都算成同一個模块
  const re = new RegExp(`sendMsg\\w*\\(\\s*[\\w$.]+\\.C2S_${id}(?![0-9])`);
  const hit = [];
  for (const [name, text] of cache) if (re.test(text)) hit.push(name);
  if (hit.length) mods.set(id, hit);
}

const proto = readFileSync('proto/hot/gamepb.proto', 'utf8');
function fieldsOf(type) {
  const m = new RegExp(`message ${type} \\{([\\s\\S]*?)\\n\\}`).exec(proto);
  if (!m) return null;
  return m[1].split('\n').map((l) => l.trim()).filter(Boolean);
}
/** 响应体是否只有 repeated 字段（空列表 → 0 字节编码） */
function onlyRepeated(type) {
  const f = fieldsOf(type);
  if (!f) return false;
  return f.every((l) => l.startsWith('repeated'));
}

const rows = [];
for (const [idStr, type] of Object.entries(mm.resp)) {
  const id = Number(idStr);
  if (handled.has(id)) continue;
  const reqType = mm.req[idStr] ?? null;
  const users = mods.get(id) ?? [];
  rows.push({
    id,
    req: reqType ?? '（无请求体）',
    resp: type,
    count: seen.get(id) ?? 0,
    onlyRepeated: onlyRepeated(type),
    mods: users.slice(0, 4),
  });
}
rows.sort((a, b) => b.count - a.count || a.id - b.id);

// 按主模块分组
const groups = new Map();
for (const r of rows) {
  const key = r.mods[0] ?? '（客户端未引用）';
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(r);
}

const lines = [];
lines.push('# P2 待办清单（未实现的 C2S，按客户端模块归类）');
lines.push('');
lines.push('> 由 `node tools/backlog.mjs` 生成。`seen` = 抓包里该消息出现次数；`空包` = 响应只有 repeated 字段，全空编码为 0 字节（客户端会当 null，所以要么给至少一条真实数据，要么干脆不回）。');
lines.push('');
lines.push(`- 未实现：**${rows.length}** 条（其中客户端实测发过 **${rows.filter((r) => r.count > 0).length}** 条）`);
lines.push(`- 涉及客户端模块：**${groups.size}** 个`);
lines.push('');
for (const [mod, list] of [...groups.entries()].sort((a, b) => b[1].reduce((s, r) => s + r.count, 0) - a[1].reduce((s, r) => s + r.count, 0))) {
  const total = list.reduce((s, r) => s + r.count, 0);
  lines.push(`## ${mod}（${list.length} 条，seen ${total}）`);
  lines.push('');
  lines.push('| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |');
  lines.push('|---|---|---|---|---|---|');
  for (const r of list) {
    const others = r.mods.slice(1).join(', ');
    lines.push(`| ${r.id} | \`${r.req}\` | \`${r.resp}\` | ${r.count} | ${r.onlyRepeated ? '是' : ''} | ${others} |`);
  }
  lines.push('');
}
lines.push('---');
lines.push('');
lines.push('## 建议的推进顺序');
lines.push('');
lines.push('1. **装备深化**：`JingzaoDlg`(精造) / `EquipUpgradeDlg`(升级) / `QiangHuaLianSuoDlg`(强化连锁) / `ItemManager` —— 直接挂在已有背包与装备穿上，配置表（`EquipUpgradeData` 等）已经在 `server/data/config/`。');
lines.push('2. **拍卖行**：`AuctionManager` 7 条 —— 主城建筑已定位 `(360,1070)`，单机可以给一个「只有自己的挂单」的极简实现。');
lines.push('3. **聊天/好友**：`ChatManager`(4) + `SocialManager`(1) + `HomeEnterDlg` —— 单机可做本地频道与假好友列表。');
lines.push('4. **组队副本**：`TeamFubenManager`(2) + `FubenMeetingView`(3) —— 单机退化成「单人房间」，协议照发。');
lines.push('5. **幻化**：`HuanhuaManager`(1)，依赖外观配置，优先级低。');
lines.push('6. **115 条「客户端未引用」**：这些只有响应类型、客户端从不发对应请求，属于服务端主动推送或弃用消息，等前面系统铺开后再按需补。');
lines.push('');
writeFileSync('docs/p2-backlog.md', lines.join('\n'));
console.log(`backlog: ${rows.length} unimplemented, ${groups.size} modules -> docs/p2-backlog.md`);
