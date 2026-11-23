#!/usr/bin/env node
// Official-server frame recorder sink (host side).
//
// The patched Cocos client (tools/rec-patch.py) prints one logcat line per hex
// chunk:
//   [REC]S2C <seq> <ms> <len> <chunk>/<total> <hex>
//   [REC]C2S <seq> <ms> <len> <chunk>/<total> <hex>
//   [REC]CONN <url> <ms>
// This process streams adb logcat, reassembles chunks into frames and writes
// them to <out>/frames.jsonl, with a live counter in <out>/stats.json.
//
// Usage:
//   node tools/realdevice/rec-official.mjs --out captures/official/20261123-0930 [--serial 192.168.1.221:5555] [--adb PATH]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const argOf = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const ADB = argOf('--adb', process.env.ADB || '/workspace/.tmp-adb/platform-tools/adb');
const SERIAL = argOf('--serial', process.env.RD_DEV || '192.168.1.221:5555');
const OUT = argOf('--out', path.join('captures/official', new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)));

fs.mkdirSync(OUT, { recursive: true });
const framesPath = path.join(OUT, 'frames.jsonl');
const statsPath = path.join(OUT, 'stats.json');
const out = fs.createWriteStream(framesPath, { flags: 'a' });

const pending = new Map();
const st = {
  startedAt: new Date().toISOString(), out: OUT, serial: SERIAL,
  frames: 0, s2c: 0, c2s: 0, bytes: 0, hexChars: 0,
  firstFrameAt: null, lastFrameAt: null, lastSeq: 0, gaps: 0, badLines: 0,
  conns: [], pending: 0, logcatRuns: 0,
};

function writeStats() {
  st.pending = pending.size;
  fs.writeFileSync(statsPath + '.tmp', JSON.stringify(st, null, 1));
  fs.renameSync(statsPath + '.tmp', statsPath);
}

const hexOk = (h) => /^[0-9a-f]*$/.test(h);

function onLine(line) {
  const i = line.indexOf('[REC]');
  if (i < 0) return;
  const body = line.slice(i + 5).trim();
  const sp = body.indexOf(' ');
  const kind = sp < 0 ? body : body.slice(0, sp);
  if (kind === 'CONN') {
    const url = (body.slice(5).trim().split(' ')[0] || '');
    st.conns.push({ url, at: new Date().toISOString() });
    console.log('[rec] CONN ' + url);
    writeStats();
    return;
  }
  if (kind !== 'S2C' && kind !== 'C2S') return;
  const parts = body.split(' ');
  if (parts.length < 6) { st.badLines++; return; }
  const seq = Number(parts[1]);
  const ms = Number(parts[2]);
  const len = Number(parts[3]);
  const pair = String(parts[4]).split('/');
  const ci = Number(pair[0]);
  const ct = Number(pair[1]);
  const hex = parts.slice(5).join('');
  if (!Number.isFinite(seq) || !Number.isFinite(len) || !Number.isFinite(ci) || !Number.isFinite(ct)) { st.badLines++; return; }
  if (hex && !hexOk(hex)) { st.badLines++; return; }
  let rec = pending.get(seq);
  if (!rec) { rec = { dir: kind, ms, len, total: ct, parts: new Array(ct), got: 0 }; pending.set(seq, rec); }
  if (rec.parts[ci - 1] === undefined) { rec.parts[ci - 1] = hex; rec.got++; }
  if (rec.got === rec.total) {
    pending.delete(seq);
    const full = rec.parts.join('');
    if (seq > st.lastSeq + 1) st.gaps += seq - st.lastSeq - 1;
    st.lastSeq = Math.max(st.lastSeq, seq);
    st.frames++; st.bytes += rec.len; st.hexChars += full.length;
    if (rec.dir === 'S2C') st.s2c++; else st.c2s++;
    const t = new Date(rec.ms).toISOString();
    if (!st.firstFrameAt) st.firstFrameAt = t;
    st.lastFrameAt = t;
    out.write(JSON.stringify({ t, ms: rec.ms, dir: rec.dir, seq, len: rec.len, hex: full }) + '\n');
  }
}

let buf = '';
function feed(chunk) {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx);
    buf = buf.slice(idx + 1);
    if (line.includes('[REC]')) onLine(line);
  }
  if (buf.length > 1 << 20) buf = buf.slice(-4096);
}

function runLogcat() {
  st.logcatRuns++;
  const args = ['-s', SERIAL, 'logcat', '-v', 'raw', '-s', 'Cocos:V'];
  const p = spawn(ADB, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', feed);
  p.stderr.setEncoding('utf8');
  p.stderr.on('data', (d) => { const s = String(d).trim(); if (s) console.error('[adb] ' + s.slice(0, 200)); });
  p.on('exit', (code) => {
    console.error('[rec] logcat exited code=' + code + ', restarting in 2s');
    setTimeout(runLogcat, 2000);
  });
  return p;
}

process.on('SIGINT', () => { writeStats(); out.end(() => process.exit(0)); });
process.on('SIGTERM', () => { writeStats(); out.end(() => process.exit(0)); });

setInterval(() => {
  writeStats();
  console.log('[rec] frames=' + st.frames + ' s2c=' + st.s2c + ' c2s=' + st.c2s +
    ' bytes=' + st.bytes + ' gaps=' + st.gaps + ' pending=' + pending.size + ' conns=' + st.conns.length);
}, 10000);
setInterval(writeStats, 2000);

writeStats();
console.log('[rec] sink started out=' + OUT + ' serial=' + SERIAL);
runLogcat();
