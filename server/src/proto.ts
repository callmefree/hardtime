// Protocol access: encode/decode game messages by msgId using the protobuf
// schema reverse-engineered from the client bundle (proto/gamepb.proto).
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
// M4 protocol switch: PROTO_DIR=hot makes the server speak the 1.0.482 hot-update
// table (proto/hot/, C2S 727 / S2C 1064); empty (default) keeps the APK table
// (proto/, 226/303) byte-identical to the pre-switch behaviour, protecting the
// old-table client and the 40-probe regression baseline. The 9100 acceptance
// service for the hot-update client must be started with PROTO_DIR=hot.
const PROTO_DIR = process.env.PROTO_DIR ?? '';
/** True when the server speaks the 1.0.482 hot-update table (proto/hot/, 727/1064). */
export function isHot(): boolean { return PROTO_DIR === 'hot'; }
export const protoRoot = PROTO_DIR
  ? join(here, '..', '..', 'proto', PROTO_DIR)
  : join(here, '..', '..', 'proto');

const root = protobuf.loadSync(join(protoRoot, 'gamepb.proto'));
const msgmap = JSON.parse(readFileSync(join(protoRoot, 'msgmap.json'), 'utf8')) as {
  req: Record<string, string>;
  resp: Record<string, string>;
};

function type(name: string): protobuf.Type {
  const t = root.lookupType(name);
  if (!t) throw new Error(`unknown message type ${name}`);
  return t;
}

export function reqType(msgId: number): protobuf.Type | null {
  const n = msgmap.req[String(msgId)];
  return n ? type(n) : null;
}

export function respType(msgId: number): protobuf.Type | null {
  const n = msgmap.resp[String(msgId)];
  return n ? type(n) : null;
}

export function reqName(msgId: number): string | null {
  return msgmap.req[String(msgId)] ?? null;
}

export function respName(msgId: number): string | null {
  return msgmap.resp[String(msgId)] ?? null;
}

/** Decode a C2S payload into a plain object (null when no payload). */
export function decodeReq(msgId: number, payload: Buffer): Record<string, unknown> | null {
  if (!payload || payload.length === 0) return null;
  const t = reqType(msgId);
  if (!t) return null;
  const msg = t.decode(payload);
  return t.toObject(msg, { longs: Number, enums: Number, defaults: false }) as Record<string, unknown>;
}

/** Decode a S2C payload with the response type (probe scripts use this). */
export function decodeResp(msgId: number, payload: Buffer): Record<string, unknown> | null {
  if (!payload || payload.length === 0) return null;
  const t = respType(msgId);
  if (!t) return null;
  const msg = t.decode(payload);
  return t.toObject(msg, { longs: Number, enums: Number, defaults: false }) as Record<string, unknown>;
}

/**
 * Coerce plain objects to the field types protobufjs expects (numbers arriving
 * for `string` fields are the usual mismatch) and drop unknown keys.
 */
function coerce(t: protobuf.Type, body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    const f = t.fields[k];
    if (!f) continue;
    if (v === null || v === undefined) continue;
    if (f.repeated || f.map) { out[k] = v; continue; }
    if (f.type === 'string' && typeof v !== 'string') out[k] = String(v);
    else out[k] = v;
  }
  return out;
}

/**
 * Build a fully-populated default object for a message type: every field gets a
 * type-appropriate zero value (0 / "" / [] / {} / nested blank). Sending that
 * instead of a sparse object keeps the client from dereferencing undefined.
 */
export function blank(typeName: string, depth = 0): Record<string, unknown> {
  const t = type(typeName);
  return blankOf(t, depth);
}

function blankOf(t: protobuf.Type, depth: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (depth > 2) return out;
  for (const [name, f] of Object.entries(t.fields)) {
    if (f.map) out[name] = {};
    else if (f.repeated) out[name] = [];
    else if (f.resolvedType instanceof protobuf.Type) out[name] = blankOf(f.resolvedType, depth + 1);
    else if (f.type === 'string') out[name] = '';
    else if (f.type === 'bool') out[name] = false;
    else if (f.type === 'bytes') out[name] = Buffer.alloc(0);
    else out[name] = 0;
  }
  return out;
}

/** Blank object for the response type registered for msgId. */
export function blankResp(msgId: number): Record<string, unknown> | null {
  const n = msgmap.resp[String(msgId)];
  return n ? blank(n) : null;
}

/** Encode an S2C payload for msgId. Returns empty buffer when body is null. */
export function encodeResp(msgId: number, body: Record<string, unknown> | null): Buffer {
  if (!body) return Buffer.alloc(0);
  const t = respType(msgId);
  if (!t) throw new Error(`no response type for msgId ${msgId}`);
  const cooked = coerce(t, body);
  const err = t.verify(cooked);
  if (err) throw new Error(`verify ${respName(msgId)}: ${err}`);
  return Buffer.from(t.encode(t.create(cooked)).finish());
}

/** Same as encodeResp but for an arbitrary message type name. */
export function encodeAs(typeName: string, body: Record<string, unknown> | null): Buffer {
  if (!body) return Buffer.alloc(0);
  const t = type(typeName);
  const cooked = coerce(t, body);
  const err = t.verify(cooked);
  if (err) throw new Error(`verify ${typeName}: ${err}`);
  return Buffer.from(t.encode(t.create(cooked)).finish());
}
