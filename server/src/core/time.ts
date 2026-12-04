// 日志时间戳前缀（r344 Batch 9G 从 index.ts 原样下沉，零行为变更）。
//
// 为什么放 core：`ts()` 原来只是 index.ts 的一个私有 const，`modules/blacksmith/index.ts` 的强化日志
// 也在用同名符号（漏 import ⇒ 运行期 ReferenceError）。模块不得 import index.ts（AGENTS §2.8），
// 所以这个纯函数下沉到 core，index.ts 与模块各自 import 同一份实现。
export const ts = () => new Date().toISOString().slice(11, 23);
