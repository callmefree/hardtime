#!/usr/bin/env python3
"""build-private-hotfix.py —— 生成 1.0.486 私服真机热更产物（r319 方案 1A）。

背景
----
`backups/private-playable-20261123/yxmxt-clean-aligned-signed.apk` 内置 OLD 表客户端
（对应 proto/gamepb.proto，3.3MB），而 rd-serve.sh 默认启动 PROTO_DIR=hot 服务端，
导致 S2C_4 tag 6 在 offset 2858 报 wire type 6 并级联触发 getShowCfgByType 空指针。

本脚本从仓库已归档的官方 1.0.486 热更包（`backups/official-full-20261123/files/update_res/`）
可复现地构建私服热更 `assets/script/index.js` 与 `project.manifest`，不触碰 M4 基线
（`backups/cache-20261114-after/` 与 `tools/hotpatch-patches-m4.json`）：

  1) Patch A (NativeLogin → LoginTest): 强制跳过 SDK 路线直入 LoginTest 调试登录场景
  2) Patch B (跳过 HD SDK init):        不触发 HDMainDialogFragmentActivity 弹窗吞触摸
  3) Patch C (本地 CDN 根):             O.cdnUrl → --cdn（默认 http://192.168.1.36:9100/）
  4) Patch D (MyLog 进图标记):          MyLog.ts 段内 FORCE_SHOW=!1 → !0，logcat 可观测
  5) Patch E (引导遮罩开关):            GuideManager.showGuideView 注入 globalThis.__HT_GUIDE 开关。
     r357 Batch 15A 翻转默认值：**默认放行引导**（旧版 `if(!globalThis.__HT_GUIDE)return;`
     等于把 `GuideManager.doAction` 里唯一的 `showGuideView` 出口整条掐断 ⇒ 新号看不到
     官服那段「welcome → firsttask → firstskill」引导，也就是「引导教第一个技能」没了）。
     需要静默时在客户端置 `globalThis.__HT_GUIDE=!1`。
  6) Patch F (isLocalTest 恒真):        GM 入口可见、切服/重登回 LoginTest
  7) Patch G (LoginTest 默认参数预填):  txtPar 为空时自动预填 --server（默认 192.168.1.36:9100&tok&xgame&1）

注：1.0.486 的 AIManager._init() 已改用 EventProxy 挂载新节点，不再存在 1.0.482 的
`p.player.node.on(` 空指针问题，故不强加 M4 的 AIManager 守卫。

用法
----
  python3 tools/realdevice/build-private-hotfix.py \\
    --out-dir /workspace/.tmp/r319/private-hotfix \\
    --cdn http://192.168.1.36:9100/ \\
    --server 192.168.1.36:9100&tok&xgame&1
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
DEFAULT_SRC_DIR = REPO / 'backups' / 'official-full-20261123' / 'files' / 'update_res'
SRC_INDEX_MD5 = '6c83ee6121b435d7813dea5e5e08ed44'
SRC_INDEX_SIZE = 9958722

ANCHOR_A = 'N.isLocalTest()?A.enterScene(V.loginTest):'
REPL_A = '!0' + ' ' * 13 + '?A.enterScene(V.loginTest):'
ANCHOR_B = 'T.init()&&this.initView(),'
REPL_B = 'this.nativeInited(),' + ' ' * 4
ANCHOR_C = 'O.cdnUrl="http://192.168.5.77/Azeroth/Game/subres/"'
ANCHOR_GUIDE = 'showGuideView(e,t=!0,i=null){const s=c.getData(v.GuideData2,e);'
REPL_GUIDE = 'showGuideView(e,t=!0,i=null){if(globalThis.__HT_GUIDE===!1)return;const s=c.getData(v.GuideData2,e);'
ANCHOR_ISLOCAL = 'static isLocalTest(){return o.isNative||O.isMiniGame()?O._isLocalTest:O._isLocalTest||s}'
REPL_ISLOCAL = 'static isLocalTest(){return!0}'
ANCHOR_TXTPAR = 'S.isNotEmpty(t)?this.txtAccount.string=t:this.txtAccount.string="",'


def md5_bytes(b: bytes) -> str:
    return hashlib.md5(b).hexdigest()


def replace_exact_once(text: str, anchor: str, repl: str, label: str) -> str:
    n = text.count(anchor)
    if n != 1:
        raise SystemExit('[FAIL] %s: 锚点命中 %d 次（期望 1 次）: %s' % (label, n, anchor[:80]))
    return text.replace(anchor, repl, 1)


def patch_mylog_force_show(text: str) -> str:
    head = 'chunks:///_virtual/MyLog.ts'
    i = text.find(head)
    if i < 0:
        raise SystemExit('[FAIL] Patch D: 未找到 MyLog.ts 模块')
    end = text.find('System.register("chunks:///_virtual/', i + len(head))
    if end <= i:
        raise SystemExit('[FAIL] Patch D: MyLog.ts 模块边界缺失')
    seg = text[i:end]
    n = seg.count('FORCE_SHOW=!1')
    if n != 1:
        raise SystemExit('[FAIL] Patch D: MyLog.ts 内 FORCE_SHOW=!1 命中 %d 次（期望 1 次）' % n)
    return text[:i] + seg.replace('FORCE_SHOW=!1', 'FORCE_SHOW=!0', 1) + text[end:]


def patch_login_prefill(text: str, server_param: str) -> str:
    n = text.count(ANCHOR_TXTPAR)
    if n != 1:
        raise SystemExit('[FAIL] Patch G: LoginTest txtAccount 锚点命中 %d 次（期望 1 次）' % n)
    escaped = json.dumps(server_param)
    repl = ANCHOR_TXTPAR + f'this.txtPar&&!this.txtPar.string&&(this.txtPar.string={escaped}),'
    return text.replace(ANCHOR_TXTPAR, repl, 1)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--src-dir', default=str(DEFAULT_SRC_DIR))
    ap.add_argument('--out-dir', required=True)
    ap.add_argument('--cdn', default='http://192.168.1.36:9100/')
    ap.add_argument('--server', default='192.168.1.36:9100&tok&xgame&1')
    ap.add_argument('--skip-check', action='store_true')
    a = ap.parse_args()

    src_dir = Path(a.src_dir)
    src_js = src_dir / 'assets' / 'script' / 'index.js'
    src_man = src_dir / 'project.manifest'
    if not src_js.is_file() or not src_man.is_file():
        raise SystemExit('[FAIL] 缺少源热更文件：%s 或 %s' % (src_js, src_man))

    raw_bytes = src_js.read_bytes()
    if len(raw_bytes) != SRC_INDEX_SIZE or md5_bytes(raw_bytes) != SRC_INDEX_MD5:
        raise SystemExit('[FAIL] 源 index.js 与 1.0.486 基线不一致（size=%d md5=%s）' % (
            len(raw_bytes), md5_bytes(raw_bytes)))

    cdn = a.cdn if a.cdn.endswith('/') else a.cdn + '/'
    text = raw_bytes.decode('utf-8')
    text = replace_exact_once(text, ANCHOR_A, REPL_A, 'Patch A (NativeLogin -> LoginTest)')
    text = replace_exact_once(text, ANCHOR_B, REPL_B, 'Patch B (Skip HD SDK init)')
    text = replace_exact_once(text, ANCHOR_C, f'O.cdnUrl="{cdn}"', 'Patch C (Local CDN)')
    text = patch_mylog_force_show(text)
    text = replace_exact_once(text, ANCHOR_GUIDE, REPL_GUIDE, 'Patch E (GuideManager short-circuit)')
    text = replace_exact_once(text, ANCHOR_ISLOCAL, REPL_ISLOCAL, 'Patch F (isLocalTest=!0)')
    text = patch_login_prefill(text, a.server)
    text += ';console.log("[PRIV-HOTFIX-1.0.486] patched index.js loaded OK");\n'

    out_dir = Path(a.out_dir)
    out_js = out_dir / 'assets' / 'script' / 'index.js'
    out_man = out_dir / 'project.manifest'
    out_js.parent.mkdir(parents=True, exist_ok=True)
    out_bytes = text.encode('utf-8')
    out_js.write_bytes(out_bytes)
    out_md5 = md5_bytes(out_bytes)

    if not a.skip_check:
        subprocess.run(['node', '--check', str(out_js)], check=True)

    manifest = json.loads(src_man.read_text(encoding='utf-8'))
    entry = manifest.get('assets', {}).get('assets/script/index.js')
    if not isinstance(entry, dict):
        raise SystemExit('[FAIL] project.manifest 缺少 assets/script/index.js 条目')
    entry['md5'] = out_md5
    entry['size'] = len(out_bytes)
    out_man.write_text(json.dumps(manifest, ensure_ascii=False, indent=4) + '\n', encoding='utf-8')

    print('PRIV_HOTFIX_OK size=%d md5=%s cdn=%s server=%s out=%s' % (
        len(out_bytes), out_md5, cdn, a.server, out_dir))
    return 0


if __name__ == '__main__':
    sys.exit(main())
