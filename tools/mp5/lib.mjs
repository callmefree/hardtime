// tools/mp5/lib.mjs — 5 人小群体检的可复用底座（只诊断，不接入 189 验收）。
// 能力：独立端口起隔离服（独立 world 副本 + TRAFFIC_LOG）、5 连接虚拟客户端、帧录制/等待、
//      报告条目（场景 / 状态 / 证据）。所有临时产物写 /workspace/.tmp/b11a/mp5/<场景>/。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, createWriteStream, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// r351 Batch 13A：默认仍是历史目录；需要按批次归档时用 MP5_TMP=/workspace/.tmp/<任务>/mp5 覆盖。
export const TMP = process.env.MP5_TMP || '/workspace/.tmp/b11a/mp5';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function loadCodec(protoDir = 'hot') {
  const base = protoDir === 'hot' ? join(ROOT, 'proto/hot') : join(ROOT, 'proto');
  const root = protobuf.loadSync(join(base, 'gamepb.proto'));
  const msgmap = JSON.parse(readFileSync(join(base, 'msgmap.json'), 'utf8'));
  const tOf = (id, kind) => {
    const n = kind === 'resp' ? (msgmap.resp[String(id)] ?? msgmap.req[String(id)]) : msgmap.req[String(id)];
    return n ? root.lookupType(n) : null;
  };
  const enc = (id, obj) => { const t = tOf(id, 'req'); if (!t) return Buffer.alloc(0); return Buffer.from(t.encode(t.fromObject(obj ?? {})).finish()); };
  const dec = (id, buf) => {
    const t = tOf(id, 'resp'); if (!t || !buf || !buf.length) return null;
    try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
  };
  return {
    root, msgmap, enc, dec,
    hasReq: (id) => !!msgmap.req[String(id)],
    hasResp: (id) => !!msgmap.resp[String(id)],
    reqName: (id) => msgmap.req[String(id)] ?? null,
    respName: (id) => msgmap.resp[String(id)] ?? null,
  };
}

function c2sFrame(msgId, uuid, payload) {
  const b = Buffer.alloc(8 + payload.length);
  b.writeInt16LE(payload.length + 6, 0); b.writeInt16LE(3, 2);
  b.writeInt16LE(msgId, 4); b.writeInt16LE(uuid, 6);
  payload.copy(b, 8);
  return b;
}

/** 一个虚拟客户端：连接、登录、发帧、收帧（含 14 字节 S2C 头解析）。 */
export class MpClient {
  constructor({ port, codec, tag = 'c', host = '127.0.0.1' }) {
    this.port = port; this.codec = codec; this.tag = tag; this.host = host;
    this.seq = 100 + Math.floor(Math.random() * 400);
    this.frames = []; this.ws = null; this.openError = null;
    this.accountId = ''; this.roleId = '';
  }
  async open(ms = 5000) {
    await new Promise((res) => {
      const ws = new WebSocket(`ws://${this.host}:${this.port}`);
      this.ws = ws;
      const timer = setTimeout(() => { this.openError = this.openError ?? 'open timeout'; res(); }, ms);
      ws.once('open', () => { clearTimeout(timer); res(); });
      ws.once('error', (e) => { this.openError = String(e?.message ?? e); clearTimeout(timer); res(); });
      ws.on('message', (raw) => {
        const b = Buffer.from(raw);
        if (b.length < 14) return;
        const id = b.readUInt16LE(6), uuid = b.readUInt16LE(8), code = b.readInt32LE(10);
        const payload = b.subarray(14);
        let body = null; try { body = this.codec.dec(id, payload); } catch { body = null; }
        this.frames.push({ id, uuid, code, body, bytes: payload.length, hex: payload.subarray(0, 24).toString('hex'), at: Date.now() });
      });
    });
    return this;
  }
  send(msgId, body, opts = {}) {
    const uuid = opts.uuid ?? this.seq++;
    const wait = opts.wait ?? 120;
    try { this.ws.send(c2sFrame(msgId, uuid, this.codec.enc(msgId, body))); } catch (e) { this.openError = String(e?.message ?? e); }
    if (wait > 0) return sleep(wait).then(() => uuid);
    return Promise.resolve(uuid);
  }
  async sendWait(msgId, body, pred = () => true, ms = 3000, opts = {}) {
    const uuid = await this.send(msgId, body, { ...opts, wait: 0 });
    const hit = await this.waitFor(msgId, (f) => f.uuid === uuid && pred(f), ms);
    return hit;
  }
  async waitFor(msgId, pred = () => true, ms = 3000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const hit = this.frames.find((f) => f.id === msgId && pred(f));
      if (hit) return hit;
      await sleep(40);
    }
    return null;
  }
  async waitCode(msgId, uuid, ms = 3000) { return this.waitFor(msgId, (f) => f.uuid === uuid, ms); }
  of(id) { return this.frames.filter((f) => f.id === id); }
  last(id) { const a = this.of(id); return a.length ? a[a.length - 1] : null; }
  clear() { this.frames.length = 0; }
  close() { try { this.ws?.close(); } catch {} }
  async login(accId, roleId) {
    this.accountId = accId; this.roleId = roleId;
    const u1 = await this.send(1, { accId }, { wait: 0 });
    const f1 = await this.waitCode(1, u1, 4000);
    if (!f1 || f1.code !== 0) return { ok: false, step: 'acc', frame: f1 ?? null };
    await sleep(80);
    const u3 = await this.send(3, { str: roleId }, { wait: 0 });
    const f3 = await this.waitCode(3, u3, 5000);
    if (!f3 || f3.code !== 0) return { ok: false, step: 'role', frame: f3 ?? null };
    await sleep(450);
    return { ok: true, f1, f3 };
  }
}

/** 隔离服：独立端口 + 独立 world 副本 + 独立 TRAFFIC_LOG。 */
export async function startServer({ port, worldFile, trafficLog, logFile, protoDir = 'hot', env = {}, readyMs = 25000 }) {
  mkdirSync(dirname(logFile), { recursive: true });
  mkdirSync(dirname(trafficLog), { recursive: true });
  const out = createWriteStream(logFile, { flags: 'a' });
  let buf = '';
  const proc = spawn(process.execPath, ['server/src/index.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), PROTO_DIR: protoDir, PROTO_DROP_AUDIT: '1', WORLD_FILE: worldFile, TRAFFIC_LOG: trafficLog, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const onData = (d) => { const s = d.toString(); buf += s; out.write(s); };
  proc.stdout.on('data', onData); proc.stderr.on('data', onData);
  const started = Date.now();
  let ready = false;
  while (Date.now() - started < readyMs) {
    if (/listening /.test(buf)) { ready = true; break; }
    if (proc.exitCode !== null) break;
    await sleep(80);
  }
  if (!ready) { try { proc.kill('SIGKILL'); } catch {} throw new Error('server not ready: ' + buf.split('\n').slice(-8).join(' | ')); }
  const handle = {
    proc, port, logPath: logFile, trafficLog,
    log: () => buf,
    stop: async () => {
      if (proc.exitCode !== null) return;
      proc.kill('SIGTERM');
      const t0 = Date.now();
      while (proc.exitCode === null && Date.now() - t0 < 6000) await sleep(60);
      if (proc.exitCode === null) { try { proc.kill('SIGKILL'); } catch {} }
      await sleep(120);
    },
  };
  return handle;
}

export function newClient(ctx, tag) { return new MpClient({ port: ctx.port, codec: ctx.codec, tag }); }

export function item(name, status, evidence, detail = '') {
  return { name, status, evidence: String(evidence ?? ''), detail: String(detail ?? '') };
}

export function fmtFrame(f) {
  if (!f) return 'none';
  return `S2C_${f.id} uuid=${f.uuid} code=${f.code} bytes=${f.bytes}` + (f.body ? ' ' + JSON.stringify(f.body).slice(0, 180) : '');
}

export function summarize(items) {
  const c = { ok: 0, partial: 0, broken: 0 };
  for (const i of items) c[i.status] = (c[i.status] ?? 0) + 1;
  return c;
}
