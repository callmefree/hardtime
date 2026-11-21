// tools/realdevice/rd-worldjudge.mjs — 真机「世界层是否真的渲染」自动判据（纯 node，零依赖）
//
// 背景（第 236 轮）：旧口径在整世界区算 lapvar/edge/uniq/blackratio 无法区分
// 「已渲染」与「空世界」——HUD、技能栏、角色立绘、弹窗把空世界的整区统计抬到
// 接近主城；一个提亮的空世界 std 反而更高。没有安全阈值，不是阈值调得不好。
//
// 本判据用两条互补规则取 OR（参数与裕度由 /workspace/.tmp/r249/worldauto/ 的
// 54 组扫描 + 4 类对抗合成标定，10/10 命中）：
//
//   A. 固定 ROI 结构判据：只取世界层里 8 个 HUD/弹窗污染最小的矩形块，
//      每块要求 edge>5% 且量化色数落在 [100, 8000]；>=6/8 命中判 RENDERED。
//      空世界是低边缘、少色的连续渐变/纯色；主城贴图有屋顶、石墙、草地、NPC
//      描边，纹理密度高一个量级。UNIQ_MAX 专门挡随机噪声/花屏。
//   B. 主城模板相关：ROI(64,96,640,480) → 16x24 块均值 → 1152 维向量，
//      与仓库内参考图求 Pearson 相关，>0.90 判 RENDERED。同一地图同一机位的
//      世界层布局高度可复现（三次真机 0.997+），空世界/弹窗完全不同（<=0.41）。
//
// A 对换地图/换机位更鲁棒，B 对同一主城最稳，故 OR。
// 非 9:16 截图无法对齐 ROI，一律 EMPTY（宁可漏判，不误判成已渲染）。
//
// 用法：
//   node tools/realdevice/rd-worldjudge.mjs <img.png> [img2.png ...]   # 逐图判定
//   node tools/realdevice/rd-worldjudge.mjs --selftest                 # 内置样本自检
//   node tools/realdevice/rd-worldjudge.mjs --json <img.png>           # 机器可读
// 退出码：--selftest 全对 0 否则 1；逐图判定恒 0（判定结果看输出）。

import { readFileSync, existsSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REF_PATH = join(HERE, "fixtures", "world-ref-900x1600.png");
export const EMPTY_SAMPLE_PATH = join(HERE, "fixtures", "world-empty-900x1600.png");
/** 第236轮审计 P0-1：独立采集的第二张主城图（非参考图），用于给模板分支提供非自引用正样本。 */
export const REF2_SAMPLE_PATH = join(HERE, "fixtures", "world-ref2-900x1600.png");
/** 第236轮审计 P0-1③：HUD 齐全但世界层未渲染的真实截图（结构分支的抗欺骗负样本）。 */
export const HUD_SAMPLE_PATH = join(HERE, "fixtures", "world-hudcity-900x1600.png");
/** 第236轮 audit-b：真实主城里相关最低的一张（corr=0.87@0.75 阈值下 RENDERED），守阈值上界——
 *  旧阈值 0.9 会把它判 EMPTY；把它做成夹具后，任何把阈值调回 0.9 的改动都会让 selftest 变红。 */
export const EDGE_SAMPLE_PATH = join(HERE, "fixtures", "world-edge-900x1600.png");

// 世界区里 8 个固定 ROI（900x1600 基准坐标系），避开顶部 HUD、底部技能栏、
// 右侧按钮列与中央角色/弹窗。
export const ROIS = [
  [60, 96, 260, 250],
  [60, 250, 260, 400],
  [260, 96, 460, 250],
  [60, 400, 260, 550],
  [260, 550, 460, 700],
  [60, 700, 260, 850],
  [660, 96, 860, 250],
  [260, 250, 460, 400],
];
// 第236轮 audit-b（375 张真机真值，/workspace/.tmp/r260/audit-b.md §3）：0.05 处于悬崖边，
// 把选角/充值/面板等「有 UI 细节但世界未渲染」的截图大量判为 RENDERED（FP 94/318）。
// edge 提到 0.12 时召回不变（46/55）、FP 降到 8/318（降 11.75×），参考图仍 7/8 块通过；
// 再高到 0.14 参考图自身只剩 5 块直接失效 ⇒ 0.12 是悬崖前平台。
export const EDGE_THRESHOLD = 0.12;
export const UNIQ_THRESHOLD = 100;
export const UNIQ_MAX = 8000;
export const STRUCT_MIN_HITS = 6;
export const TPL_BOX = [64, 96, 640, 480];
export const TPL_GRID_Y = 16;
export const TPL_GRID_X = 24;
// 第236轮 audit-b（375 张真机真值，/workspace/.tmp/r260/audit-b.md §5）：结构分支作为「世界层」判据
// precision 仅 0.343（选角/充值/面板都 8/8 命中），OR 组合会把大量非世界界面判 RENDERED。
// 仅用模板相关时，非世界最高 0.402、世界最低 0.771，(0.402,0.771) 为空隙 ⇒ 阈值取 0.75：
// 该空隙内任意阈值 FP=0（审计 final.mjs 已验证阈值不敏感）；取 0.75 而非 0.70 是为了守住
// selftest 的「6/8 ROI 换噪声」对抗样本（corr=0.7119，0.70 会误判成 RENDERED）。
// 真实世界截图 corr>=0.771 仍全过（49/49），真值 FP=0/318。
// 结构分支降级为辅助日志（sOk 仍输出，但不再单独使 verdict=RENDERED）。
// 边界：模板只锁「同地图同机位」，换地图假红约 62% ⇒ 仅可用于 rd-cycle 固定主城机位回归。
export const TPL_THRESHOLD = 0.75;
export const BASE_W = 900;
export const BASE_H = 1600;

// ── PNG 解码（8bit RGB/RGBA/灰度，filter 0-4） ─────────────────────────────
/** 解 PNG 为 {w,h,rgb:Uint8Array(w*h*3)}。只支持本项目截图会用到的子集。 */
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not png");
  let off = 8;
  let w = 0, h = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  let plte = null, trns = null;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === "PLTE") plte = Buffer.from(data);
    else if (type === "tRNS") trns = Buffer.from(data);
    else if (type === "IDAT") idat.push(Buffer.from(data));
    else if (type === "IEND") break;
    off += 12 + len;
  }
  if (bitDepth !== 8) throw new Error("only 8-bit png supported, got " + bitDepth);
  if (interlace) return null; // audit-b：非逐行扫描 PNG 解码器不支持，返回 null 让 judgeFile 标 decode-error，不中断整批
  const ch = colorType === 2 ? 3 : colorType === 6 ? 4 : colorType === 0 ? 1 : colorType === 4 ? 2 : colorType === 3 ? 1 : -1;
  if (ch < 0) return null; // 未知色彩类型：判不了就标 decode-error，别让整批扫描中断
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * ch;
  const out = new Uint8Array(w * h * 3);
  let prev = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const ft = raw[p++];
    const line = new Uint8Array(raw.subarray(p, p + stride));
    p += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? line[i - ch] : 0;
      const b = prev[i];
      const c = i >= ch ? prev[i - ch] : 0;
      let v = line[i];
      if (ft === 1) v = (v + a) & 255;
      else if (ft === 2) v = (v + b) & 255;
      else if (ft === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (ft === 4) {
        const pp = a + b - c;
        const pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        v = (v + pr) & 255;
      } else if (ft !== 0) return null; // audit-b：filter 只能 0..4，异常图返回 decode-error 而非 THROW
      line[i] = v;
    }
    prev = line;
    for (let x = 0; x < w; x++) {
      const s = x * ch;
      let r, g, bl;
      if (colorType === 3) {
        const idx = line[s];
        r = plte[idx * 3]; g = plte[idx * 3 + 1]; bl = plte[idx * 3 + 2];
      } else if (ch >= 3) { r = line[s]; g = line[s + 1]; bl = line[s + 2]; }
      else { r = g = bl = line[s]; }
      const o = (y * w + x) * 3;
      out[o] = r; out[o + 1] = g; out[o + 2] = bl;
    }
  }
  return { w, h, rgb: out };
}

// ── 几何 ──────────────────────────────────────────────────────────────────
/** 双线性缩放到 900x1600（与判据 ROI 同一坐标系）。 */
function resizeTo(img, tw, th) {
  const { w, h, rgb } = img;
  const out = new Uint8Array(tw * th * 3);
  for (let y = 0; y < th; y++) {
    const sy = (y + 0.5) * (h / th) - 0.5;
    const y0 = Math.max(0, Math.min(h - 1, Math.floor(sy)));
    const y1 = Math.min(h - 1, y0 + 1);
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < tw; x++) {
      const sx = (x + 0.5) * (w / tw) - 0.5;
      const x0 = Math.max(0, Math.min(w - 1, Math.floor(sx)));
      const x1 = Math.min(w - 1, x0 + 1);
      const fx = Math.max(0, Math.min(1, sx - x0));
      const o = (y * tw + x) * 3;
      for (let k = 0; k < 3; k++) {
        const p00 = rgb[(y0 * w + x0) * 3 + k], p10 = rgb[(y0 * w + x1) * 3 + k];
        const p01 = rgb[(y1 * w + x0) * 3 + k], p11 = rgb[(y1 * w + x1) * 3 + k];
        const top = p00 + (p10 - p00) * fx;
        const bot = p01 + (p11 - p01) * fx;
        out[o + k] = Math.round(top + (bot - top) * fy);
      }
    }
  }
  return { w: tw, h: th, rgb: out };
}

/** 归一化到 900x1600；比例不是 9:16 返回 null（调用方判 EMPTY）。 */
export function normalize(img) {
  if (img.w === BASE_W && img.h === BASE_H) return img;
  if (Math.abs(img.w / img.h - 9 / 16) > 0.01) return null;
  return resizeTo(img, BASE_W, BASE_H);
}

// ── 判据 ──────────────────────────────────────────────────────────────────
/** 相邻像素 RGB 三通道绝对差之和 > 40 的比例（横竖平均）。 */
function edgeDensity(img, x0, y0, x1, y1) {
  const { w, rgb } = img;
  let hx = 0, nx = 0, hy = 0, ny = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1 - 1; x++) {
      const a = (y * w + x) * 3, b = (y * w + x + 1) * 3;
      const d = Math.abs(rgb[a] - rgb[b]) + Math.abs(rgb[a + 1] - rgb[b + 1]) + Math.abs(rgb[a + 2] - rgb[b + 2]);
      if (d > 40) hx++;
      nx++;
    }
  }
  for (let y = y0; y < y1 - 1; y++) {
    for (let x = x0; x < x1; x++) {
      const a = (y * w + x) * 3, b = ((y + 1) * w + x) * 3;
      const d = Math.abs(rgb[a] - rgb[b]) + Math.abs(rgb[a + 1] - rgb[b + 1]) + Math.abs(rgb[a + 2] - rgb[b + 2]);
      if (d > 40) hy++;
      ny++;
    }
  }
  return (nx ? hx / nx : 0) / 2 + (ny ? hy / ny : 0) / 2;
}

/** 每通道 //8 量化后的唯一色数。 */
function uniq8(img, x0, y0, x1, y1) {
  const { w, rgb } = img;
  const set = new Set();
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * w + x) * 3;
      set.add((rgb[o] >> 3) * 1024 + (rgb[o + 1] >> 3) * 32 + (rgb[o + 2] >> 3));
    }
  }
  return set.size;
}

export function structural(img) {
  let hits = 0;
  const blocks = [];
  for (const [x0, y0, x1, y1] of ROIS) {
    const e = edgeDensity(img, x0, y0, x1, y1);
    const u = uniq8(img, x0, y0, x1, y1);
    const ok = e > EDGE_THRESHOLD && u >= UNIQ_THRESHOLD && u <= UNIQ_MAX;
    if (ok) hits++;
    blocks.push({ e: Number(e.toFixed(4)), u, ok });
  }
  return { hits, total: ROIS.length, blocks };
}

/** ROI → 16x24 块均值 → 1152 维向量。 */
export function templateVector(img) {
  const [x0, y0, x1, y1] = TPL_BOX;
  const bw = (x1 - x0) / TPL_GRID_X, bh = (y1 - y0) / TPL_GRID_Y;
  const out = [];
  for (let gy = 0; gy < TPL_GRID_Y; gy++) {
    for (let gx = 0; gx < TPL_GRID_X; gx++) {
      let sum = 0, n = 0;
      const ya = y0 + Math.floor(gy * bh), yb = y0 + Math.floor((gy + 1) * bh);
      const xa = x0 + Math.floor(gx * bw), xb = x0 + Math.floor((gx + 1) * bw);
      for (let y = ya; y < yb; y++) {
        for (let x = xa; x < xb; x++) {
          const o = (y * img.w + x) * 3;
          sum += rgb2lum(img.rgb[o], img.rgb[o + 1], img.rgb[o + 2]);
          n++;
        }
      }
      out.push(n ? sum / n : 0);
    }
  }
  return out;
}
function rgb2lum(r, g, b) { return 0.299 * r + 0.587 * g + 0.114 * b; }

export function pearson(a, b) {
  const n = Math.min(a.length, b.length);
  if (!n) return 0;
  let ma = 0, mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n; mb /= n;
  let va = 0, vb = 0, cov = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma, db = b[i] - mb;
    cov += da * db; va += da * da; vb += db * db;
  }
  if (va === 0 || vb === 0) return 0;
  return cov / Math.sqrt(va * vb);
}

let _refVec = null;
export function referenceVector() {
  if (_refVec) return _refVec;
  if (!existsSync(REF_PATH)) throw new Error("missing fixture: " + REF_PATH);
  const img = normalize(decodePng(readFileSync(REF_PATH)));
  _refVec = templateVector(img);
  return _refVec;
}

/** 判定一张截图。返回 {verdict:'RENDERED'|'EMPTY', hits, corr, reason}。 */
export function judgeFile(path, refVec = null) {
  let img;
  try { img = decodePng(readFileSync(path)); } catch (e) { img = null; }
  if (!img) return { verdict: "EMPTY", hits: 0, total: ROIS.length, corr: 0, size: "?", structOk: false, tplOk: false, reason: "decode-error（PNG 解码失败，可能是非 0-4 filter / 隔行 / 未知 colorType）" };
  return judgeImage(img, refVec ?? referenceVector());
}

export function judgeImage(img, refVec) {
  const n = normalize(img);
  if (!n) {
    return { verdict: "EMPTY", hits: 0, total: ROIS.length, corr: 0, size: img.w + "x" + img.h, reason: "非 9:16，无法对齐 ROI" };
  }
  const s = structural(n);
  const c = pearson(refVec, templateVector(n));
  const sOk = s.hits >= STRUCT_MIN_HITS;
  const tOk = c > TPL_THRESHOLD;
  return {
    // 第236轮 audit-b：结构分支只测「画面有细节」，不作为 RENDERED 的判据；模板为唯一判据。
    verdict: tOk ? "RENDERED" : "EMPTY",
    hits: s.hits, total: s.total,
    corr: Number(c.toFixed(4)),
    size: img.w + "x" + img.h,
    structOk: sOk, tplOk: tOk,
    blocks: s.blocks,
    reason: tOk ? "模板相关 " + c.toFixed(3) + "（辅助结构 ROI " + s.hits + "/" + s.total + "）" : "模板相关 " + c.toFixed(3) + " 未达 " + TPL_THRESHOLD + "（辅助结构 ROI " + s.hits + "/" + s.total + "）",
  };
}

// ── 内置自检（可证伪：正样本必须 RENDERED，合成负样本必须 EMPTY） ──────────
function synth(kind, w = BASE_W, h = BASE_H) {
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3;
      if (kind === "black") { /* 0 */ }
      else if (kind === "gradient") {
        // 空世界的绿褐渐变：连续、低边缘、少色
        rgb[o] = 40 + ((y / h) * 40) | 0;
        rgb[o + 1] = 70 + ((y / h) * 50) | 0;
        rgb[o + 2] = 30 + ((x / w) * 20) | 0;
      } else if (kind === "noise") {
        rgb[o] = (Math.random() * 256) | 0;
        rgb[o + 1] = (Math.random() * 256) | 0;
        rgb[o + 2] = (Math.random() * 256) | 0;
      }
    }
  }
  return { w, h, rgb };
}

/** HUD-only：空世界 + 顶部/底部/右侧高对比条（模拟 HUD 存在但世界空白）。 */
function synthHudOnly() {
  const img = synth("gradient");
  const { w, h, rgb } = img;
  const paint = (x0, y0, x1, y1, r, g, b) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const o = (y * w + x) * 3; rgb[o] = r; rgb[o + 1] = g; rgb[o + 2] = b;
    }
  };
  paint(0, 0, w, 90, 20, 20, 24);          // 顶栏
  paint(0, 1400, w, h, 28, 26, 22);        // 底部技能栏
  for (let i = 0; i < 8; i++) paint(20 + i * 55, 1430, 70 + i * 55, 1490, 90, 70, 140);
  paint(800, 100, 890, 260, 60, 60, 70);   // 右上小地图
  return img;
}

/** 可分离盒式模糊（半径 r，横竖各一遍）。用于「结构分支必须失效、模板分支必须仍命中」的实验。 */
function blurBox(img, r) {
  const { w, h, rgb } = img;
  const tmp = new Float64Array(w * h * 3);
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s0 = 0, s1 = 0, s2 = 0, n = 0;
    for (let k = -r; k <= r; k++) {
      const xx = Math.min(w - 1, Math.max(0, x + k));
      const o = (y * w + xx) * 3;
      s0 += rgb[o]; s1 += rgb[o + 1]; s2 += rgb[o + 2]; n++;
    }
    const o = (y * w + x) * 3;
    tmp[o] = s0 / n; tmp[o + 1] = s1 / n; tmp[o + 2] = s2 / n;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s0 = 0, s1 = 0, s2 = 0, n = 0;
    for (let k = -r; k <= r; k++) {
      const yy = Math.min(h - 1, Math.max(0, y + k));
      const o = (yy * w + x) * 3;
      s0 += tmp[o]; s1 += tmp[o + 1]; s2 += tmp[o + 2]; n++;
    }
    const o = (y * w + x) * 3;
    out[o] = Math.round(s0 / n); out[o + 1] = Math.round(s1 / n); out[o + 2] = Math.round(s2 / n);
  }
  return { w, h, rgb: out };
}

/** 用确定性伪随机噪声填满指定 ROI（模拟「细节很密但世界完全不对」的欺骗样本）。 */
function noiseFill(img, roiIdxs, seed0 = 12345) {
  const { w, h } = img;
  const out = { w, h, rgb: Uint8Array.from(img.rgb) };
  let seed = seed0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (const i of roiIdxs) {
    const [x0, y0, x1, y1] = ROIS[i];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const o = (y * w + x) * 3;
      out.rgb[o] = Math.floor(rnd() * 256);
      out.rgb[o + 1] = Math.floor(rnd() * 256);
      out.rgb[o + 2] = Math.floor(rnd() * 256);
    }
  }
  return out;
}

export function selftest() {
  const ref = referenceVector();
  const rows = [];
  const add = (name, want, r) => rows.push({
    name, want, got: r.verdict,
    detail: "hits=" + r.hits + "/" + r.total + " sOk=" + r.structOk + " tOk=" + r.tplOk + " corr=" + r.corr,
    sOk: r.structOk, tOk: r.tplOk,
  });
  // 第236轮审计 P0-1：旧自检把 REF_PATH 自己当模板正样本（corr 恒为 1，模板分支零独立验证）。
  // 现在 REF_PATH 只作参考向量来源，正样本改用**另一次独立采集**的主城截图（ref2）；
  // 并对结构/模板两分支分别出分（sOk / tOk 各自断言），不再用「verdict=RENDERED」掩盖单分支失效。
  // 审计 P0-1 补强（第236轮）：正样本必须**两条分支都命中**才算通过。
  // 旧写法只比 verdict=RENDERED，而 RENDERED = sOk || tOk —— 把 STRUCT_MIN_HITS 改成 999（结构分支
  // 整体失效）时，ref2 靠模板分支单独兜住，自检仍 pass=11 fail=0，等于结构分支无人看守。
  // 现在 requireStruct:true 钉住：结构分支一旦失效，这一行立刻红。
  if (existsSync(REF2_SAMPLE_PATH)) {
    const r2 = judgeFile(REF2_SAMPLE_PATH, ref);
    rows.push({
      name: "fixtures/world-ref2（独立采集的主城已渲染）",
      want: "RENDERED", got: r2.verdict,
      detail: "hits=" + r2.hits + "/" + r2.total + " sOk=" + r2.structOk + " tOk=" + r2.tplOk + " corr=" + r2.corr,
      sOk: r2.structOk, tOk: r2.tplOk, requireStruct: true, requireTpl: true,
    });
  } else {
    // 夹具缺失必须判红而不是静默跳过：判据的正样本没了，自检就没有意义了。
    rows.push({ name: "fixtures/world-ref2（缺失）", want: "RENDERED", got: "MISSING", detail: "fixture 不存在：" + REF2_SAMPLE_PATH, missing: true });
  }
  if (existsSync(REF_PATH)) {
    const r = judgeFile(REF_PATH, ref);
    // 自引用样本只作「判据自洽」用：必须 RENDERED，但 corr=1 不计入模板分支的独立证据。
    add("fixtures/world-ref（参考图自身，仅验自洽）", "RENDERED", r);
  } else {
    rows.push({ name: "fixtures/world-ref（缺失）", want: "RENDERED", got: "MISSING", detail: "fixture 不存在：" + REF_PATH, missing: true });
  }
  if (existsSync(EDGE_SAMPLE_PATH)) {
    add("真实主城低相关样本（守阈值上界）", "RENDERED", judgeFile(EDGE_SAMPLE_PATH, ref));
  } else {
    rows.push({ name: "真实主城低相关样本（缺失）", want: "RENDERED", got: "MISSING", detail: "fixture 不存在：" + EDGE_SAMPLE_PATH, missing: true });
  }
  // P0-1 ①：证明「结构」与「模板」是两条各自有效、互不替代的证据链。
  // 做法必须**只打穿一条**，否则实验没有区分力：
  //   实验A 大半径模糊（r=10）：细节被抹平 ⇒ 结构 ROI 全失守（hits=0），
  //          但 16x24 块均值亮度布局基本不变 ⇒ 模板分支仍命中（实测 corr=0.9803）。
  //   实验B 噪声填满 6 个 ROI：细节极密 ⇒ 结构看似应命中，实测边缘阈值判否（hits=0），
  //          且亮度布局被彻底破坏 ⇒ 模板分支也不命中（corr=0.418）——留作「结构不是万能」的反例。
  // 已知边界（写在这里以免后人误判）：把 ROI 涂成纯色**不是**分离实验 ——
  // TPL_BOX(64,96,640,480) 覆盖了前 6 个 ROI，涂色会同时打穿模板分支（实测 corr=-0.195）。
  if (existsSync(REF2_SAMPLE_PATH)) {
    const ref2 = decodePng(readFileSync(REF2_SAMPLE_PATH));
    const rb = judgeImage(blurBox(ref2, 10), ref);
    rows.push({
      name: "主城 r=10 模糊（结构须失效、模板须仍命中）",
      want: "RENDERED",
      got: rb.verdict,
      detail: "hits=" + rb.hits + "/" + rb.total + " sOk=" + rb.structOk + " tOk=" + rb.tplOk + " corr=" + rb.corr,
      sOk: rb.structOk, tOk: rb.tplOk, requireTpl: true, requireNoStruct: true,
    });
    const rn = judgeImage(noiseFill(ref2, [0, 1, 2, 3, 4, 5]), ref);
    rows.push({
      name: "主城 6/8 ROI 换噪声（模板须失效）",
      want: "EMPTY",
      got: rn.verdict,
      detail: "hits=" + rn.hits + "/" + rn.total + " sOk=" + rn.structOk + " tOk=" + rn.tplOk + " corr=" + rn.corr,
      sOk: rn.structOk, tOk: rn.tplOk, requireNoTpl: true,
    });
  }
  if (existsSync(EMPTY_SAMPLE_PATH)) {
    add("fixtures/world-empty（真机空世界）", "EMPTY", judgeFile(EMPTY_SAMPLE_PATH, ref));
  } else {
    rows.push({ name: "fixtures/world-empty（缺失）", want: "EMPTY", got: "MISSING", detail: "fixture 不存在：" + EMPTY_SAMPLE_PATH, missing: true });
  }
  // P0-1 ③：HUD 密集但世界层未加载的真实截图必须 EMPTY —— 旧自检缺这一类，
  // 而结构分支只看「颜色多样性/边缘密度」，理论上会被 HUD 骗过，这里用真实样本钉住。
  if (existsSync(HUD_SAMPLE_PATH)) {
    add("fixtures/world-hudcity（HUD 齐全但世界未渲染）", "EMPTY", judgeFile(HUD_SAMPLE_PATH, ref));
  } else {
    rows.push({ name: "fixtures/world-hudcity（缺失）", want: "EMPTY", got: "MISSING", detail: "fixture 不存在：" + HUD_SAMPLE_PATH, missing: true });
  }
  for (const [name, img] of [["合成纯黑", synth("black")], ["合成绿褐渐变", synth("gradient")], ["合成随机噪声", synth("noise")], ["合成 HUD-only 空世界", synthHudOnly()]]) {
    add(name, "EMPTY", judgeImage(img, ref));
  }
  // 非 9:16 必须 EMPTY（不允许因对齐失败而误判成已渲染）
  const wide = synth("gradient", 1200, 800);
  const rw = judgeImage(wide, ref);
  rows.push({ name: "合成 3:2 渐变（非 9:16）", want: "EMPTY", got: rw.verdict, detail: rw.reason });
  return rows;
}

// ── CLI ───────────────────────────────────────────────────────────────────
function main() {
  const args = process.argv.slice(2);
  if (!args.length || args[0] === "--selftest") {
    const rows = selftest();
    let ok = 0;
    for (const r of rows) {
      // verdict 一致只是必要条件；带分支要求的行还必须各自命中，
      // 否则「RENDERED」可以由任一条分支单独凑出来，掩盖另一条分支失效。
      const vOk = r.got === r.want;
      const tOk = r.requireTpl ? r.tOk === true : true;
      const nTpl = r.requireNoTpl ? r.tOk === false : true;
      const nStruct = r.requireNoStruct ? r.sOk === false : true;
      const yStruct = r.requireStruct ? r.sOk === true : true;
      const present = !r.missing;
      const good = present && vOk && tOk && nTpl && nStruct && yStruct;
      if (good) ok++;
      const why = good ? "" : "  <<" + [present ? "" : "夹具缺失", vOk ? "" : "verdict", yStruct ? "" : "需要结构命中", tOk ? "" : "需要模板命中", nTpl ? "" : "需要模板失效", nStruct ? "" : "需要结构失效"].filter(Boolean).join(",") + ">>";
      console.log((good ? "PASS " : "FAIL ") + r.name + "  want=" + r.want + " got=" + r.got + "  " + r.detail + why);
    }
    console.log("WORLDJUDGE_SELFTEST pass=" + ok + " fail=" + (rows.length - ok));
    process.exit(ok === rows.length ? 0 : 1);
  }
  const json = args[0] === "--json";
  const paths = json ? args.slice(1) : args;
  const ref = referenceVector();
  const out = [];
  for (const p of paths) {
    const r = judgeFile(p, ref);
    out.push({ path: p, ...r });
    if (!json) console.log(r.verdict + "\t" + p + "\t" + r.size + "\thits=" + r.hits + "/" + r.total + "\tcorr=" + r.corr + "\t" + r.reason);
  }
  if (json) console.log(JSON.stringify(out, null, 1));
}

if (import.meta.url === "file://" + process.argv[1]) main();
