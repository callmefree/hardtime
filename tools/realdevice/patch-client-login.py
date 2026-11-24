#!/usr/bin/env python3
"""patch-client-login.py —— 官方热更包 index.js 的「免 SDK 登录 + 自服 CDN」三处补丁（第 283 轮）。

为什么需要它：官方 1.0.486 真机启动链路是 原生壳 → HD SDK 登录（实名/游客）→ HotUpdateView →
主场景。SDK 的实名接口 platform.hardtime.cn .../user/autonym 对任何假身份都回 2005「验证失败」，
而 SDK 登录弹窗 Activity（HDMainDialogFragmentActivity）会盖在游戏画布上吞掉所有触摸，
所以「不重打 APK 也能进游戏」的唯一稳定路径是把热更包里的三处逻辑改掉：

  Patch A  NativeLogin.nativeInited 里 N.isLocalTest()?A.enterScene(V.loginTest):…
           → 强制 !0?，即原生下直接进 LoginTest 调试登录场景（原逻辑是走 SDK 登录）。
  Patch B  T.init()&&this.initView(), → this.nativeInited(),
           → 彻底不初始化 HD SDK，弹窗 Activity 不再出现。
  Patch C  PlatformManager 静态默认 cdnUrl="http://192.168.5.77/Azeroth/Game/subres/"
           → 自服地址（默认 http://192.168.1.36:9100/）。不修则每个资源 30s 超时，
           主场景加载卡死。

用法：
  python3 tools/realdevice/patch-client-login.py --in index.js --out index.patched.js \
          --cdn http://192.168.1.36:9100/

拉取/回写设备包用 tools/deliver/device-rw.sh：
  dr_pull /data/data/com.yxmxt.hardtime.tt/files/update_res/assets/script/index.js index.js
  dr_push index.patched.js /data/data/com.yxmxt.hardtime.tt/files/update_res/assets/script/index.js

注意：热更包是纯 JS 文本，改长度不影响加载，但必须保持 System.register 语法完整，
脚本结尾会用 node --check 做语法校验。
"""
import argparse
import hashlib
import subprocess
import sys
from pathlib import Path

ANCHOR_A = 'N.isLocalTest()?A.enterScene(V.loginTest):'
REPL_A = '!0' + ' ' * 13 + '?A.enterScene(V.loginTest):'
ANCHOR_B = 'T.init()&&this.initView(),'
REPL_B = 'this.nativeInited(),' + ' ' * 4
ANCHOR_C = 'O.cdnUrl="http://192.168.5.77/Azeroth/Game/subres/"'


def md5(b):
    return hashlib.md5(b).hexdigest()


def apply_one(text, anchor, repl, label):
    n = text.count(anchor)
    if n != 1:
        raise SystemExit('[FAIL] %s: 锚点出现 %d 次（期望 1 次），拒绝打补丁：%s…' % (label, n, anchor[:60]))
    return text.replace(anchor, repl, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--in', dest='src', required=True)
    ap.add_argument('--out', dest='dst', required=True)
    ap.add_argument('--cdn', default='http://192.168.1.36:9100/', help='Patch C 的自服 CDN 根（留空则跳过 Patch C）')
    ap.add_argument('--skip-check', action='store_true', help='跳过 node --check（无 node 环境时）')
    a = ap.parse_args()

    src = Path(a.src)
    raw = src.read_text(encoding='utf-8')
    before = len(raw.encode('utf-8'))
    print('[IN  ] %s %d B md5=%s' % (src, before, md5(raw.encode())))

    if ANCHOR_A in raw:
        raw = apply_one(raw, ANCHOR_A, REPL_A, 'Patch A(NativeLogin 强制调试登录)')
        print('[OK  ] Patch A: 原生登录 → LoginTest 调试场景')
    else:
        print('[SKIP] Patch A 已打过')

    if ANCHOR_B in raw:
        raw = apply_one(raw, ANCHOR_B, REPL_B, 'Patch B(不初始化 HD SDK)')
        print('[OK  ] Patch B: 跳过 SDK init，登录弹窗 Activity 不再出现')
    else:
        print('[SKIP] Patch B 已打过')

    if a.cdn:
        new_c = 'O.cdnUrl="' + a.cdn + '"'
        if ANCHOR_C in raw:
            raw = apply_one(raw, ANCHOR_C, new_c, 'Patch C(CDN 根 → 自服)')
            print('[OK  ] Patch C: cdnUrl → %s' % a.cdn)
        elif new_c in raw:
            print('[SKIP] Patch C 已打过')
        else:
            raise SystemExit('[FAIL] Patch C: 找不到官方 cdnUrl 默认值，也没找到已打过补丁的地址')

    dst = Path(a.dst)
    dst.write_text(raw, encoding='utf-8')
    after = len(raw.encode('utf-8'))
    print('[OUT ] %s %d B (Δ%d) md5=%s' % (dst, after, after - before, md5(raw.encode())))

    if not a.skip_check:
        try:
            subprocess.run(['node', '--check', str(dst)], check=True)
            print('[OK  ] node --check 语法校验通过')
        except FileNotFoundError:
            print('[WARN] 找不到 node，跳过语法校验')
        except subprocess.CalledProcessError:
            return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
