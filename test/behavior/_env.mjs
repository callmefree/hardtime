// test/behavior/_env.mjs —— 行为测试统一走 HOT 表（与 9100 验收服一致）。
// ESM 依赖按 import 顺序求值：本文件必须排在其他 import 之前，proto.ts 才能在求值期读到 PROTO_DIR=hot。
process.env.PROTO_DIR = 'hot';
