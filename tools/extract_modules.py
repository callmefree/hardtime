#!/usr/bin/env python3
"""Split the Cocos System.register bundle into one file per original TS module.

The 3.3 MB `assets/assets/script/index.js` is a single SystemJS registration
chain; every entry carries its original source name
(`chunks:///_virtual/<Name>.ts`). Splitting restores a browsable tree that keeps
the real filenames, which is what makes the client readable for RE work.

Usage: python3 tools/extract_modules.py [--input PATH] [--outdir PATH]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

HEADER = re.compile(r'System\.register\("chunks:///_virtual/([^"]+)"')


def safe_name(name: str) -> str:
    """Keep the source name, drop only characters that break a filesystem."""
    name = name.strip()
    name = name.replace("=", "_").replace("&", "_")
    name = re.sub(r"[^0-9A-Za-z_.\-]", "_", name)
    if not name.endswith((".js", ".ts", ".json", ".mjs")):
        name += ".js"
    return name


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", default="input/script-index.js")
    ap.add_argument("--outdir", default="client-js")
    args = ap.parse_args()

    src = Path(args.input).read_text(encoding="utf-8", errors="replace")
    marks = [(m.group(1), m.start()) for m in HEADER.finditer(src)]
    if not marks:
        raise SystemExit(f"no System.register modules found in {args.input}")

    outdir = Path(args.outdir)
    outdir.mkdir(parents=True, exist_ok=True)

    index = []
    seen: dict[str, int] = {}
    for i, (name, start) in enumerate(marks):
        end = marks[i + 1][1] if i + 1 < len(marks) else len(src)
        body = src[start:end]
        fname = safe_name(name)
        if fname in seen:
            seen[fname] += 1
            fname = f"{fname[:-3]}__{seen[fname]}.js"
        else:
            seen[fname] = 0
        path = outdir / fname
        path.write_text(body, encoding="utf-8")
        index.append(
            {
                "module": name,
                "file": fname,
                "chars": len(body),
                "sha256": hashlib.sha256(body.encode("utf-8")).hexdigest()[:16],
            }
        )

    (outdir / "_index.json").write_text(
        json.dumps(
            {
                "source": str(Path(args.input).resolve()),
                "source_bytes": len(src.encode("utf-8")),
                "module_count": len(index),
                "modules": index,
            },
            ensure_ascii=False,
            indent=1,
        ),
        encoding="utf-8",
    )
    total = sum(m["chars"] for m in index)
    print(f"wrote {len(index)} modules ({total} chars) to {outdir}/")
    biggest = sorted(index, key=lambda m: -m["chars"])[:10]
    for m in biggest:
        print(f"  {m['chars']:9d} {m['module']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
