// tools/realdevice/rd-case-lib.mjs — 真机验收用例的取证小工具（只读，不写存档）
//
// TRAFFIC_LOG / SERVER_LOG / WORLD_FILE 三个路径全部来自环境变量，默认指本轮 .tmp 目录：
// 绝不能指 captures/（覆盖率门禁夹具，第 220 轮被探针流量污染过）。
import { readFileSync, existsSync } from 'node:fs';

/** 读仓库配置表（反引号分隔，第二行是类型说明，跳过）。仅供断言推导期望值，不写文件。 */
export function configRows(name) {
  const p = new URL('../../server/data/config/' + name + '.txt', import.meta.url);
  const lines = readFileSync(p, 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const sep = String.fromCharCode(96);
  const head = lines[0].split(sep);
  return lines.slice(2).map((line) => {
    const cells = line.split(sep);
    const row = {};
    head.forEach((k, i) => { row[k] = cells[i] ?? ''; });
    return row;
  });
}

export const TRAFFIC = process.env.TRAFFIC_LOG ?? '/workspace/.tmp/r231/hot-traffic.jsonl';
export const SERVER_LOG = process.env.SERVER_LOG ?? '/workspace/.tmp/r231/hot.log';
export const WORLD = process.env.WORLD_FILE ?? '/workspace/.tmp/r231/world.json';

export function readTraffic() {
  if (!existsSync(TRAFFIC)) return [];
  const out = [];
  for (const line of readFileSync(TRAFFIC, 'utf8').split('\n')) {
    if (!line) continue;
    try { out.push(JSON.parse(line)); } catch { /* 半行忽略 */ }
  }
  return out;
}
export function readServerLog() {
  return existsSync(SERVER_LOG) ? readFileSync(SERVER_LOG, 'utf8') : '';
}
/** 存档回读：r299 起 world.save() 是 markDirty+1s debounce 异步原子写（store.ts）。
 *  「ack 后立刻 readWorld()」会读到旧值——rdcases/* 里的落盘断言已逐处改为
 *  waitPlayer/waitWallet/waitQuiet 有界轮询（40ms 步长 / ≤3000ms），这里只是同步单发读取，
 *  调用方必须自行保证时机（等回执 → 轮询），不要再裸读后直接断言。 */
export function readWorld() {
  return JSON.parse(readFileSync(WORLD, 'utf8'));
}
export function playerOf(world, api) {
  // 绝不回落到 world.players[0]：存档里有多角色时（本轮 test1/test2/第三角色），
  // 角色 id 对不上就静默取错人，断言会拿别人的钱包/台账比对，出现「莫名全绿或全红」。
  return world.players.find((x) => x.id === api.role.id) ?? {};
}
/** 找一条 S2C 帧里 attrs[key] 的数值（CurrencyChangeResp）。 */
export function attrOf(frame, key) {
  const hit = (frame?.d?.attrs ?? frame?.data?.attrs ?? []).find((a) => Number(a.key) === Number(key));
  return hit === undefined ? null : Number(hit.value);
}
/** 531 红点槽位是 IntMsg{it}；兼容裸数字（早期解码差异）。 */
export function slotOf(list, i) {
  if (!Array.isArray(list) || list.length <= i) return null;
  const v = list[i];
  const n = Number(v && typeof v === 'object' ? v.it : v);
  return Number.isFinite(n) ? n : null;
}
/** 背包按 tempId 汇总持有量：items 是数组（{uuid,tempId,count,bag,slot}），同一 tempId 可能多行。
 * 真机验收里凡是「材料增/减」判据一律走这里，避免各自手写 filter+reduce 出现口径分歧。 */
export function bagCount(player, tempId) {
  const id = String(tempId);
  let n = 0;
  for (const it of player?.items ?? []) {
    if (String(it?.tempId ?? '') !== id) continue;
    n += Math.max(0, Math.trunc(Number(it?.count) || 0));
  }
  return n;
}
/** 钱包口径：10001/10002 是 money 的双键镜像、10003/10004 是 gold 的双键镜像（第 227 轮方案 A）。
 * GM addItem 对这四个 id 走 p.money / p.gold，不进背包，所以货币判据必须用本条而不是 bagCount。 */
export function walletOf(player, tempId) {
  const id = String(tempId);
  if (id === '10001' || id === '10002') return Math.max(0, Math.trunc(Number(player?.money) || 0));
  if (id === '10003' || id === '10004') return Math.max(0, Math.trunc(Number(player?.gold) || 0));
  // 10201/10202 这类数字代币进 p.wallets（grantFwItem 口径），不在 items 数组里。
  if (player?.wallets && Object.prototype.hasOwnProperty.call(player.wallets, id)) {
    return Math.max(0, Math.trunc(Number(player.wallets[id]) || 0));
  }
  return bagCount(player, id);
}

/** 配置里的 'I0020001,5;10004,100' → [['I0020001',5],['10004',100]]；空串与畸形段跳过。
 * 发货类判据（F13③）不能用服务端日志里的数字：427/452/2142 的日志数字是配置计划值，
 * 只有背包/钱包前后比对才能证明真的发了货。 */
export function parseItems(spec) {
  return String(spec ?? '').split(';').map((s) => s.split(',')).map((p) => [String(p[0] ?? '').trim(), Number(p[1] ?? 0)]).filter(([t, n]) => !!t && Number.isFinite(n) && n > 0);
}

/** 日志/号段太长时统一截断，避免 evidence 撑爆输出。 */
export const tail = (s, n = 240) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(-n);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));