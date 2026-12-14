// test/behavior/_env.mjs —— 行为测试统一走 HOT 表（与 9100 验收服一致）。
// ESM 依赖按 import 顺序求值：本文件必须排在其他 import 之前，proto.ts 才能在求值期读到 PROTO_DIR=hot。
process.env.PROTO_DIR = 'hot';
// batch38: 行为测试默认开门禁旁路（业务链夹具直调 handler 验发奖/台账，不受 so 等级/窗拦截）；
// 门禁拒例专测（batch36/37/38 sysopen）须在各自文件内显式关旁路验证（见 batch38 头注）。
process.env.SYSOPEN_BYPASS = '1';
