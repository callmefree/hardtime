// test/smoke/handlers.test.mjs —— 全 handler「能跑不崩」冒烟（Batch 10A）
//
// 口径（docs/refactor-modules-plan.md §22.14.2 的 482 个零覆盖 handler 就是为这类路径补的网）：
//   - 对 router 注册的每一个 C2S handler，用 msgmap 的 req 类型造最小合法载荷调用一次；
//     变体一 = protobuf 默认值（全 0/空），变体二 = 把所有 string 字段填成真实 id（见 _harness 的 COMMON_STR）；
//   - 断言只有三条：① 不抛异常；② 下发帧能按 resp 类型编码并解码回读；③ 源码 handler 表与 router 一一对应；
//   - 业务拒绝（负码 / 空状态 / 直接 return）算通过 —— 本用例测的是「能跑不崩」，不是业务正确性。
//
// 干净树（无 server/data）整文件 skip；有数据时全量跑。不起服、不写真实存档（见 _harness 的 world 副本）。
import '../behavior/_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HAS_DATA, MODULES, VARIANTS, buildFixture } from './_harness.mjs';
import { scanHandlerTable } from '../../tools/lib/server-src.mjs';

const SKIP = HAS_DATA ? false : 'no server/data';
const fx = HAS_DATA ? await buildFixture() : null;
const table = scanHandlerTable();
const moduleOf = (id) => {
  const rel = table.get(id)?.file ?? '';
  const m = /modules\/([^/]+)\//.exec(rel);
  return m ? m[1] : '?';
};

// 已知「send 的号在 msgmap 里没有 resp 类型」：生产环境 index.ts 的 send 会吞掉这帧（只打日志）。
// 310/312 是 fuben_room 的房间匹配/申请回包，属潜伏缺陷（见 §22.15），本批只登记不修；
// 将来新增同类别必须在这里显式登记，否则本用例红 —— 免得「服务端算了却发不出去」再次隐形。
const KNOWN_NO_RESP = new Set([310, 312]);
const seenNoResp = new Set();

// 模块注册对账：冒烟自己调 registerXxx，所以「index.ts 里删掉一行注册」本文件是看不见的。
// 这里直接对 index.ts 的 MODULE_REGISTRY 取原文比对，删/加/改名都会红（锚点取不到也红）。
test('smoke :: 冒烟注册的模块集合与 index.ts 的 MODULE_REGISTRY 一致', { skip: SKIP }, () => {
  const src = readFileSync(new URL('../../server/src/index.ts', import.meta.url), 'utf8');
  const at = src.indexOf('const MODULE_REGISTRY');
  const open = at < 0 ? -1 : src.indexOf('= [', at);
  const close = open < 0 ? -1 : src.indexOf('\n];', open);
  assert.ok(at >= 0 && open > at && close > open, 'anchor missing: index.ts 的 MODULE_REGISTRY 取不到');
  const block = src.slice(open, close);
  const pairs = [...block.matchAll(/\[\s*'([^']+)'\s*,\s*(register\w+)\s*\]/g)].map((m) => [m[1], m[2]]);
  assert.ok(pairs.length > 0, 'anchor missing: MODULE_REGISTRY 里没解析出任何模块');
  assert.deepEqual(pairs, MODULES, 'index.ts 的模块注册表与 test/smoke/_harness.mjs 的 MODULES 不一致');
});

test('smoke :: 源码 handler 表与 router 注册表一一对应', { skip: SKIP }, () => {
  const ids = [...table.keys()].sort((a, b) => a - b);
  // 双向逐号比对：少注册（源码表有、router 没有）与多注册（router 有、源码表没有）都要红。
  assert.deepEqual([...fx.routerIds].sort((a, b) => a - b), ids, 'router 注册表与源码 handler 表不是同一批号');
  const notFn = fx.routerIds.filter((id) => typeof fx.resolve(id) !== 'function');
  assert.deepEqual(notFn, [], '这些号注册进 router 但不是函数');
});

for (const id of fx?.routerIds ?? []) {
  test(`smoke :: C2S_${id} (${moduleOf(id)}) 不崩且回帧可解码`, { skip: SKIP }, () => {
    const failures = [];
    for (const variant of VARIANTS) {
      fx.restore();
      const payload = fx.payloadOf(id, variant);
      const { ctx, frames, encodeErrors } = fx.makeCtx();
      try {
        fx.resolve(id)(payload, ctx, 7);
      } catch (e) {
        const top = String(e?.stack ?? e).split('\n').slice(0, 5).join('\n');
        failures.push(`[${variant}] ${e?.name ?? 'Error'}: ${e?.message ?? e}\n${top}`);
        continue;
      }
      for (const f of encodeErrors) {
        // 该号本身没有 resp 类型 ⇒ 属 KNOWN_NO_RESP 类别（下方汇总用例单独判）；否则是硬失败。
        if (!fx.proto.respType(f.msgId) && !fx.proto.reqType(f.msgId)) failures.push(`[${variant}] 帧无任何消息类型 S2C_${f.msgId} via ${f.via}: ${f.msg}`);
        else if (!fx.proto.respType(f.msgId)) { if (f.via === 'send') seenNoResp.add(f.msgId); else failures.push(`[${variant}] push 帧不可编码 S2C_${f.msgId}: ${f.msg}`); }
        else failures.push(`[${variant}] 下发帧不可编码 S2C_${f.msgId} via ${f.via}: ${f.msg}`);
      }
      for (const f of frames) {
        if (!f.buf || f.buf.length === 0) continue;
        const back = fx.decodeFrame(f.msgId, f.buf);
        if (!back) failures.push(`[${variant}] 帧无法按 resp 类型解码回读 S2C_${f.msgId} (${f.buf.length}B)`);
      }
    }
    if (failures.length) assert.fail(`C2S_${id} ${moduleOf(id)} 崩溃/帧不可解码：\n` + failures.join('\n'));
  });
}

test('smoke :: send 帧缺 resp 类型的号与登记表一致（新增必须显式登记）', { skip: SKIP }, () => {
  const extra = [...seenNoResp].filter((id) => !KNOWN_NO_RESP.has(id)).sort((a, b) => a - b);
  assert.deepEqual(extra, [], '这些号 send 的帧在 msgmap 里没有 resp 类型（生产环境会被吞），请登记到 §22.15');
});