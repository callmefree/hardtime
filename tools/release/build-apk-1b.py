#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""v0.1 方案 1B：免 root 自包含 APK。

把 1.0.486 官方热更包整树嵌进 APK 的 assets/update_res/，并改写 assets/main.js，
启动时无条件把 @assets/update_res/ 放到 searchPaths 首位。不依赖 jsb.sqlite /
HDSDK.SpCache.xml，不需要 root、不需要 adb push。

用法：
  python3 tools/release/build-apk-1b.py \
      --server '192.168.1.36:9100&tok&xgame&1' \
      --cdn 'http://192.168.1.36:9100/'

产物：build/release/hardtime-v0.1-lan.apk（约 150MB/143MiB，.gitignore 已排除）。
"""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
DEFAULT_BASE = REPO / 'input' / 'yxmxt-base.apk'
DEFAULT_RES = REPO / 'backups' / 'official-full-20261123' / 'files' / 'update_res'
DEFAULT_WORK = Path('/workspace/.tmp/release-v01/apk')
SIGNER = REPO / 'tools' / 'bin' / 'uber-apk-signer.jar'
JAVA = Path('/home/dsh/.dsh/plugins/rea-bundle/vendor/jdk/bin/java')

ANCHOR_MAIN = "var hotUpdateSearchPaths = localStorage.getItem('HotUpdateSearchPaths');"
MAIN_PATCH = '''        var hotUpdateSearchPaths = null; // v0.1 1B: self-contained, no jsb.sqlite
        if (typeof window.jsb === 'object') {
            jsb.fileUtils.setSearchPaths(["@assets/update_res/", "@assets/assets/resources/native/cd/", "@assets/data/", "@assets/Resources/", "@assets/"]);
        }'''

STORE_EXT = {'.png', '.jpg', '.jpeg', '.webp', '.mp3', '.ogg', '.zip', '.so', '.astc', '.pkm', '.cconb'}

ANCHOR_PUBLIC = 'e.includes("192.168")?L.enterScene(v.main):L.enterScene(v.hot)'
ANCHOR_ACCOUNT = 'S.isNotEmpty(t)?this.txtAccount.string=t:this.txtAccount.string=""'
ANCHOR_ONLOAD = 'onLoad(){I.init(),this.btnLogin=this.node.getChildByName("btnLogin").getComponent(o),this.lbError.node.active=!1;'
ANCHOR_ROLE = 'enterRoleDlg(){l.selectedRoleList.length>0?n.instance.showDlg(c.HomeEnterDlg):n.instance.showDlg(c.CreateRolesDlg)}'
# r357 Batch 15A（P0）：切角色走的是 relogin 场景，而 Relogin.ts 在 native 下**强制**跳 hot-update
# （热更新页）。热更页用 PlatformManager.getHotConfigUrl() 拼版本接口 URL，Patch F 又把
# isLocalTest() 钉成 true ⇒ URL 带 `pid=xgametest`（官方不存在的 pid）⇒ success:false ⇒ 弹
# SCRIPTFANYI000831「获取数据失败」（真机切角色即报这句）。这里把 relogin 落回 main 场景。
# 依据：client-hot/Relogin.ts `let e=o.main;t.isNative&&(e=o.hot),i.enterScene(e)`，
#      o.hot 在整包内仅此 1 处引用；cc.config.json 里 main/relogin/hot-update 三个场景都在，不会黑屏。
ANCHOR_RELOGIN = 'let e=o.main;t.isNative&&(e=o.hot),i.enterScene(e)'
ANCHOR_ITEM_INIT = 'initItemInfo(t){this.itemsInfo[t.weidu]=new Array(k.getCountByIndexX(t.weidu)),t.items.forEach((t=>{this.setItemInfo(t.currIndexX,t.currIndexY,t)}))'
ANCHOR_ITEM_ROLE = '2==this.weidu?t.equipList=D.getItemsInfo(this.weidu)'
ANCHOR_ITEM_ROLE_Y = '2==this.weidu?t.equipList=y.getItemsInfo(this.weidu)'
ANCHOR_EQUIP_CELL = 'updateEquipCell(){this.loadRemoteImg(Tt[this.weidu-2],this.bgSp);const t=D.getItemsInfo(this.weidu);'
ANCHOR_EQUIP_CELL_B = 'updateEquipCell(){const t=B.getItemsInfo(this.weidu);this.changeBg();'


def md5_bytes(data: bytes) -> str:
    return hashlib.md5(data).hexdigest()


def patch_main_js(raw: bytes) -> bytes:
    text = raw.decode('utf-8')
    n = text.count(ANCHOR_MAIN)
    if n != 1:
        raise SystemExit('[FAIL] main.js 锚点命中 %d 次（期望 1 次）' % n)
    return text.replace(ANCHOR_MAIN, MAIN_PATCH, 1).encode('utf-8')


def is_old_signature(name: str) -> bool:
    if not name.startswith('META-INF/'):
        return False
    up = name.upper()
    return up == 'META-INF/MANIFEST.MF' or up.endswith(('.SF', '.RSA', '.DSA', '.EC'))


def compression_for(name: str) -> int:
    return zipfile.ZIP_STORED if Path(name).suffix.lower() in STORE_EXT else zipfile.ZIP_DEFLATED


def apply_extra(hotfix_dir: Path, account: str, auto_enter: bool, debug_items: bool = False,
                login_ui: bool = True, api_base: str = '') -> None:
    """在 R319 的 7 处补丁之上再打 4 处 v0.1 补丁（H/I/J/K），并同步 manifest。

    Batch 16A 起追加 Patch L（tools/realdevice/patch-login-ui.py）：把 loginTest 改成
    「账号+密码 注册/登录」通用入口；同时按 auto_enter 决定是否保留 Patch J/K。
    """
    js = hotfix_dir / 'assets' / 'script' / 'index.js'
    text = js.read_text(encoding='utf-8')

    def rep(anchor: str, repl: str, label: str) -> None:
        nonlocal text
        n = text.count(anchor)
        if n != 1:
            raise SystemExit('[FAIL] %s 锚点命中 %d 次（期望 1 次）' % (label, n))
        text = text.replace(anchor, repl, 1)

    # H：公网/域名下也直接进 main，避免 isLocalTest 分支把非 192.168 地址送进 HotUpdateView。
    rep(ANCHOR_PUBLIC, 'L.enterScene(v.main)', 'Patch H (public domain -> main)')
    # I：无 lastAccount 时填唯一内测号，保证「自动填号」。
    rep(ANCHOR_ACCOUNT, 'this.txtAccount.string=S.isNotEmpty(t)?t:' + json.dumps(account, ensure_ascii=False),
        'Patch I (default account)')
    if auto_enter:
        # J：LoginTest.onLoad 末尾自动点登录（1.2s 等 txtPar/txtAccount 落位）。
        rep(ANCHOR_ONLOAD, 'onLoad(){setTimeout(()=>{this.onEnterGame(null)},1200),'
            'I.init(),this.btnLogin=this.node.getChildByName("btnLogin").getComponent(o),this.lbError.node.active=!1;',
            'Patch J (auto enter)')
        # K：已有角色时自动选第一个并 C2S_3，省掉 HomeEnterDlg 一次点击。
        rep(ANCHOR_ROLE, 'enterRoleDlg(){if(l.selectedRoleList.length>0){'
            'l.selectedRoleId=l.selectedRoleList[0].id,this.login()}else n.instance.showDlg(c.CreateRolesDlg)}',
            'Patch K (auto first role)')
    # R：切角色（GameUtils.selectRole → enterScene(relogin)）不再跳热更新页，直接回 main。
    #    与 auto_enter 无关（手动点「切换角色」同样走 relogin），所以无条件打。
    rep(ANCHOR_RELOGIN, 'let e=o.main;t.isNative&&(e=o.main),i.enterScene(e)', 'Patch R (relogin -> main)')
    # L：Batch 16A 通用登录入口（账号/密码 + 登录/注册两按钮）。
    #    必须在 J/K 之后打：它依赖「onLoad 里已经插入了什么」这一最终形态，
    #    且 auto_enter=False 时会把 Patch K 的自动选角还原成官方选角页。
    if login_ui:
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'realdevice'))
        import importlib
        patch_login = importlib.import_module('patch-login-ui')
        text = patch_login.apply_login_ui(text, api_base, auto_enter)
    if debug_items:
        rep(ANCHOR_ITEM_INIT, 'initItemInfo(t){console.log("[V01DBG] init bag",t.weidu,"n",t.items.length,t.items.slice(0,4).map(x=>x.tempId+":"+x.currIndexX+","+x.currIndexY)),this.itemsInfo[t.weidu]=new Array(k.getCountByIndexX(t.weidu)),t.items.forEach((t=>{this.setItemInfo(t.currIndexX,t.currIndexY,t)}))', 'Patch DBG items')
        rep(ANCHOR_ITEM_ROLE, '2==this.weidu?(console.log("[V01DBG] role weidu",this.weidu,"eq2",(D.getItemsInfo(2)||[]).filter(Boolean).length),t.equipList=D.getItemsInfo(this.weidu))', 'Patch DBG role')
        rep(ANCHOR_ITEM_ROLE_Y, '2==this.weidu?(console.log("[V01DBG] roleY weidu",this.weidu,"eq2",(y.getItemsInfo(2)||[]).filter(Boolean).length),t.equipList=y.getItemsInfo(this.weidu))', 'Patch DBG roleY')
        rep(ANCHOR_EQUIP_CELL, 'updateEquipCell(){this.loadRemoteImg(Tt[this.weidu-2],this.bgSp);console.log("[V01DBG] cell weidu",this.weidu,"n",(D.getItemsInfo(this.weidu)||[]).filter(Boolean).length);const t=D.getItemsInfo(this.weidu);', 'Patch DBG cell')
        rep(ANCHOR_EQUIP_CELL_B, 'updateEquipCell(){console.log("[V01DBG] cellB weidu",this.weidu,"n",(B.getItemsInfo(this.weidu)||[]).filter(Boolean).length);const t=B.getItemsInfo(this.weidu);this.changeBg();', 'Patch DBG cellB')
    js.write_text(text, encoding='utf-8')
    subprocess.run(['node', '--check', str(js)], check=True)
    man_path = hotfix_dir / 'project.manifest'
    man = json.loads(man_path.read_text(encoding='utf-8'))
    entry = man.get('assets', {}).get('assets/script/index.js')
    if not isinstance(entry, dict):
        raise SystemExit('[FAIL] hotfix project.manifest 缺少 assets/script/index.js')
    body = js.read_bytes()
    entry['md5'] = md5_bytes(body)
    entry['size'] = len(body)
    man_path.write_text(json.dumps(man, ensure_ascii=False, indent=4) + chr(10), encoding='utf-8')


def build_unsigned(base: Path, res_dir: Path, hotfix_dir: Path, out: Path) -> int:
    patched_js = (hotfix_dir / 'assets' / 'script' / 'index.js').read_bytes()
    patched_man = (hotfix_dir / 'project.manifest').read_bytes()
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(out.suffix + '.part')
    if tmp.exists():
        tmp.unlink()
    names = set()
    added = 0
    with zipfile.ZipFile(base) as zin, zipfile.ZipFile(
            tmp, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True) as zout:
        for info in zin.infolist():
            name = info.filename
            if name.endswith('/'):
                continue
            if is_old_signature(name):
                continue
            if name == 'assets/main.js':
                data = patch_main_js(zin.read(info))
                ctype = zipfile.ZIP_DEFLATED
            else:
                data = zin.read(info)
                ctype = info.compress_type
            zi = zipfile.ZipInfo(name, date_time=info.date_time)
            zi.compress_type = ctype
            zi.external_attr = info.external_attr
            zi.internal_attr = info.internal_attr
            zi.create_system = info.create_system
            zout.writestr(zi, data)
            names.add(name)
        for src in sorted(res_dir.rglob('*')):
            if not src.is_file():
                continue
            rel = src.relative_to(res_dir).as_posix()
            arc = 'assets/update_res/' + rel
            if arc in names:
                continue
            if rel == 'assets/script/index.js':
                data = patched_js
            elif rel == 'project.manifest':
                data = patched_man
            else:
                data = src.read_bytes()
            zi = zipfile.ZipInfo(arc, date_time=time.localtime(src.stat().st_mtime)[:6])
            zi.compress_type = compression_for(arc)
            zi.external_attr = 0o644 << 16
            zout.writestr(zi, data)
            names.add(arc)
            added += 1
    tmp.replace(out)
    return added


def sign(unsigned: Path, out: Path, ks: Path, alias: str, ks_pass: str, key_pass: str, java: Path) -> None:
    if not SIGNER.is_file():
        raise SystemExit('[FAIL] 缺少签名器：%s' % SIGNER)
    if not java.is_file():
        raise SystemExit('[FAIL] 缺少 java：%s' % java)
    signed_dir = out.parent / 'signed'
    if signed_dir.exists():
        shutil.rmtree(signed_dir)
    signed_dir.mkdir(parents=True, exist_ok=True)
    cmd = [str(java), '-jar', str(SIGNER), '-a', str(unsigned),
           '--ks', str(ks), '--ksAlias', alias, '--ksPass', ks_pass, '--ksKeyPass', key_pass,
           '--allowResign', '-o', str(signed_dir)]
    print('[SIGN]', ' '.join(cmd[:6]), '...')
    subprocess.run(cmd, check=True)
    cands = sorted(signed_dir.glob('*-signed.apk'), key=lambda p: p.stat().st_mtime)
    if not cands:
        raise SystemExit('[FAIL] 签名器未产出 *-signed.apk')
    shutil.move(str(cands[-1]), str(out))


def verify(out: Path, res_dir: Path, hotfix_dir: Path) -> dict:
    src_files = sum(1 for p in res_dir.rglob('*') if p.is_file())
    with zipfile.ZipFile(out) as z:
        names = set(z.namelist())
        embedded = sum(1 for n in names if n.startswith('assets/update_res/'))
        if embedded != src_files:
            raise SystemExit('[FAIL] update_res 嵌入数 %d != 源 %d' % (embedded, src_files))
        if 'assets/update_res/assets/script/index.js' not in names:
            raise SystemExit('[FAIL] 缺少 assets/update_res/assets/script/index.js')
        if 'assets/update_res/project.manifest' not in names:
            raise SystemExit('[FAIL] 缺少 assets/update_res/project.manifest')
        hot_js = (hotfix_dir / 'assets' / 'script' / 'index.js').read_bytes()
        if z.read('assets/update_res/assets/script/index.js') != hot_js:
            raise SystemExit('[FAIL] 嵌入的 index.js 与 hotfix 产物不一致')
        main_js = z.read('assets/main.js').decode('utf-8')
        if '@assets/update_res/' not in main_js or 'jsb.fileUtils.setSearchPaths' not in main_js:
            raise SystemExit('[FAIL] assets/main.js 未写入 searchPaths 补丁')
        sigs = [n for n in names if n.upper().startswith('META-INF/') and n.upper().endswith(('.RSA', '.DSA', '.EC'))]
        if not sigs:
            raise SystemExit('[FAIL] 产物没有 v1 签名条目')
        if any('HDGAME' in n.upper() for n in sigs):
            raise SystemExit('[FAIL] 旧 HDGAME 签名未被替换')
    return {'update_res_files': embedded, 'size': out.stat().st_size, 'md5': md5_bytes(out.read_bytes()),
            'sig': sigs[0] if sigs else ''}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default=str(DEFAULT_BASE))
    ap.add_argument('--update-res', default=str(DEFAULT_RES))
    ap.add_argument('--out', default=str(REPO / 'build' / 'release' / 'hardtime-v0.1-lan.apk'))
    ap.add_argument('--work', default=str(DEFAULT_WORK))
    ap.add_argument('--server', default='192.168.1.36:9100&tok&xgame&1')
    ap.add_argument('--cdn', default='http://192.168.1.36:9100/')
    ap.add_argument('--ks', default=str(REPO / 'build' / 'debug.keystore'))
    ap.add_argument('--ks-alias', default='hardtime')
    ap.add_argument('--ks-pass', default='android')
    ap.add_argument('--key-pass', default='android')
    ap.add_argument('--account', default='v01', help='无 lastAccount 时自动填入的 accId')
    ap.add_argument('--no-auto-enter', action='store_true', help='不自动点登录/不自动选首个角色')
    ap.add_argument('--debug-items', action='store_true', help='客户端背包/装备槽打点（只用于排查）')
    ap.add_argument('--no-login-ui', action='store_true',
                    help='不打 Batch 16A 的注册/密码登录界面（退回官方 loginTest 原样）')
    ap.add_argument('--api-base', default='',
                    help='账号接口根（默认取 --cdn 去掉尾斜杠，即 http://<server>:<port>）')
    ap.add_argument('--no-sign', action='store_true')
    ap.add_argument('--skip-hotfix-check', action='store_true')
    a = ap.parse_args()

    base = Path(a.base)
    res_dir = Path(a.update_res)
    out = Path(a.out)
    work = Path(a.work)
    cdn = a.cdn if a.cdn.endswith('/') else a.cdn + '/'
    if not base.is_file():
        raise SystemExit('[FAIL] 基础 APK 不存在：%s' % base)
    if not res_dir.is_dir():
        raise SystemExit('[FAIL] update_res 不存在：%s' % res_dir)
    work.mkdir(parents=True, exist_ok=True)
    hotfix_dir = work / 'hotfix'

    cmd = [sys.executable, str(REPO / 'tools' / 'realdevice' / 'build-private-hotfix.py'),
           '--src-dir', str(res_dir), '--out-dir', str(hotfix_dir),
           '--cdn', cdn, '--server', a.server]
    if a.skip_hotfix_check:
        cmd.append('--skip-check')
    subprocess.run(cmd, check=True)
    # Batch 16A：api_base 默认取 --cdn（客户端 HTTP 接口与游戏/资源同一个端口 9100）。
    api_base = a.api_base or cdn.rstrip('/')
    apply_extra(hotfix_dir, a.account, not a.no_auto_enter, a.debug_items,
                login_ui=not a.no_login_ui, api_base=api_base)

    unsigned = work / (out.stem + '-unsigned.apk')
    added = build_unsigned(base, res_dir, hotfix_dir, unsigned)
    print('[ZIP] base=%s + update_res=%d files -> %s (%.1f MB)' % (
        base.name, added, unsigned.name, unsigned.stat().st_size / 1e6))

    if a.no_sign:
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(unsigned, out)
    else:
        sign(unsigned, out, Path(a.ks), a.ks_alias, a.ks_pass, a.key_pass, JAVA)

    info = verify(out, res_dir, hotfix_dir)
    info.update({'server': a.server, 'cdn': cdn, 'base': str(base), 'out': str(out),
                 'account': a.account, 'auto_enter': not a.no_auto_enter})
    out.with_suffix('.json').write_text(json.dumps(info, ensure_ascii=False, indent=2) + chr(10), encoding='utf-8')
    print('APK_OK path=%s size=%d md5=%s update_res=%d server=%s cdn=%s' % (
        info['out'], info['size'], info['md5'], info['update_res_files'], a.server, cdn))
    return 0


if __name__ == '__main__':
    sys.exit(main())
