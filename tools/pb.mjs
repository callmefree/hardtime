// pb.mjs — 直接复用客户端打包进去的 gamepb 静态 protobuf 定义（237 个消息体）。
//
// gamepb.js 在 bundle 里被包成 "ESM 包装的 CJS"：
//   n.define(url, function(e, n, r, i, a){ ... r.exports = p ... }, () => ({"protobufjs/minimal": r}))
// 我们只需要把那个 factory 抠出来执行，require("protobufjs/minimal") 交给 npm 装的原版
// protobufjs 7.x（与客户端同代）。这样服务端编解码与客户端字节级一致。
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const minimal = require('protobufjs/minimal');

const BUNDLE =
  process.env.GAME_BUNDLE ?? '/workspace/.tmp/yxmxt/app-assets/assets/assets/script/index.js';

let cache = null;

export function loadGamePb() {
  if (cache) return cache;
  const text = fs.readFileSync(BUNDLE, 'utf8');
  const start = text.indexOf('chunks:///_virtual/gamepb.js"');
  if (start < 0) throw new Error('gamepb.js module not found in bundle');
  const next = text.indexOf('System.register(', start + 10);
  const body = text.slice(start, next > 0 ? next : text.length);

  const f0 = body.indexOf('(function(e,n,r,i,a){');
  const f1 = body.indexOf('(()=>({"protobufjs/minimal":r}))');
  if (f0 < 0 || f1 < 0) throw new Error('gamepb factory shape changed');
  let src = body.slice(f0, f1);
  src = src.replace(/[,\s]+$/, ''); // 去掉 factory 后紧跟 resolveMap 的逗号

  // 工厂尾部会调用外层 SystemJS 的导出函数 t("default", ...)，补一个 no-op 即可。
  const factory = new Function('t', `return ${src}`)((key, value) => value);

  const moduleObj = { exports: {} };
  factory(
    moduleObj.exports,
    (spec) => {
      if (spec === 'protobufjs/minimal') return minimal;
      throw new Error(`gamepb require unsupported: ${spec}`);
    },
    moduleObj,
  );
  cache = moduleObj.exports; // protobufjs.roots.default 命名空间
  return cache;
}

/** MsgId 枚举（C2S_n / S2C_n 数字表），从 MessageProto.ts 模块正文里解析。 */
export function loadMsgId() {
  const text = fs.readFileSync(BUNDLE, 'utf8');
  const start = text.indexOf('chunks:///_virtual/MessageProto.ts"');
  const next = text.indexOf('System.register(', start + 10);
  const body = text.slice(start, next > 0 ? next : text.length);
  const out = {};
  for (const m of body.matchAll(/t\[t\.(C2S|S2C)_(\d+)=(\d+)\]="\1_\2"/g)) {
    out[`${m[1]}_${m[2]}`] = Number(m[3]);
  }
  return out;
}
