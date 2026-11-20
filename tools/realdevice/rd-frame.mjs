#!/usr/bin/env node
// 真机帧比对：直接解析 adb exec-out screencap 的原始 RGBA 帧（无第三方依赖，仓库只有 ws/protobufjs）。
// 用途：UI 是否真的刷新了 —— 由「同一区域前后两帧的像素变化比例」判定，而不是靠肉眼看截图。
//
// 用法：
//   node tools/realdevice/rd-frame.mjs info <raw>
//   node tools/realdevice/rd-frame.mjs diff <a.raw> <b.raw> [--region x,y,w,h] [--threshold 0.01] [--json]
//
// 退出码：diff 模式下变化比例 >= threshold 输出 RD_FRAME CHANGED=1 rc=0；否则 CHANGED=0 rc=1。
import { readFileSync } from 'node:fs';

const HEADER = 12;

function loadRaw(file) {
  const buf = readFileSync(file);
  if (buf.length < HEADER + 4) throw new Error('raw too small: ' + file);
  const w = buf.readUInt32LE(0);
  const h = buf.readUInt32LE(4);
  const fmt = buf.readUInt32LE(8);
  const need = HEADER + w * h * 4;
  if (buf.length < need) throw new Error('raw truncated: ' + file + ' need=' + need + ' got=' + buf.length);
  return { w, h, fmt, buf, data: HEADER };
}
function parseRegion(arg) {
  if (!arg) return null;
  const p = String(arg).split(',').map((v) => Number(v.trim()));
  if (p.length !== 4 || p.some((v) => !Number.isFinite(v))) throw new Error('bad --region: ' + arg);
  return { x: p[0], y: p[1], w: p[2], h: p[3] };
}

function clampRegion(img, r) {
  if (!r) return { x: 0, y: 0, w: img.w, h: img.h };
  const x = Math.max(0, Math.min(img.w, Math.round(r.x)));
  const y = Math.max(0, Math.min(img.h, Math.round(r.y)));
  const w = Math.max(1, Math.min(img.w - x, Math.round(r.w)));
  const h = Math.max(1, Math.min(img.h - y, Math.round(r.h)));
  return { x, y, w, h };
}

function diff(a, b, region) {
  if (a.w !== b.w || a.h !== b.h) return { error: 'size-mismatch', aw: a.w, ah: a.h, bw: b.w, bh: b.h };
  const r = clampRegion(a, region);
  let changed = 0;
  let sum = 0;
  const stride = a.w * 4;
  for (let y = r.y; y < r.y + r.h; y++) {
    const row = a.data + y * stride;
    for (let x = r.x; x < r.x + r.w; x++) {
      const o = row + x * 4;
      const dr = Math.abs(a.buf[o] - b.buf[o]);
      const dg = Math.abs(a.buf[o + 1] - b.buf[o + 1]);
      const db = Math.abs(a.buf[o + 2] - b.buf[o + 2]);
      if (dr + dg + db > 24) changed++;
      sum += dr + dg + db;
    }
  }
  const total = r.w * r.h;
  return { region: r, total, changed, ratio: changed / total, meanAbs: sum / (total * 3) };
}

function main(argv) {
  const cmd = argv[0];
  const rest = argv.slice(1);
  const flags = rest.filter((v) => v.startsWith('--'));
  const pos = rest.filter((v) => !v.startsWith('--'));
  const getFlag = (name, dflt) => {
    const i = flags.indexOf(name);
    return i >= 0 && flags[i + 1] !== undefined ? flags[i + 1] : dflt;
  };
  if (cmd === 'info') {
    const img = loadRaw(pos[0]);
    console.log('RD_FRAME info w=' + img.w + ' h=' + img.h + ' fmt=' + img.fmt + ' bytes=' + img.buf.length);
    return 0;
  }
  if (cmd === 'diff') {
    const a = loadRaw(pos[0]);
    const b = loadRaw(pos[1]);
    const region = parseRegion(getFlag('--region', null) || (flags.indexOf('--region') >= 0 ? flags[flags.indexOf('--region') + 1] : null));
    const threshold = Number(getFlag('--threshold', '0.01'));
    const d = diff(a, b, region);
    if (d.error) { console.log('RD_FRAME ERROR ' + d.error); return 2; }
    const changed = d.ratio >= threshold ? 1 : 0;
    if (flags.includes('--json')) {
      console.log(JSON.stringify({ changed: !!changed, ratio: Number(d.ratio.toFixed(5)), meanAbs: Number(d.meanAbs.toFixed(3)), region: d.region, total: d.total, changedPixels: d.changed }));
    } else {
      console.log('RD_FRAME CHANGED=' + changed + ' ratio=' + d.ratio.toFixed(5) + ' meanAbs=' + d.meanAbs.toFixed(2) + ' region=' + d.region.x + ',' + d.region.y + ',' + d.region.w + ',' + d.region.h);
    }
    return changed ? 0 : 1;
  }
  console.log('usage: rd-frame.mjs info <raw> | diff <a.raw> <b.raw> [--region x,y,w,h] [--threshold n] [--json]');
  return 2;
}

process.exit(main(process.argv.slice(2)));