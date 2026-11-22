#!/usr/bin/env python3
"""真机动态验货：连拍 N 张 + 局部放大拼成连环画（带时间戳与帧间差异）。

为什么需要它：单张静态截图看不出"人物/怪物是不是真的在动"，也看不出攻击动作有没有播。
本工具同时给出两个客观量：帧间差异百分比（画面有没有变化）与"角色区域"差异
（只看人物+目标怪所在的局部窗口，排除飘字/背景干扰）。

用法：
  python3 tools/realdevice/rd-frames.py                        # 默认 8 帧 / 0.35s / 屏幕中上部局部窗口
  python3 tools/realdevice/rd-frames.py --frames 10 --interval 0.3
  RD_DEV=192.168.1.221:5555 RD_ADB=/path/adb python3 tools/realdevice/rd-frames.py
  python3 tools/realdevice/rd-frames.py --crop 240,440,420,420 --out /workspace/.tmp/play/strip.png

环境变量：RD_ADB（默认 adb）、RD_DEV（默认 192.168.1.221:5555）、RD_OUT（默认 /workspace/.tmp/play）
"""
import argparse
import os
import subprocess
import sys
import time

from PIL import Image, ImageDraw, ImageFont

ADB = os.environ.get("RD_ADB", "adb")
DEV = os.environ.get("RD_DEV", "192.168.1.221:5555")
OUTDIR = os.environ.get("RD_OUT", "/workspace/.tmp/play")


def adb(*args, **kw):
    cmd = [ADB]
    if DEV:
        cmd += ["-s", DEV]
    cmd += list(args)
    return subprocess.run(cmd, check=True, capture_output=True, **kw)


def shot(path):
    with open(path, "wb") as fh:
        p = subprocess.run([ADB] + (["-s", DEV] if DEV else []) + ["exec-out", "screencap", "-p"],
                           stdout=fh, stderr=subprocess.PIPE)
    if p.returncode != 0 or os.path.getsize(path) < 1024:
        raise SystemExit("screencap failed: " + p.stderr.decode("utf-8", "replace")[:400])


def diff_rate(a, b, box=None):
    """两个同尺寸图的差异百分比（同一像素通道差 >12 记为变化）。"""
    pa, pb = a.load(), b.load()
    w, h = a.size
    x0, y0, x1, y1 = box or (0, 0, w, h)
    changed = 0
    total = 0
    for y in range(y0, y1, 2):
        for x in range(x0, x1, 2):
            ca, cb = pa[x, y], pb[x, y]
            total += 1
            if abs(ca[0] - cb[0]) > 12 or abs(ca[1] - cb[1]) > 12 or abs(ca[2] - cb[2]) > 12:
                changed += 1
    return 100.0 * changed / max(1, total)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--frames", type=int, default=8)
    ap.add_argument("--interval", type=float, default=0.35, help="两帧之间的等待秒数（含截图耗时）")
    ap.add_argument("--crop", default="", help="x,y,w,h 局部窗口；默认取屏幕中上部人物附近")
    ap.add_argument("--scale", type=float, default=0.0, help="放大倍数；默认自动算到每格 ~640px")
    ap.add_argument("--cols", type=int, default=4)
    ap.add_argument("--out", default="")
    ap.add_argument("--keep", action="store_true", help="保留原始截图")
    args = ap.parse_args()

    os.makedirs(OUTDIR, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    raw_dir = os.path.join(OUTDIR, "raw-" + stamp)
    os.makedirs(raw_dir, exist_ok=True)

    metas = []
    t_start = time.time()
    for i in range(args.frames):
        t_shot = time.time() - t_start
        path = os.path.join(raw_dir, "f%02d.png" % i)
        t0 = time.time()
        shot(path)
        metas.append({"i": i, "path": path, "t": t_shot, "shot_ms": int((time.time() - t0) * 1000)})
        if i != args.frames - 1:
            time.sleep(max(0.0, args.interval - (time.time() - t0)))

    imgs = [Image.open(m["path"]).convert("RGB") for m in metas]
    W, H = imgs[0].size
    if args.crop:
        cx, cy, cw, ch = [int(v) for v in args.crop.split(",")]
    else:
        cw = ch = int(min(W, H) * 0.52)
        cx = max(0, W // 2 - cw // 2)
        cy = max(0, int(H * 0.30))
    cx = max(0, min(cx, W - 8)); cy = max(0, min(cy, H - 8))
    cw = min(cw, W - cx); ch = min(ch, H - cy)
    box = (cx, cy, cx + cw, cy + ch)

    full_diffs, crop_diffs = [], []
    for i in range(len(imgs)):
        if i == 0:
            full_diffs.append(0.0); crop_diffs.append(0.0)
        else:
            full_diffs.append(diff_rate(imgs[i - 1], imgs[i]))
            crop_diffs.append(diff_rate(imgs[i - 1], imgs[i], box))

    cols = args.cols
    rows = (len(imgs) + cols - 1) // cols
    cell = 640
    scale = args.scale or (cell / cw)
    cw2, ch2 = int(cw * scale), int(ch * scale)
    cell_w, cell_h = cw2, ch2
    pad, head, footer = 8, 34, 96
    canvas = Image.new("RGB", (cols * (cell_w + pad) + pad, rows * (cell_h + head + pad) + pad + footer), (18, 18, 20))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
        font_s = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 19)
    except Exception:
        font = ImageFont.load_default(); font_s = font

    for k, m in enumerate(metas):
        r, c = divmod(k, cols)
        x = pad + c * (cell_w + pad)
        y = pad + r * (cell_h + head + pad)
        crop = imgs[k].crop(box).resize((cw2, ch2), Image.LANCZOS)
        canvas.paste(crop, (x, y + head))
        draw.rectangle([x, y, x + cell_w, y + head], fill=(40, 40, 46))
        label = "#%d  t=%.2fs  d=%.1f%%  z=%.1f%%" % (m["i"], m["t"], full_diffs[k], crop_diffs[k])
        draw.text((x + 8, y + 6), label, fill=(255, 235, 120), font=font_s)
        draw.rectangle([x, y + head, x + cell_w, y + head + cell_h], outline=(90, 90, 96))

    out = args.out or os.path.join(OUTDIR, "strip-combat-%s.png" % stamp)
    footer_txt = ("crop=%d,%d,%d,%d scale=%.2f frames=%d interval=%.2fs  |  full-diff avg=%.1f%%  "
                  "crop-diff avg=%.1f%%  max=%.1f%%") % (
        cx, cy, cw, ch, scale, len(metas), args.interval,
        sum(full_diffs[1:]) / max(1, len(full_diffs) - 1),
        sum(crop_diffs[1:]) / max(1, len(crop_diffs) - 1),
        max(crop_diffs[1:] or [0.0]))
    draw.text((pad, canvas.size[1] - footer - 70), footer_txt, fill=(200, 220, 255), font=font_s)
    verdict = "MOVING" if (max(crop_diffs[1:] or [0.0]) >= 1.0) else "STATIC"
    draw.text((pad, canvas.size[1] - footer - 34), "VERDICT=%s  (人物/怪物局部窗口帧间差异 ≥1%% 判为有动作)" % verdict,
              fill=(140, 255, 160) if verdict == "MOVING" else (255, 120, 120), font=font)
    canvas.save(out)
    if not args.keep:
        for m in metas:
            try:
                os.remove(m["path"])
            except OSError:
                pass
        try:
            os.rmdir(raw_dir)
        except OSError:
            pass
    print("STRIP " + out)
    print("VERDICT " + ("MOVING" if verdict == "MOVING" else "STATIC"))
    for k, m in enumerate(metas):
        print("frame %d t=%.2fs shot=%dms full-diff=%.2f%% crop-diff=%.2f%%" % (
            k, m["t"], m["shot_ms"], full_diffs[k], crop_diffs[k]))


if __name__ == "__main__":
    main()
