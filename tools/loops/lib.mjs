// tools/loops/lib.mjs — P6-3 主循环端到端场景的公共底座（复用 mp5 的隔离服/虚拟客户端）。
//
// 与 mp5 的差别只有两点：
//   1. 每条循环必须能回答「卡在哪一步」⇒ 提供 step() 记录器，返回 { steps, stuckAt }；
//   2. 端口段用 9390+，与 mp5（9360–9368）、验收（9100/19100/92x0）都不重叠。
import { ROOT, TMP, loadCodec, startServer, MpClient, sleep, fmtFrame } from '../mp5/lib.mjs';
export { ROOT, TMP, loadCodec, startServer, MpClient, sleep, fmtFrame };

/** 一条循环的步骤记录器：step(name, ok, evidence) 只记结论，第一个失败即 stuckAt。 */
export function tracker() {
  const steps = [];
  return {
    steps,
    step(name, ok, evidence = '') {
      steps.push({ name, ok: !!ok, evidence: String(evidence) });
      return !!ok;
    },
    get stuckAt() {
      const bad = steps.find((s) => !s.ok);
      return bad ? bad.name + (bad.evidence ? ' — ' + bad.evidence : '') : '';
    },
    get ok() { return steps.every((s) => s.ok); },
  };
}

/** 轮询等待某号的新帧（无 resp 类型的号只能按帧数增量等）。 */
export async function waitNewFrame(client, id, before, ms = 8000, pred = () => true) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const hit = client.frames.filter((f) => f.id === id).slice(before).find(pred);
    if (hit) return hit;
    await sleep(50);
  }
  return null;
}

/** 轮询等待 world.json 满足条件（服务端 save 是 1s debounce，读盘必须轮询）。 */
export async function waitWorld(worldPath, pred, ms = 6000) {
  const { readFileSync } = await import('node:fs');
  const end = Date.now() + ms;
  let last = null;
  while (Date.now() < end) {
    try { last = JSON.parse(readFileSync(worldPath, 'utf8')); } catch { last = null; }
    if (last && pred(last)) return last;
    await sleep(120);
  }
  return last;
}

/** 按 accountId 取存档里的角色。 */
export const byAcc = (w, acc) => (w?.players ?? []).find((p) => String(p.accountId) === acc) ?? null;
/** 背包里某 tempId 的总数。 */
export const countOf = (p, tempId) => (p?.items ?? []).filter((i) => String(i.tempId) === tempId)
  .reduce((s, i) => s + (Number(i.count) || 0), 0);