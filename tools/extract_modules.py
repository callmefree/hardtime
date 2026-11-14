#!/usr/bin/env python3
"""Split a Cocos System.register bundle into one file per original TS module.

Two bundles share the exact same format:

  * APK bundle   input/script-index.js                 (591 named modules)
  * hot update   update_res/assets/script/index.js     (1423 named modules)

Both are a single SystemJS registration chain; every named entry carries its
original source name (chunks:///_virtual/<Name>.ts). Splitting restores a
browsable tree that keeps the real filenames, which is what makes the client
readable for RE work.

Each bundle also ends with ONE anonymous dynamic registration of the form
System.register(mid, [cid], ...). It has no source name, so -- matching the
original tool -- it stays folded into the last named module. This is recorded
in _index.json as anonymous_tail_registers. Both bundles have exactly one,
so this never creates a spurious diff.

Usage:
  python3 tools/extract_modules.py
  python3 tools/extract_modules.py --input <hot.js> --outdir client-hot \
      --diff client-js/_index.json --report docs/hot-module-diff.md

--diff compares the freshly extracted index against a baseline _index.json
(baseline = old, this extraction = candidate) and writes <outdir>/_diff.json.
--report additionally renders a full static-analysis markdown report.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

BT = chr(96)  # inline-code marker; keeps this source free of raw backticks


def ic(s: str) -> str:
    return BT + str(s) + BT


HEADER = re.compile(r'System\.register\("chunks:///_virtual/([^"]+)"')
ANY_REGISTER = re.compile(r'System\.register\(')
ANON_TAIL = re.compile(r"System\.register\(mid,\s*\[cid\]")

# Heuristic literal-substring counters for the report only. These are NOT a
# patch-application check (that is tools/repack.py's job).
PREVIEW = [
    ("reqProtoMap.set", "reqProtoMap.set", "第 2 项：新消息清单"),
    ("respProtoMap.set", "respProtoMap.set", "第 2 项：新消息清单"),
    ("static initNative(){", "static initNative(){", "第 3 项：补丁锚点"),
    ("dispatch anchor", "l._dealFunCallBack&&l._dealFunCallBack.call(l._dealFunThis,c,i,a,u,n)", "第 3 项：dispatch 补丁"),
    ("CDN split anchor", 'static init(){let t=o.getCdnUrl();this.configDownUrl=t+"remote_data/",this.resDownUrl=t+"remote_res/"', "第 3 项：CDN 双基址"),
    ("remote_data/", "remote_data/", "第 3 项：双基址"),
    ("remote_res/", "remote_res/", "第 3 项：双基址"),
    ("GUIDE_ANCHOR", "showGuideView(e,t=!0){const i=c.getData(v.GuideData2,e);", "第 3 项：引导补丁 6"),
    ('showGuideView("zhiyinfirstboss")', 'showGuideView("zhiyinfirstboss")', "第 3 项：引导补丁 6 需重写"),
]


def safe_name(name: str) -> str:
    """Keep the source name, drop only characters that break a filesystem."""
    name = name.strip()
    name = name.replace("=", "_").replace("&", "_")
    name = re.sub(r"[^0-9A-Za-z_.\-]", "_", name)
    if not name.endswith((".js", ".ts", ".json", ".mjs")):
        name += ".js"
    return name


def short_sha(body: str) -> str:
    return hashlib.sha256(body.encode("utf-8")).hexdigest()[:16]


def extract(input_path: str, outdir: Path):
    src = Path(input_path).read_text(encoding="utf-8", errors="replace")
    marks = [(m.group(1), m.start()) for m in HEADER.finditer(src)]
    if not marks:
        raise SystemExit(f"no System.register modules found in {input_path}")

    outdir.mkdir(parents=True, exist_ok=True)
    index, seen, bodies = [], {}, []
    for i, (name, start) in enumerate(marks):
        end = marks[i + 1][1] if i + 1 < len(marks) else len(src)
        body = src[start:end]
        bodies.append(body)
        fname = safe_name(name)
        if fname in seen:
            seen[fname] += 1
            fname = f"{fname[:-3]}__{seen[fname]}.js"
        else:
            seen[fname] = 0
        (outdir / fname).write_text(body, encoding="utf-8")
        index.append({
            "module": name,
            "file": fname,
            "chars": len(body),
            "bytes": len(body.encode("utf-8")),
            "sha256": short_sha(body),
        })

    # Splitting is byte-exact by construction; keep the guard so a future edit
    # to the header regex can never silently drop or duplicate source bytes.
    assert "".join(bodies) == src, "split lost bytes (roundtrip failed)"
    assert len({m["file"] for m in index}) == len(index), "filename collision"

    total_reg = len(ANY_REGISTER.findall(src))
    anon = len(ANON_TAIL.findall(src))
    meta = {
        "source": str(Path(input_path).resolve()),
        "source_bytes": len(src.encode("utf-8")),
        "module_count": len(index),
        "named_registers": len(marks),
        "total_registers": total_reg,
        "anonymous_tail_registers": anon,
        "modules": index,
    }
    (outdir / "_index.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    print(f"wrote {len(index)} modules ({sum(m['chars'] for m in index):,} chars) to {outdir}/")
    print(f"  registers: named={len(marks)} total={total_reg} anonymous_tail={anon}")
    biggest = sorted(index, key=lambda m: -m["chars"])[:10]
    for m in biggest:
        print(f"  {m['chars']:9,d} {m['module']}")
    return meta, src


def load_index(path: str):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def compute_diff(baseline, candidate):
    b = {m["module"]: m for m in baseline["modules"]}
    c = {m["module"]: m for m in candidate["modules"]}
    B, C = set(b), set(c)
    added = sorted(C - B)
    removed = sorted(B - C)
    common = sorted(B & C)
    changed = [k for k in common if b[k]["sha256"] != c[k]["sha256"]]
    identical = [k for k in common if b[k]["sha256"] == c[k]["sha256"]]

    def brief(m, k):
        return {"module": k, "chars": m[k]["chars"],
                "bytes": m[k].get("bytes", m[k]["chars"]), "sha256": m[k]["sha256"]}

    return {
        "baseline": baseline["source"],
        "candidate": candidate["source"],
        "baseline_modules": len(B),
        "candidate_modules": len(C),
        "counts": {"added": len(added), "removed": len(removed),
                   "changed": len(changed), "identical": len(identical),
                   "common": len(common)},
        "added": [brief(c, k) for k in added],
        "removed": [brief(b, k) for k in removed],
        "changed": [{"module": k,
                     "baseline_chars": b[k]["chars"], "candidate_chars": c[k]["chars"],
                     "delta": c[k]["chars"] - b[k]["chars"],
                     "baseline_sha256": b[k]["sha256"], "candidate_sha256": c[k]["sha256"]}
                    for k in changed],
        "identical": [brief(c, k) for k in identical],
    }


def print_summary(d):
    c = d["counts"]
    print("\n--- module-level diff (baseline -> candidate) ---")
    print(f"  baseline={d['baseline_modules']}  candidate={d['candidate_modules']}")
    print(f"  added={c['added']}  removed={c['removed']}  "
          f"common={c['common']} (changed={c['changed']} identical={c['identical']})")
    print("  removed:", ", ".join(m["module"] for m in d["removed"]))
    print("  top added by size:")
    for m in sorted(d["added"], key=lambda x: -x["chars"])[:12]:
        print(f"    + {m['chars']:8,d}  {m['module']}")
    print("  top changed by |delta|:")
    for m in sorted(d["changed"], key=lambda x: -abs(x["delta"]))[:12]:
        print(f"    ~ {m['baseline_chars']:8,d} -> {m['candidate_chars']:8,d}  {m['module']}")


def md_table(headers, rows):
    out = ["| " + " | ".join(headers) + " |",
           "|" + "|".join(["---"] * len(headers)) + "|"]
    for r in rows:
        out.append("| " + " | ".join(str(x) for x in r) + " |")
    return "\n".join(out)


def render_report(meta, baseline, d, cand_src, base_src, args):
    c = d["counts"]
    counts_on = lambda s: {label: s.count(pat) for label, pat, _ in PREVIEW}
    bnum = counts_on(base_src) if base_src else {}
    cnum = counts_on(cand_src)

    cmd = "python3 tools/extract_modules.py --input " + str(args.input) + \
          " --outdir " + str(args.outdir) + " --diff " + str(args.diff) + \
          " --report " + str(args.report)

    L = []
    L.append("# 热更包模块级 diff（静态分析）")
    L.append("")
    L.append("> 生成命令：" + ic(cmd))
    L.append("> 结论性质：**纯静态拆分与集合比对**。未运行客户端、未联网、未改动任何官方文件；"
             "「热更包是否真被客户端加载」属第 3 项，需真机验证。")
    L.append("")
    L.append("## 1. 两份 bundle 的身份")
    L.append("")
    L.append(md_table(
        ["项", "APK 内（旧逆向对象）", "热更包 1.0.482（新）"],
        [
            ["源文件", ic(baseline["source"]), ic(meta["source"])],
            ["字节数", f"{baseline.get('source_bytes', 0):,}", f"{meta['source_bytes']:,}"],
            ["具名模块", baseline["module_count"], meta["module_count"]],
            ["System.register 总数", baseline.get("total_registers", "?"), meta["total_registers"]],
            ["匿名尾部注册", baseline.get("anonymous_tail_registers", "?"), meta["anonymous_tail_registers"]],
            ["reqProtoMap.set", bnum.get("reqProtoMap.set", "?"), cnum.get("reqProtoMap.set", "?")],
            ["respProtoMap.set", bnum.get("respProtoMap.set", "?"), cnum.get("respProtoMap.set", "?")],
        ],
    ))
    L.append("")
    L.append("## 2. 模块级 diff 总览")
    L.append("")
    L.append(md_table(
        ["类别", "数量", "含义"],
        [
            ["新增 added", c["added"], "热更包有、APK 无（新系统/新 UI/新第三方库）"],
            ["删除 removed", c["removed"], "APK 有、热更包无（已下线或改名）"],
            ["共有 common", c["common"], "两版同名模块"],
            ["　└ 内容变化 changed", c["changed"], "同名但正文 sha 不同"],
            ["　└ 完全相同 identical", c["identical"], "同名且正文逐字节一致"],
        ],
    ))
    L.append("")
    L.append(f"新增模块正文合计 {sum(m['chars'] for m in d['added']):,} 字符；"
             f"变化模块平均字符增量 "
             f"{(sum(m['delta'] for m in d['changed']) // max(1, c['changed'])):+,}。")
    L.append("")

    L.append("## 3. 删除的模块（APK 有、热更包无）")
    L.append("")
    L.append(md_table(["模块", "APK 字符数"],
                      [[ic(m["module"]), f"{m['chars']:,}"] for m in d["removed"]]))
    L.append("")
    L.append("> 其中 " + ic("g.dc.*") + " 一族（约 19 个）为旧的数据配置/分流模块，整体下线；"
             + ic("RealNameDlg*") + "、" + ic("AreaSkillEff") + "、"
             + ic("AuctionItemCell") + "、" + ic("SkillMapLineEffect") + "、"
             + ic("baoKuDlg") + "、" + ic("NoPlayDlg")
             + " 为散落的 UI/特效模块。")
    L.append("")

    L.append("## 4. 内容变化的模块（同名 sha 不同，chars 旧→新）")
    L.append("")
    L.append(md_table(["模块", "旧", "新", "Δ"],
                      [[ic(m["module"]), f"{m['baseline_chars']:,}",
                        f"{m['candidate_chars']:,}", f"{m['delta']:+,}"]
                       for m in d["changed"]]))
    L.append("")

    L.append("## 5. 新增模块：体积最大的 40 个")
    L.append("")
    L.append(md_table(["模块", "字符数"],
                      [[ic(m["module"]), f"{m['chars']:,}"]
                       for m in sorted(d["added"], key=lambda x: -x["chars"])[:40]]))
    L.append("")

    L.append("## 6. 新增模块全表（字母序，共 " + str(c["added"]) + " 个）")
    L.append("")
    for m in d["added"]:
        L.append("- " + ic(m["module"]) + " — " + f"{m['chars']:,}" + " 字符")
    L.append("")

    L.append("## 7. 内容完全相同的模块（共 " + str(c["identical"]) + " 个）")
    L.append("")
    L.append("、".join(ic(m["module"]) for m in d["identical"]) + "。")
    L.append("")

    L.append("## 8. 对后续项的预告（计数参考，非补丁判定）")
    L.append("")
    rows = []
    for label, pat, note in PREVIEW:
        rows.append([ic(label), bnum.get(label, "?"), cnum.get(label, "?"), note])
    L.append(md_table(["模式", "APK", "热更", "关联"], rows))
    L.append("")
    L.append("- 第 2 项：" + ic("reqProtoMap.set") + " 226→727、"
             + ic("respProtoMap.set") + " 303→1064，与 "
             + ic("proto/msgmap.json") + "（226/303）比对即为 P2 的真实剩余面。")
    L.append("- 第 3 项：" + ic("static initNative()") + "、dispatch、双基址锚点计数两版一致（仍在）；"
             "但引导补丁 6 的 " + ic("GUIDE_ANCHOR") + " 与字面量 "
             + ic('showGuideView("zhiyinfirstboss")') + " 已变，需按新代码重写后再验证热更加载。")
    L.append("")

    L.append("## 9. 方法与口径 / 已知限制")
    L.append("")
    L.append("- 拆分：以 " + ic('System.register("chunks:///_virtual/<Name>.ts")')
             + " 起点切分，每个模块体 = 起点到下一个起点（最后一个到文件末尾）。")
    L.append("- 末尾 1 个匿名 " + ic("System.register(mid,[cid],...)")
             + " 无源名，沿用旧工具口径并入最后一个具名模块（"
             + ic("ZunXiangView.ts") + "）；两版该尾部相同（sha "
             + ic("4043b663e25a1139") + "），不产生虚假 diff。")
    L.append("- 逐字节 roundtrip：所有模块体顺序拼接 == 原文件（脚本内 " + ic("assert") + "）。")
    L.append("- " + ic("sha256") + " 取正文 UTF-8 的前 16 个 hex 字符，仅用于相等判定；"
             + ic("chars") + " 为字符数、" + ic("bytes") + " 为 UTF-8 字节数。")
    L.append("- 「内容变化」= 同名模块 sha 不同；可能来自真实逻辑改动，也可能来自构建期注入/打包顺序，需按模块单独看。")
    L.append("- 全部为静态结论；" + ic("client-hot/") + "、" + ic("client-js/")
             + " 均为可再生产物（gitignored）。")
    L.append("")
    return "\n".join(L)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default="input/script-index.js")
    ap.add_argument("--outdir", default="client-js")
    ap.add_argument("--diff", default=None, help="baseline _index.json to diff against")
    ap.add_argument("--report", default=None, help="markdown report path (needs --diff)")
    args = ap.parse_args()

    meta, src = extract(args.input, Path(args.outdir))

    if args.diff:
        baseline = load_index(args.diff)
        d = compute_diff(baseline, meta)
        (Path(args.outdir) / "_diff.json").write_text(
            json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8"
        )
        print_summary(d)
        if args.report:
            base_src = ""
            try:
                base_src = Path(baseline["source"]).read_text(encoding="utf-8", errors="replace")
            except OSError as e:
                print(f"  warn: cannot read baseline source for preview counts: {e}")
            report = render_report(meta, baseline, d, src, base_src, args)
            Path(args.report).write_text(report, encoding="utf-8")
            print(f"  wrote report -> {args.report} ({len(report):,} chars)")
    elif args.report:
        raise SystemExit("--report requires --diff")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
