// gen_proto.mjs — 从客户端 gamepb.js 的 decode 函数反生成 .proto 与字段清单。
//
// 静态生成的 protobuf 代码里，decode 是唯一带"字段号 → 类型"完整表的地方：
//   case 3:r.port=t.int32();break;
//   case 3:r.players&&r.players.length||(r.players=[]),r.players.push(p.AuthPlayer.decode(t,t.uint32()));break;
// 因此以 decode 为准反推，encode 只做交叉校验（见 verify_proto.mjs）。
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_BUNDLE =
  '/workspace/.tmp/yxmxt/app-assets/assets/assets/script/index.js';
const BUNDLE = process.env.GAME_BUNDLE ?? DEFAULT_BUNDLE;

const SCALARS = new Set([
  'string', 'bytes', 'bool',
  'int32', 'uint32', 'sint32', 'fixed32', 'sfixed32',
  'int64', 'uint64', 'sint64', 'fixed64', 'sfixed64',
  'float', 'double',
]);

export function parseSchema() {
  const text = fs.readFileSync(BUNDLE, 'utf8');
  const start = text.indexOf('chunks:///_virtual/gamepb.js"');
  const next = text.indexOf('System.register(', start + 10);
  const body = text.slice(start, next > 0 ? next : text.length);

  const marks = [...body.matchAll(/p\.([A-Za-z0-9_]+)=function\(\)\{/g)];
  const messages = [];
  for (let i = 0; i < marks.length; i += 1) {
    const name = marks[i][1];
    const from = marks[i].index;
    const to = i + 1 < marks.length ? marks[i + 1].index : body.length;
    const block = body.slice(from, to);

    const decStart = block.indexOf('.decode=function');
    if (decStart < 0) continue;
    const decEnd = block.indexOf('.fromObject=function', decStart);
    const dec = block.slice(decStart, decEnd > 0 ? decEnd : block.length);
    const swStart = dec.indexOf('switch(');
    const swEnd = dec.lastIndexOf('default:');
    const sw = dec.slice(swStart, swEnd > 0 ? swEnd : dec.length);

    const fields = [];
    for (const c of sw.matchAll(/case\s+(\d+)\s*:([\s\S]*?)(?=case\s+\d+\s*:|$)/g)) {
      const tag = Number(c[1]);
      const stmt = c[2].replace(/\s+/g, '');
      const nameHit = stmt.match(/r\.([A-Za-z0-9_]+)/);
      if (!nameHit) continue;
      const repeated = /\.push\(/.test(stmt);
      const nested = stmt.match(/p\.([A-Za-z0-9_]+)\.decode\(/);
      const scalar = [...stmt.matchAll(/t\.([a-z0-9]+)\(\)/g)].map((m) => m[1]).pop();
      let type;
      let kind;
      if (nested) {
        type = nested[1];
        kind = 'message';
      } else if (scalar && SCALARS.has(scalar)) {
        type = scalar;
        kind = 'scalar';
      } else {
        type = 'bytes';
        kind = 'unknown';
      }
      fields.push({ name: nameHit[1], tag, type, kind, repeated });
    }
    fields.sort((a, b) => a.tag - b.tag);
    messages.push({ name, fields });
  }
  return messages;
}

function toProto(messages) {
  // Keep the APK (default) header byte-identical to the committed proto/gamepb.proto;
  // when pointed at another bundle (e.g. the hot update), record the real source.
  const sourceLine = BUNDLE === DEFAULT_BUNDLE
    ? '// 反生成自 com.yxmxt.hardtime.tt v115 的 assets/assets/script/index.js::gamepb.js'
    : `// 反生成自 com.yxmxt.hardtime.tt 的 ${BUNDLE}::gamepb.js`;
  const lines = [
    sourceLine,
    '// 字段号/类型来自客户端 decode() 的 case 表；生成脚本 tools/gen_proto.mjs',
    'syntax = "proto3";',
    '',
    'package hardtime;',
    '',
  ];
  for (const m of messages) {
    lines.push(`message ${m.name} {`);
    if (m.fields.length === 0) lines.push('  reserved 1 to 64; // 空消息（客户端无字段）');
    for (const f of m.fields) {
      const label = f.repeated ? 'repeated ' : '';
      lines.push(`  ${label}${f.type} ${f.name} = ${f.tag};`);
    }
    lines.push('}', '');
  }
  return lines.join('\n');
}

// r348 Batch 11B：OLD 表（proto/ 根）已摘除，生成物默认落 proto/hot（服务端唯一在用的表）。
const out = process.argv[2] ?? 'proto/hot';
const messages = parseSchema();
const dir = path.resolve(out);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'gamepb.proto'), toProto(messages), 'utf8');
fs.writeFileSync(
  path.join(dir, 'schema.json'),
  JSON.stringify({ source: BUNDLE, message_count: messages.length, messages }, null, 1),
  'utf8',
);

const totalFields = messages.reduce((n, m) => n + m.fields.length, 0);
const unknown = messages.flatMap((m) => m.fields.filter((f) => f.kind === 'unknown').map((f) => `${m.name}.${f.name}`));
const empty = messages.filter((m) => m.fields.length === 0).map((m) => m.name);
console.log(`messages: ${messages.length}, fields: ${totalFields}`);
console.log(`empty messages: ${empty.length}${empty.length ? ' -> ' + empty.slice(0, 10).join(', ') : ''}`);
console.log(`unresolved field types: ${unknown.length}${unknown.length ? ' -> ' + unknown.slice(0, 10).join(', ') : ''}`);
console.log(`wrote ${path.join(dir, 'gamepb.proto')} (${toProto(messages).length} bytes)`);
