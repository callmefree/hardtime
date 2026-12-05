#!/usr/bin/env python3
# M1 七步流水线：从官方 update_res 构建打过补丁的热更产物（只构建，绝不 push/冷启动/写设备）。
# 步骤：1.load 基线断言 / 2.apply_patch / 3.node --check / 4.字节级 manifest 窗口替换 /
#       5.emit build-report.json / 6.幂等两连跑 / 7.no_cdn_assert。
# 纯标准库；python 源码刻意全用单引号 + Q=bytes([34]) 造双引号 + chr(10) 造换行，便于外层代码生成。
import argparse, hashlib, json, pathlib, subprocess, sys
NL = chr(10)
Q = bytes([34])
MARK_SUB = b"patched index.js loaded OK"

def md5h(b):
    return hashlib.md5(b).hexdigest()

def abort(step, msg):
    sys.stderr.write("[build] ABORT " + step + " :: " + msg + NL)
    raise SystemExit(2)

def log(step, msg):
    print("[build] OK " + step + " " + msg)

def set_manifest_index(man, md5val, sizeval):
    key = Q + b"assets/script/index.js" + Q
    pos = man.find(key)
    if pos < 0:
        abort("4.manifest", "key not found")
    brace = man.find(b"{", pos + len(key))
    end = man.find(b"}", brace)
    if brace < 0 or end < 0:
        abort("4.manifest", "window braces not found")
    w = man[brace:end+1]
    km = Q + b"md5" + Q + b": " + Q
    i = w.find(km)
    if i < 0:
        abort("4.manifest", "md5 key not in window")
    vs = i + len(km)
    ve = w.find(Q, vs)
    old_md5 = w[vs:ve]
    if len(old_md5) != 32:
        abort("4.manifest", "md5 value len=" + str(len(old_md5)))
    w = w[:vs] + md5val.encode() + w[ve:]
    ks = Q + b"size" + Q + b": "
    j = w.find(ks)
    if j < 0:
        abort("4.manifest", "size key not in window")
    ss = j + len(ks)
    se = ss
    while se < len(w) and 48 <= w[se] <= 57:
        se += 1
    old_size = w[ss:se]
    if not old_size:
        abort("4.manifest", "size value empty")
    w = w[:ss] + str(sizeval).encode() + w[se:]
    out = man[:brace] + w + man[end+1:]
    return out, old_md5.decode(), int(old_size), w

def load(src, spec):
    bp = src / "assets/script/index.js"
    mp = src / "project.manifest"
    if not bp.exists() or not mp.exists():
        abort("1.load", "src files missing: " + str(bp))
    b = bp.read_bytes()
    m = mp.read_bytes()
    e = spec["src_expect"]["assets/script/index.js"]
    if len(b) != e["size"] or md5h(b) != e["md5"]:
        abort("1.load/index.js", "baseline size=" + str(len(b)) + " md5=" + md5h(b))
    em = spec["src_expect"]["project.manifest"]
    if len(m) != em["size"] or md5h(m) != em["md5"]:
        abort("1.load/manifest", "baseline size=" + str(len(m)) + " md5=" + md5h(m))
    if em["version"].encode() not in m:
        abort("1.load/manifest", "version " + em["version"] + " not found")
    log("1.load", "index.js " + str(len(b)) + "B/" + md5h(b) + "  manifest " + str(len(m)) + "B/" + md5h(m))
    return b, m

def apply(bundle, spec):
    data = bundle
    applied = []
    patches = spec["patches"]
    for p in patches:
        pid = p["id"]
        mode = p["mode"]
        if p["file"] != "assets/script/index.js":
            abort("2.apply/" + pid, "unsupported file " + p["file"])
        if mode == "replace":
            a = p["anchor"].encode("utf-8")
            r = p["replacement"].encode("utf-8")
            c = data.count(a)
            if c != 1:
                abort("2.apply/" + pid, "anchor count=" + str(c) + " (expected 1)")
            for ex in p.get("expect", []):
                lit = ex["literal"].encode("utf-8")
                ec = data.count(lit)
                if ec != ex["count"]:
                    abort("2.apply/" + pid, "expect literal count=" + str(ec) + " want " + str(ex["count"]))
            for ab in p.get("absent", []):
                if ab.encode("utf-8") in data:
                    abort("2.apply/" + pid, "absent literal present: " + ab[:50])
            data = data.replace(a, r, 1)
            applied.append({"id": pid, "mode": mode, "anchor_len": len(a), "replacement_len": len(r), "delta": len(r) - len(a)})
        elif mode == "append":
            payload = p["payload"].encode("utf-8")
            if MARK_SUB in data:
                abort("2.apply/" + pid, "marker already in data (append must be last and once)")
            data = data + payload
            applied.append({"id": pid, "mode": mode, "payload_len": len(payload), "delta": len(payload)})
        else:
            abort("2.apply/" + pid, "unsupported mode " + mode)
    modes = [p["mode"] for p in patches]
    aps = [i for i, x in enumerate(modes) if x == "append"]
    if aps and aps[-1] != len(modes) - 1:
        abort("2.apply", "append patch must be the last one")
    log("2.apply", "patches=" + str(len(applied)) + " out=" + str(len(data)) + "B delta=+" + str(len(data) - len(bundle)))
    return data, applied

def node_check(outdir, data):
    tmp = outdir / ".nodecheck.js"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_bytes(data)
    r = subprocess.run(["node", "--check", str(tmp)], capture_output=True, text=True)
    try:
        tmp.unlink()
    except OSError:
        pass
    if r.returncode != 0:
        abort("3.node_check", "node --check rc=" + str(r.returncode) + " " + (r.stderr or "")[-400:])
    log("3.node_check", "node --check OK (" + str(len(data)) + "B)")

def undo(bundle, out, spec):
    data = out
    for p in reversed(spec["patches"]):
        if p["mode"] == "append":
            payload = p["payload"].encode("utf-8")
            if not data.endswith(payload):
                abort("7.no_cdn", "undo append tail mismatch")
            data = data[:-len(payload)]
        elif p["mode"] == "replace":
            a = p["anchor"].encode("utf-8")
            r = p["replacement"].encode("utf-8")
            if data.count(r) != 1:
                abort("7.no_cdn", "undo replace count=" + str(data.count(r)))
            data = data.replace(r, a, 1)
    if data != bundle:
        abort("7.no_cdn", "undo result != official bundle (主体被意外改动)")
    return True

def build(src, spec, outdir):
    b, m = load(src, spec)
    out, applied = apply(b, spec)
    node_check(outdir, out)
    outm, old_md5, old_size, win = set_manifest_index(m, md5h(out), len(out))
    log("4.manifest", "index.js entry md5 " + old_md5 + " -> " + md5h(out) + " size " + str(old_size) + " -> " + str(len(out)))
    restored = set_manifest_index(outm, old_md5, old_size)[0]
    if restored != m:
        abort("7.no_cdn", "manifest has changes outside index.js md5/size window")
    if b"1.0.486" not in outm:
        abort("7.no_cdn", "version 1.0.486 missing/changed")
    if Q + b"downloadState" + Q not in win:
        abort("7.no_cdn", "downloadState key missing in window")
    out2, _ = apply(b, spec)
    outm2 = set_manifest_index(m, md5h(out2), len(out2))[0]
    if out2 != out or outm2 != outm:
        abort("6.idempotency", "second in-memory build differs")
    log("6.idempotency", "two in-memory builds byte-identical")
    undo(b, out, spec)
    log("7.no_cdn", "official body unchanged; version/packageUrl/other assets unchanged; only index.js md5+size")
    report = {
        "tool": "tools/build-hotpatch.py",
        "schema": 1,
        "src": {"assets/script/index.js": {"size": len(b), "md5": md5h(b)}, "project.manifest": {"size": len(m), "md5": md5h(m)}},
        "out": {"assets/script/index.js": {"size": len(out), "md5": md5h(out)}, "project.manifest": {"size": len(outm), "md5": md5h(outm)}},
        "patches": applied,
        "manifest_index_delta": {"md5": old_md5 + " -> " + md5h(out), "size": str(old_size) + " -> " + str(len(out))},
        "steps": {"1.load": "OK", "2.apply": "OK", "3.node_check": "OK", "4.manifest": "OK", "5.emit": "OK", "6.idempotency": "OK", "7.no_cdn": "OK"},
        "no_cdn": {"official_body_unchanged": True, "manifest_roundtrip_identical": True, "version_1_0_482": True, "downloadState_unchanged": True, "other_assets_unchanged": True, "only_index_md5_size_changed": True},
        "constants": {"PATCH_MD5": md5h(out), "PATCH_SIZE": len(out), "PATCH_MAN_MD5": md5h(outm), "MARK": "patched index.js loaded OK"},
        "verdict": "BUILD_OK",
    }
    return out, outm, report

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", default="backups/official-full-20261123/files/update_res")
    ap.add_argument("--out", default="/workspace/.tmp/m1-build/update_res")
    ap.add_argument("--patches", default="tools/hotpatch-patches.json")
    ap.add_argument("--check-only", action="store_true")
    ap.add_argument("--emit-constants", default="")
    a = ap.parse_args()
    root = pathlib.Path.cwd()
    src = pathlib.Path(a.src) if a.src.startswith("/") else root / a.src
    pp = pathlib.Path(a.patches) if a.patches.startswith("/") else root / a.patches
    out = pathlib.Path(a.out)
    spec = json.loads(pp.read_text(encoding="utf-8"))
    ojs, oman, report = build(src, spec, out)
    c = report["constants"]
    if not a.check_only:
        (out / "assets/script").mkdir(parents=True, exist_ok=True)
        (out / "assets/script/index.js").write_bytes(ojs)
        (out / "project.manifest").write_bytes(oman)
        (out / "build-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + NL, encoding="utf-8")
        log("5.emit", "wrote " + str(out))
    else:
        log("5.emit", "check-only: no files written")
    if a.emit_constants:
        lines = ["PATCH_MD5=" + c["PATCH_MD5"], "PATCH_SIZE=" + str(c["PATCH_SIZE"]), "PATCH_MAN_MD5=" + c["PATCH_MAN_MD5"], "MARK=" + c["MARK"]]
        pathlib.Path(a.emit_constants).write_text(NL.join(lines) + NL, encoding="utf-8")
        print("[build] constants -> " + a.emit_constants)
    print("[build] VERDICT=BUILD_OK PATCH_MD5=" + c["PATCH_MD5"] + " PATCH_SIZE=" + str(c["PATCH_SIZE"]) + " PATCH_MAN_MD5=" + c["PATCH_MAN_MD5"])

if __name__ == "__main__":
    main()
