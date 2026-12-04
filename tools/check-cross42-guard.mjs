import { readServerSource } from './lib/server-src.mjs';
// 第 226 轮：跨服（C2S_42 / S2C_43）与 36 顶号交叉的守卫探针。
// 依据：子代理 cross42-audit（/workspace/.tmp/r227/cross42-audit.md）的取证结论——
//   ① 42=CrossRequest{tchToken,address,port}，客户端只有 code==0 且 body!=null 才 destroyInstance + connectKuaFu；
//   ② 本服「回 42 就留在主服」三重不可能（无 it 字段 / handler 无该分支 / code!=0 被 0==n 挡住）；
//   ③ 最有害的变体是「code=0 + 空 address」：拼出 wss://":0" 让 new WebSocket 同步抛异常，
//      _connected_kuafu 永久卡 1，且 5 秒兜底定时器设在那一行之后（永不执行）；
//   ④ 真跨服需第二 socket 换轨 + 43 回迁 + 防 36 打到 kua 连接，仓库里没有客户端跨服入口 UI。
// 因此本仓决定：不实现 42/43（ROADMAP 记 deferred-external），本探针守「不许悄悄伪造跨服回包」。
import { readFileSync } from 'node:fs';

const fails = [];
let pass = 0;
const ok = (name, cond, extra = '') => {
  if (cond) pass++; else fails.push(name);
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const idx = readServerSource();

// A) 不得出现 42/43 的 handler（一旦有人加上，就可能触发上面 ③ 的致命变体）
ok('index.ts 没有 42 handler', !/^  42: \(/m.test(idx));
ok('index.ts 没有 43 handler', !/^  43: \(/m.test(idx));

// B) 不得在任何地方给客户端发 42 / 43（发空 body 的 code=0 会让客户端拼出非法 ws 地址）
const send42 = idx.match(/ctx\.send\(42,|ackCode\(ctx, 42|ctx\.push\(42,/g) ?? [];
const send43 = idx.match(/ctx\.send\(43,|ackCode\(ctx, 43,|ctx\.push\(43,/g) ?? [];
ok('index.ts 不向客户端发 42', send42.length === 0, 'hits=' + send42.length);
ok('index.ts 不向客户端发 43', send43.length === 0, 'hits=' + send43.length);

// C) 登录载荷的 crossStatus 必须是 0（这是客户端能读到的唯一真实信号：本服不是跨服）
const crossStatusHits = idx.match(/crossStatus:\s*(\d+)/g) ?? [];
ok('登录载荷声明了 crossStatus', crossStatusHits.length > 0, JSON.stringify(crossStatusHits.slice(0, 4)));
ok('crossStatus 恒为 0（本服不冒充跨服）', crossStatusHits.every((s) => /crossStatus:\s*0$/.test(s)), JSON.stringify(crossStatusHits));

// D) 一旦将来真做跨服，36 绝不能打到 kua 连接上（客户端 onSocketConnectClosed(2) 会 destroy 两条 socket）。
//    现在的形态是「无 kua 端点」，所以这里守「没有把跨服地址指到主端口的自造实现」。
const kuaHits = idx.match(/KUA_|KU_PORT|kuaPort|connectKua/g) ?? [];
ok('index.ts 没有自造 kua 端点（避免把跨服地址指回主端口被 kickSameRole 踢自己）', kuaHits.length === 0, JSON.stringify(kuaHits.slice(0, 4)));

// E) 36 顶号通知仍在（跨服决策不影响已完成的本服顶号语义）
const mp = read('server/src/core/multiplayer.ts');
ok('multiplayer.ts 仍发 36{it:2}（顶号通知）', /emit\(q, 36, \{ it: 2 \}\)/.test(mp));
ok('36 发在 announceLeave 之前（客户端先断自己再收离场）', (() => {
  const i36 = mp.indexOf('emit(q, 36, { it: 2 })');
  // 注意：必须找调用点 announceLeave(q, mapId)，不能找函数定义（定义在 kickSameRole 之前）。
  const iLeave = mp.indexOf('announceLeave(q, mapId)');
  return i36 >= 0 && (iLeave < 0 || i36 < iLeave);
})());

// F) 决策留档：status 里必须有 deferred-external 依据，否则下轮会重新纠结做不做
const st = read('docs/status.md');
ok('status.md 记了跨服 42 的 deferred-external 决策', /deferred-external/.test(st) && /42/.test(st));

console.log('');
if (fails.length) { console.log('CROSS42_GUARD FAIL pass=' + pass + ' fail=' + fails.length + ' ' + fails.slice(0, 5).join(' | ')); process.exit(1); }
console.log('CROSS42_GUARD OK pass=' + pass + ' fail=0');
