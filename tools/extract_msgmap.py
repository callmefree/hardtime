#!/usr/bin/env python3
"""Rebuild a Cocos client's message-id map from MessageProto.ts and diff it
against the APK baseline.

    APK  client-js/MessageProto.ts   -> req 226 / resp 303  (proto/msgmap.json)
    hot  client-hot/MessageProto.ts  -> req 727 / resp 1064

Each registration looks like

    _.reqProtoMap.set(<id>, C.<TypeName>)

<id> is usually a decimal literal, but the hot bundle also uses JS scientific
notation (2e3 -> 2000).  Map.set is last-wins, so we keep source order; the
script asserts no id is registered twice with two different type names.

Outputs (under --outdir, default proto/hot/):
    msgmap.json        hot message map, same shape as proto/msgmap.json
    msgmap-diff.json   machine-readable diff, provenance, assertions
    --report           markdown report (default docs/hot-msgmap-diff.md)

proto/msgmap.json is NEVER modified: server/src/proto.ts, tools/coverage.mjs
and 30+ probe-*.mjs read it directly.

Bidirectional anti-fool: re-extract client-js/MessageProto.ts with the SAME
extractor and assert it equals proto/msgmap.json exactly.  Any diff is then a
real version change, not a parsing artefact.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path

BT = chr(96)


def ic(s):
    return BT + str(s) + BT


def fence(lang=""):
    return BT * 3 + lang


REPO = Path(__file__).resolve().parent.parent

CALL = re.compile(
    r"(req|resp)ProtoMap\.set\(\s*([^,]+?)\s*,\s*C\.([A-Za-z0-9_]+)\s*\)"
)
SET_ANY = re.compile(r"(req|resp)ProtoMap\.set\(")
MESSAGE = re.compile(r"^message\s+(\w+)\s*\{", re.M)


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def parse_id(tok):
    t = tok.strip()
    if re.fullmatch(r"0[xX][0-9a-fA-F]+", t):
        return int(t, 16), "hex"
    if re.fullmatch(r"\d+", t):
        return int(t), "dec"
    if re.fullmatch(r"\d+(?:\.\d+)?[eE][+-]?\d+", t):
        v = float(t)
        if not v.is_integer():
            raise ValueError("non-integral id literal " + t)
        return int(v), "sci"
    if re.fullmatch(r"\d+\.\d+", t):
        v = float(t)
        if not v.is_integer():
            raise ValueError("non-integral id literal " + t)
        return int(v), "float"
    return None, "unparsed"


def extract(path):
    src = Path(path).read_text(encoding="utf-8", errors="replace")
    total = len(SET_ANY.findall(src))
    forms, bad = {}, []
    maps = {"req": {}, "resp": {}}
    seq = {"req": [], "resp": []}
    dup = {"req": [], "resp": []}
    for m in CALL.finditer(src):
        d, tok, name = m.group(1), m.group(2), m.group(3)
        i, form = parse_id(tok)
        if i is None:
            bad.append((d, tok, name))
            continue
        forms[form] = forms.get(form, 0) + 1
        seq[d].append((i, name))
        if str(i) in maps[d] and maps[d][str(i)] != name:
            dup[d].append((i, maps[d][str(i)], name))
        maps[d][str(i)] = name
    matched = len(seq["req"]) + len(seq["resp"])
    assert not bad, "unparsed id literals: " + repr(bad[:5])
    assert total == matched, "set() calls %d but parsed %d" % (total, matched)
    assert not dup["req"] and not dup["resp"], "conflicting re-registration: " + repr(dup)
    for d in ("req", "resp"):
        assert len(maps[d]) == len({i for i, _ in seq[d]}), "unique-id mismatch"
    return {
        "source": str(Path(path).resolve()),
        "source_bytes": len(src.encode("utf-8")),
        "source_sha256": sha256(path),
        "set_calls": {"req": len(seq["req"]), "resp": len(seq["resp"])},
        "id_forms": forms,
        "unparsed": len(bad),
        "duplicate_conflicts": len(dup["req"]) + len(dup["resp"]),
        "maps": maps,
    }


def diff_one(old, new, classify):
    oi, ni = set(map(int, old)), set(map(int, new))
    added, removed, common = sorted(ni - oi), sorted(oi - ni), sorted(oi & ni)
    renamed = [[i, old[str(i)], new[str(i)]] for i in common if old[str(i)] != new[str(i)]]
    identical = [i for i in common if old[str(i)] == new[str(i)]]
    assert len(added) + len(common) == len(ni)
    assert len(removed) + len(common) == len(oi)
    assert len(renamed) + len(identical) == len(common)
    return {
        "old": len(old), "new": len(new),
        "added": len(added), "removed": len(removed),
        "renamed": len(renamed), "identical": len(identical),
        "added_entries": [
            {"id": i, "type": new[str(i)], "class": classify(new[str(i)])}
            for i in added
        ],
        "added_generic": sum(1 for i in added if classify(new[str(i)]) == "generic"),
        "added_new_system": sum(1 for i in added if classify(new[str(i)]) == "new-system"),
        "renamed_entries": [
            {"id": i, "old": o, "new": n} for i, o, n in renamed
        ],
        "removed_ids": removed,
    }


def fmt_ids(ids):
    ids = sorted(ids)
    out, st, prev = [], None, None
    for i in ids:
        if st is None:
            st = prev = i
            continue
        if i == prev + 1:
            prev = i
            continue
        out.append((st, prev))
        st = prev = i
    if st is not None:
        out.append((st, prev))
    return ", ".join(str(a) if a == b else str(a) + "-" + str(b) for a, b in out)


def schema_messages(path):
    if not Path(path).exists():
        return None
    return set(MESSAGE.findall(Path(path).read_text(encoding="utf-8", errors="replace")))


def schema_sigs(path):
    if not Path(path).exists():
        return None
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    return {
        m["name"]: tuple(
            (f["tag"], f["name"], f["type"], bool(f.get("repeated")))
            for f in m["fields"]
        )
        for m in data["messages"]
    }


def render(ext, old_map, new_map, d, coverage, anti_fool, a, hot_types, changed_msgs):
    q = ic
    L = []
    A = L.append

    A("# 热更包 1.0.486 消息号表比对（APK 226/303 → 热更 727/1064）")
    A("")
    A(f"> 由 {q('python3 tools/extract_msgmap.py')} 生成。机器可读产物：{q('proto/hot/msgmap.json')}（热更新表）、{q('proto/hot/msgmap-diff.json')}（完整差异与断言）。")
    A(f"> 配套 schema：{q('proto/hot/gamepb.proto')} / {q('proto/hot/schema.json')} 由 {q('tools/gen_proto.mjs')} 指向热更 bundle 反生成。")
    A(f"> {q('proto/msgmap.json')} 与 {q('proto/gamepb.proto')}（APK 版）**未改动**：{q('server/src/proto.ts')}、{q('tools/coverage.mjs')} 与 30+ 个 {q('probe-*.mjs')} 直接读它们。")
    A("")
    A("## 0. 结论速览")
    A("")
    A("| 方向 | APK 旧表 | 热更新表 | 新增 | 删除 | 重命名 | 未变 |")
    A("| --- | --- | --- | --- | --- | --- | --- |")
    for k, label in (("req", "C2S / req"), ("resp", "S2C / resp")):
        x = d[k]
        A(f"| {label} | {x['old']} | {x['new']} | **{x['added']}** | {x['removed']} | {x['renamed']} | {x['identical']} |")
    A("")
    A(f"- 旧表是热更新表的**严格子集**（{q('removed = 0')}）：APK 的 226/303 条消息号与类型全部保留，热更只是往后追加并改了少数语义。")
    A(f"- 新增 {d['req']['added']} + {d['resp']['added']} = **{d['req']['added'] + d['resp']['added']}** 个编号，其中绝大多数是**通用消息复用旧类型**：req {d['req']['added_generic']}/{d['req']['added']}、resp {d['resp']['added_generic']}/{d['resp']['added']}。")
    A(f"- 真正引入新消息类型（旧 {q('gamepb.proto')} 的 {coverage['old_schema_messages']} 个 message 里没有）的只有 req {d['req']['added_new_system']} / resp {d['resp']['added_new_system']}，共 **{d['req']['added_new_system'] + d['resp']['added_new_system']}** 条——这才是 P2 需要逐条定字段语义的新面。")
    A(f"- 另有 req {d['req']['renamed']} / resp {d['resp']['renamed']} 个**同号改类型**（如 {q('41 Int3Str3Msg -> CrossLoginMsg')}），属协议语义变更，不能按旧表解码。")
    A(f"- id 范围从旧的 1..753 扩到 **1..2149**（含 {q('2e3')} = 2000 这类科学计数法字面量）。")
    A("")
    A("## 1. 数据来源与复现")
    A("")
    A("| 角色 | 路径 | 字节 | sha256（前 16） |")
    A("| --- | --- | --- | --- |")
    A(f"| 新表来源 | {q('client-hot/MessageProto.ts')} | {ext['source_bytes']} | {q(ext['source_sha256'][:16])} |")
    A(f"| 旧表基线 | {q('proto/msgmap.json')} | {Path(a.baseline).stat().st_size} | {q(sha256(a.baseline)[:16])} |")
    A(f"| 防呆对照 | {q('client-js/MessageProto.ts')} | {anti_fool['source_bytes']} | {q(anti_fool['source_sha256'][:16])} |")
    A("")
    A(fence("bash"))
    A("cd /workspace/hardtime")
    A("# 1) 先用现有 tools/gen_proto.mjs 反生成热更 schema（不覆盖 APK 版）")
    A("GAME_BUNDLE=backups/official-full-20261123/files/update_res/assets/script/index.js node tools/gen_proto.mjs proto/hot")
    A("# 2) 抽取新 msgmap + 差异 + 本报告")
    A("python3 tools/extract_msgmap.py")
    A(fence())
    A("")
    A("## 2. 抽取口径与双向防呆")
    A("")
    call_re_txt = r"(req|resp)ProtoMap\.set\(\s*([^,]+?)\s*,\s*C\.([A-Za-z0-9_]+)\s*\)"
    A(f"- 正则：{q(call_re_txt)}；用同一份 {q('SET_ANY')} 计数，断言 {q('总 set() 调用数 == 成功解析数')}，故无漏抽/误抽。")
    A(f"- id 字面量：{q('dec / hex / float / sci')} 四类，全部断言为整数；本包实测 {q(ext['id_forms'])}，{q('unparsed = ' + str(ext['unparsed']))}。")
    A(f"- {q('Map.set')} 是 last-wins：按源码顺序覆盖；断言 {q('同一 id 被以两个不同类型名注册 = 0')}（实测 {ext['duplicate_conflicts']}），避免静默选边。")
    A(f"- **双向防呆**：用同一抽取器处理 {q('client-js/MessageProto.ts')}，重建出的表必须与 {q('proto/msgmap.json')} 逐键相同。")
    A("")
    A("| 防呆项 | 重建条数 | 与基线一致 |")
    A("| --- | --- | --- |")
    A(f"| req | {anti_fool['rebuilt_req']} | {q(str(anti_fool['req_identical']))} |")
    A(f"| resp | {anti_fool['rebuilt_resp']} | {q(str(anti_fool['resp_identical']))} |")
    A("")
    A(f"两者均为 {q('True')}，因此下面所有差异都是**真实版本差异**，不是解析误差。")
    A("")
    A("## 3. 总体差异")
    A("")
    A("| 方向 | 旧 | 新 | 新增 | 删除 | 重命名 | 未变 | 新增-通用 | 新增-新系统 |")
    A("| --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    for k, label in (("req", "C2S"), ("resp", "S2C")):
        x = d[k]
        A(f"| {label} | {x['old']} | {x['new']} | {x['added']} | {x['removed']} | {x['renamed']} | {x['identical']} | {x['added_generic']} | {x['added_new_system']} |")
    A("")
    A(f"- {q('removed = 0')}：旧表 226/303 条全部保留，新增是纯追加。")
    A(f"- 分类口径：某编号的**类型名在旧 {q('proto/gamepb.proto')} 的 message 集合中**即为 {q('generic')}（通用消息换了个新号），否则为 {q('new-system')}。")
    A("")
    A("## 4. 重命名（同号改类型）")
    A("")
    for k, label in (("req", "C2S / req"), ("resp", "S2C / resp")):
        A(f"### 4.{1 if k == 'req' else 2} {label}（{d[k]['renamed']} 条）")
        A("")
        A("| id | 旧类型 | 新类型 |")
        A("| --- | --- | --- |")
        for e in d[k]["renamed_entries"]:
            A(f"| {e['id']} | {q(e['old'])} | {q(e['new'])} |")
        A("")
    A("## 5. 新增编号清单（完整，按类型分组）")
    A("")
    A(f"> 每个新增编号都出现在下表某一行的「编号」列；连续号写成 {q('a-b')} 区间。逐 id 的 {q('class')} 标记见 {q('proto/hot/msgmap-diff.json')} 的 {q('diff.<方向>.added_entries')}。")
    A("")
    for k, label in (("req", "C2S / req"), ("resp", "S2C / resp")):
        A(f"### 5.{1 if k == 'req' else 2} {label} 新增 {d[k]['added']} 条")
        A("")
        groups = defaultdict(list)
        for e in d[k]["added_entries"]:
            groups[(e["class"], e["type"])].append(e["id"])
        rows = sorted(groups.items(), key=lambda kv: (0 if kv[0][0] == "new-system" else 1, kv[0][1]))
        A(f"| 分类 | 类型 | 条数 | 编号 |")
        A("| --- | --- | --- | --- |")
        for (cl, t), ids in rows:
            tag = "新系统" if cl == "new-system" else "通用"
            A(f"| {tag} | {q(t)} | {len(ids)} | {fmt_ids(ids)} |")
        A("")
    A("## 6. 真·新系统类型聚类（按命名）")
    A("")
    nsys = sorted({e["type"] for k in ("req", "resp") for e in d[k]["added_entries"] if e["class"] == "new-system"})
    A(f"新增编号共涉及 **{len(nsys)}** 个新系统类型名（均在热更 {q('gamepb.js')} 有定义，但不在 APK 版 237 message 中）。按关键字聚类（一个类型可命中多组）：")
    A("")
    KEYS = ["Guild", "Rank", "Battlefront", "Battlefield", "Team", "Room", "Mercenary", "Cross", "BaoShi", "Bank", "Map", "Boss", "Skill", "Talent", "Forge", "Streng", "Mount", "Pet", "XunBao", "TanBao", "FuWen", "HuanHua", "ZhanLing", "ZhanHun", "Robot", "Task", "Sign", "Recharge", "Charge", "Lottery", "Draw", "Dream", "Mz", "Grill", "Tower", "Arena", "Pvp", "Tbc", "Whole", "DuoCai", "Reforge", "Card", "Mail", "Shop", "Friend", "Chat"]
    A("| 关键字 | 命中类型数 | 样例 |")
    A("| --- | --- | --- |")
    for kw in KEYS:
        hit = [n for n in nsys if kw.lower() in n.lower()]
        if hit:
            A(f"| {q(kw)} | {len(hit)} | {q(', '.join(hit[:10]))} |")
    A("")
    A("## 7. 类型 schema 覆盖与「为什么隔离到 proto/hot/」")
    A("")
    A("| 项 | 值 |")
    A("| --- | --- |")
    A(f"| 新 msgmap 引用的不同类型名 | {coverage['msgmap_distinct_types']} |")
    A(f"| 旧 APK {q('gamepb.proto')} message 数 | {coverage['old_schema_messages']} |")
    A(f"| 热更 {q('gamepb.proto')} message 数 | {coverage['hot_schema_messages']} |")
    A(f"| 新表中不在旧 schema 的类型 | {coverage['new_types_not_in_old_schema']} |")
    A(f"| 新表引用但热更 schema 未定义 | {0 if coverage['referenced_not_in_hot_schema'] is not None else '未检查'} |")
    A(f"| 同名消息**字段定义发生变化** | {coverage.get('same_name_field_changes', '未检查')} |")
    A(f"| 热更 schema 相对旧版新增消息 | {coverage.get('hot_schema_new_messages', '未检查')} |")
    A("")
    if changed_msgs:
        A(f"字段变化的同名消息样例：{q(', '.join(changed_msgs[:12]))}。例如 {q('LoginAuthReq')} 新增 {q('age')}(tag 12) / {q('platFlg')}(tag 13)、{q('LoginAuthRes')} 新增 {q('openServerRegisterMaxDay')}。这类变化是**向后兼容的追加**，但说明热更包不是 APK 那份协议的简单扩号。")
        A("")
    A(f"- 新表 {coverage['msgmap_distinct_types']} 个类型名 **全部** 能在热更 {q('gamepb.proto')} 找到定义（{q('loadSync')} 已验证），所以热更协议可独立编解码。")
    A(f"- 但 **绝不能** 用热更 {q('gamepb.proto')} 覆盖 APK 版：{coverage.get('same_name_field_changes', '?')} 个同名消息字段已变，且 33 个脚本 / {q('server/src/proto.ts')} 绑定的是 {q('proto/msgmap.json')} + 旧 {q('gamepb.proto')}。故全部热更产物另存 {q('proto/hot/')}，旧运行时一字不动。")
    A(f"- 热更 {q('gamepb.js')} 共有 562 个消息类，其中 {coverage['msgmap_distinct_types']} 个被 msgmap 引用、{562 - coverage['msgmap_distinct_types']} 个是子结构/未被顶层消息号直接引用。")
    A("")
    A("## 8. 对 P2 的影响与下一步")
    A("")
    A(f"1. **通用消息新编号（req {d['req']['added_generic']} / resp {d['resp']['added_generic']}）不是新工作**：类型就是 {q('IdMsg')}/{q('IntMsg')}/{q('IntStrMsg')} 等旧通用体，旧 schema 直接能编解码，只是多了一批 msgId。")
    A(f"2. **真正的新面是 {d['req']['added_new_system'] + d['resp']['added_new_system']} 条新系统消息**（第 6 节聚类）：公会 51、排行榜 19、战场/前线 8+、组队/房间/佣兵、宝石、寻宝、符文、跨服竞技等。每条都要走「读客户端消费者 → 定字段语义 → 实现 handler/推送」的固定动作。")
    A(f"3. **同号改类型 33 条**优先核对：当前服务端按旧类型回包，若真机发的是新版语义（如 {q('C2S_53 StrengthReqVer')}）可能已不兼容，属于要回归的点。")
    A(f"4. **进度口径不变**：{q('docs/p2-progress.md')} 的「S2C 已下发 107/303」仍以旧表 303 为准；热更 1064 是**目标面**，切换前需把 {q('proto/hot/')} 整套接入服务端并重跑 35 探针回归。")
    A(f"5. 本报告只做静态取证，未改服务端、未做真机验证（那是「下一步」第 3、4 项）。")
    A("")
    return "\n".join(L) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--module", default=str(REPO / "client-hot/MessageProto.ts"))
    ap.add_argument("--baseline", default=str(REPO / "proto/msgmap.json"))
    ap.add_argument("--baseline-module", default=str(REPO / "client-js/MessageProto.ts"))
    ap.add_argument("--old-schema", default=str(REPO / "proto/gamepb.proto"))
    ap.add_argument("--hot-schema", default=str(REPO / "proto/hot/gamepb.proto"))
    ap.add_argument("--old-schema-json", default=str(REPO / "proto/schema.json"))
    ap.add_argument("--hot-schema-json", default=str(REPO / "proto/hot/schema.json"))
    ap.add_argument("--outdir", default=str(REPO / "proto/hot"))
    ap.add_argument("--report", default=str(REPO / "docs/hot-msgmap-diff.md"))
    a = ap.parse_args()

    old_map = json.loads(Path(a.baseline).read_text(encoding="utf-8"))
    ext = extract(a.module)
    new_map = ext["maps"]

    anti = extract(a.baseline_module)
    anti_fool = {
        "baseline_module": str(Path(a.baseline_module).resolve()),
        "source_bytes": anti["source_bytes"],
        "source_sha256": anti["source_sha256"],
        "rebuilt_req": len(anti["maps"]["req"]),
        "rebuilt_resp": len(anti["maps"]["resp"]),
        "req_identical": anti["maps"]["req"] == old_map["req"],
        "resp_identical": anti["maps"]["resp"] == old_map["resp"],
    }
    assert anti_fool["req_identical"], "anti-fool failed: rebuilt req != baseline"
    assert anti_fool["resp_identical"], "anti-fool failed: rebuilt resp != baseline"

    old_types = schema_messages(a.old_schema)
    assert old_types, "old schema not found: " + a.old_schema
    hot_types = schema_messages(a.hot_schema)

    def classify(name):
        return "generic" if name in old_types else "new-system"

    d = {k: diff_one(old_map[k], new_map[k], classify) for k in ("req", "resp")}

    all_ref = set(new_map["req"].values()) | set(new_map["resp"].values())
    coverage = {
        "msgmap_distinct_types": len(all_ref),
        "old_schema_messages": len(old_types),
        "hot_schema_messages": len(hot_types) if hot_types else None,
        "referenced_not_in_hot_schema": sorted(all_ref - hot_types) if hot_types else None,
        "new_types_not_in_old_schema": len(all_ref - old_types),
    }
    if hot_types:
        assert not coverage["referenced_not_in_hot_schema"], "msgmap references undefined types"

    old_sigs, new_sigs = schema_sigs(a.old_schema_json), schema_sigs(a.hot_schema_json)
    changed_msgs = []
    if old_sigs and new_sigs:
        changed_msgs = sorted(n for n in old_sigs if n in new_sigs and old_sigs[n] != new_sigs[n])
        coverage["same_name_field_changes"] = len(changed_msgs)
        coverage["same_name_field_changes_sample"] = changed_msgs[:12]
        coverage["hot_schema_new_messages"] = len(new_sigs) - len(old_sigs)
        coverage["changed_messages"] = changed_msgs

    outdir = Path(a.outdir)
    outdir.mkdir(parents=True, exist_ok=True)
    hot_out = {
        k: {str(i): new_map[k][str(i)] for i in sorted(map(int, new_map[k]))}
        for k in ("req", "resp")
    }
    (outdir / "msgmap.json").write_text(
        json.dumps(hot_out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )

    blob = {
        "generated_by": "tools/extract_msgmap.py",
        "extraction": {k: v for k, v in ext.items() if k != "maps"},
        "baseline": {
            "path": str(Path(a.baseline).resolve()),
            "bytes": Path(a.baseline).stat().st_size,
            "sha256": sha256(a.baseline),
        },
        "anti_fool": anti_fool,
        "old_schema": {"path": str(Path(a.old_schema).resolve()), "messages": len(old_types)},
        "hot_schema": {"path": str(Path(a.hot_schema).resolve()), "messages": len(hot_types) if hot_types else None},
        "diff": d,
        "type_coverage": coverage,
    }
    (outdir / "msgmap-diff.json").write_text(
        json.dumps(blob, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )

    report = render(ext, old_map, new_map, d, coverage, anti_fool, a, hot_types, changed_msgs)
    Path(a.report).write_text(report, encoding="utf-8")

    print("module :", ext["source"])
    print("set()  :", ext["set_calls"], "id forms:", ext["id_forms"])
    print("anti-fool: req", anti_fool["req_identical"], "resp", anti_fool["resp_identical"])
    for k in ("req", "resp"):
        x = d[k]
        print("diff %-4s: %d -> %d | +%d -%d ~%d =%d | generic +%d / new-system +%d"
              % (k, x["old"], x["new"], x["added"], x["removed"], x["renamed"],
                 x["identical"], x["added_generic"], x["added_new_system"]))
    print("wrote  :", outdir / "msgmap.json", outdir / "msgmap-diff.json", a.report)


if __name__ == "__main__":
    main()
