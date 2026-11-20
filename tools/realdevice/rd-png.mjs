#!/usr/bin/env node
// rd-png.mjs — 把 adb exec-out screencap 的原始 RGBA 帧转成 PNG（纯 node，无第三方依赖）。
// 用法: node tools/realdevice/rd-png.mjs <in.raw> [out.png]
// 原始帧布局: u32LE width, u32LE height, u32LE format(1=RGBA8888/BGRA 字节序), 之后 width*height*4 字节。
import { readFileSync, writeFileSync } from "node:fs";
import zlib from "node:zlib";

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

export function rawToPng(buf) {
  if (buf.length < 12) throw new Error("raw too short");
  const w = buf.readUInt32LE(0);
  const h = buf.readUInt32LE(4);
  const fmt = buf.readUInt32LE(8);
  const need = 12 + w * h * 4;
  if (buf.length < need) throw new Error("raw truncated: need " + need + " got " + buf.length);
  const px = buf.subarray(12, need);
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (stride + 1);
    raw[o] = 0;
    const src = y * stride;
    for (let x = 0; x < w; x++) {
      const s = src + x * 4;
      const d = o + 1 + x * 4;
      raw[d] = px[s + 2];
      raw[d + 1] = px[s + 1];
      raw[d + 2] = px[s];
      raw[d + 3] = px[s + 3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function main() {
  const inPath = process.argv[2];
  if (!inPath) {
    console.error("usage: node tools/realdevice/rd-png.mjs <in.raw> [out.png]");
    process.exit(2);
  }
  const outPath = process.argv[3] || inPath.replace(/\.raw$/, "") + ".png";
  const buf = readFileSync(inPath);
  const png = rawToPng(buf);
  writeFileSync(outPath, png);
  const w = buf.readUInt32LE(0);
  const h = buf.readUInt32LE(4);
  console.log("RD_PNG wrote " + outPath + " " + w + "x" + h + " bytes=" + png.length);
}

main();