# 逆向基线：客户端产物版本链与补丁台账（第 244 轮）

> 目的：把「服务端复现所依赖的那份客户端产物」固定成可复核的基线——哪个包、哪个 hash、哪个版本、被本地改过哪 9 处。
> 这份文档之前是**空白**：全仓 `docs/` grep `xxtea|jsc|apktool|il2cpp` 0 命中，`docs/architecture-and-method.md` 只写了「从客户端逆向产物出发」的结果（模块数、协议数），没写这些产物从哪来。
> 本轮只读采集，未改客户端/服务端任何代码。

## 一、输入清单（含 hash，唯一标识）

| 路径 | 大小 | sha256（前 16） | 性质 |
| --- | --- | --- | --- |
| `build/signed/yxmxt-local-aligned-signed.apk` | 64,514,990 B | `033251f0d9cc2310` | 本地补丁版安装包（对齐+签名后） |
| `build/yxmxt-local.apk` | 62 MB 级 | `71c6b9f18f9f11b5` | 打包中间产物（未签名） |
| `input/yxmxt-base.apk` | 64,527,274 B | `396883d34043f335` | 官方基础包（未打本地补丁） |
| `input/script-index.js` | 3,346,243 B | `e604bdd1c6a38dec` | **官方** `assets/assets/script/index.js` 抽出副本（打补丁前） |
| `assets/assets/script/index.js`（在 APK 内） | 3,346,915 B | `13e9c35701aa366e` | **本地补丁后**的同一文件 |
| `backups/cache-20261114-after/update_res/assets/script/index.js` | 9,827,756 B | `5d653f1784ff5b15` | 热更后 bundle（1.0.482） |
| `backups/cache-20261114-after/update_res/project.manifest` | — | — | 热更清单：version `1.0.482`，2049 assets |
| `captures/*.jsonl` | 677 文件 / 4.7 GB | — | 真机流量（含 hex + 已解 data） |

补丁前后差异 = **9 个模块、9 行**（`git diff --no-index` 静态：`9 insertions(+), 9 deletions(-)`），字节差 672 B，与两份文件 3,346,915 − 3,346,243 完全吻合。

## 二、版本链（谁是谁的后来）

```
官方基础包 input/yxmxt-base.apk (64.5MB)
  └ assets/assets/script/index.js  ← 591 个 System.register 模块（初始构建）
        │ 抽成 input/script-index.js（官方原样，sha e604bdd1…）
        │ 打 9 处本地补丁 → build/…-signed.apk 内 bundle（sha 13e9c357…）
        ▼
真机首装（MuMu 192.168.1.221，包 com.yxmxt.hardtime.tt）
        │ 官方热更：project.manifest version=1.0.482
        │ packageUrl https://bsy2.highgame.com.cn/azeroth/11091058/
        ▼
backups/cache-20261114-after/update_res/ (266MB, 2020 文件)
  └ assets/script/index.js  ← 1423 个模块（sha 5d653f17…）
        │ 逐模块切分（无损）
        ▼
client-hot/ 1423 个文件  ← 服务端复现的唯一当前依据
```

对照物：`client-js/` 591 个文件 = **初始包**（即补丁前后那份 591 模块 bundle 的切分，不带补丁）。

关键点：**热更包才是当前客户端**。APK 内置的 591 模块只是 1.0.x 初始构建，热更后客户端的 1423 个模块里只有 565 个与初始包同名（26 个被删除、458 个被修改、107 个未变），新增 858 个。`docs/architecture-and-method.md:16` 那句「1,418 个 TypeScript 模块（client-hot/）」在数字和性质上都要修正，见第五节。

## 三、本地 12 处补丁台账（服务端联调必需，否则复现不出真机行为）

| # | 模块 | 改动（摘要） | 作用 |
| --- | --- | --- | --- |
| 1 | `CangManager.ts` | 两处补 `\|\|{status:0}` | 服务端未回包时避免 `undefined.status` 解引用 |
| 2 | `DownLoadManager.ts` | 新增 `_rb="https://bsy2.highgame.com.cn/azeroth_res/"`，资源基址改用 `_rb` | 热更资源走官方 CDN |
| 3 | `GuideManager.ts` | 入口插 `if(!globalThis.__HT_GUIDE)return;` | 关掉强制新手引导（真机自动化前提） |
| 4 | `LoginTest.ts` | `setTimeout` 里账号兜底成 `"test1"` 并 `[PATCH] auto-enter` 自动进服 | 无人值守登录 |
| 5 | `MainQuickCellUI.ts` | 600ms 后 `closeDlg(NewSkillDlg)` | 抑制技能弹窗抢焦点 |
| 6 | `MaoXianManger.ts` | 加 `null==t?void 0:` 可选链 | 空数据兜底 |
| 7 | `NativeLogin.ts` | 去掉 `C.init()&&` 前置、直接 `_.enterScene(p.loginTest)` | 跳过 SDK 初始化进场景（本地无聚合 SDK） |
| 8 | `PlatformManager.ts` | `_isLocalTest=!0, isMobileGame=!0, ip="192.168.1.36:9100", cdnUrl="https://cdn.highgame.com.cn/azeroth_res/"` | **指向本地服务端 9100**，这是本地联调的总开关 |
| 9 | `SocketManager.ts` | dispatch 包 try/catch，打 `[PAT]dispatch` / `[PAT]stack` | 收发异常诊断（真机日志里 `[PAT]` 前缀即此） |
| 10 | `HuanhuaManager.ts` | `_init` 里 `a.place.length` → `(a.place||[]).length` | `place=0` 的整件幻化行（H1000014/H1000023）不再抛 `Cannot read properties of null (reading 'length')`；该异常在进游戏红点刷新时触发，表现为 `dispatch 696` 报错 |
| 11 | `HuanhuaManager.ts` | `initHuanhuaInfos` 里 `n.place.length` → `(n.place||[]).length` | 同上（CanUnlock 分支） |
| 12 | `HuanhuaManager.ts` | `initHuanhuaInfos` 里 `n.tempIds.length` → `(n.tempIds||[]).length` | 同上（tempIds 分支） |

> 10-12 三条是 2026-11-22 真机取证加的：客户端运行时配置（CDN `config.031aa.json` → `config/<hash>.bin` 明文 ZIP）里的 `HuanhuaData.txt` 与服务端 `server/data/config/HuanhuaData.txt` 完全一致，`place`/`tempIds` 为空的整件幻化行是**官方数据既有形态**，旧客户端代码没兜底 ⇒ 修在客户端，不动服务端语义（`hhRowState` 保持 `hhOwns ? 2 : 0`）。

> 复现命令（逐条对比，不必重打包）：
> ```
> git diff --no-index input/script-index.js <(python3 -c "import zipfile,sys;sys.stdout.write(zipfile.ZipFile('build/signed/yxmxt-local-aligned-signed.apk').read('assets/assets/script/index.js').decode())")
> ```
> 注意：12 条补丁都在 `chunks:///_virtual/<Module>.ts` 的**模块边界行**上，整行为一个模块，`cmp -l` 会因偏移把后续全部字节判成不同（实测 2,972,614 字节「不同」），必须按模块切分后再比。

## 四、热更链路的证据

- `assets/main.js`（APK 内，2,198 B）：读 `localStorage.HotUpdateSearchPaths` → `jsb.fileUtils.setSearchPaths(paths)` → 用 `_temp/project.manifest.temp` 做热更，即标准的 Creator 热更流程。
- `backups/cache-20261114-after/update_res/project.manifest`：`{"version":"1.0.482","packageUrl":"https://bsy2.highgame.com.cn/azeroth/11091058/","updating":true,"assets":{…2049 项…}}`。
- `backups/cache-20261114/MANIFEST.md`（11-14 18:47 的 before 快照）结论「缓存里没有热更脚本，JS 全在 APK 内」**在 after 快照上已不成立**——after 里 `update_res/assets/script/index.js` 有 9.8 MB、1423 模块。这条旧结论已被本轮实测推翻。

## 五、口径纠偏（本轮实测 vs 既有文档）

| 既有说法 | 实测 | 依据 |
| --- | --- | --- |
| `client-hot/` 有「1,418 个 TypeScript 模块」 | **1,423 个模块**（1418 个写 `.ts`、5 个写 `.js`，因为模块名含 `=`/`&`）；且**不是 TypeScript 源码**，是 minified `System.register` 文本按模块切分后加的后缀 | `client-hot/_index.json` 的 `module_count:1423`；`head -c 200 client-hot/AIManager.ts` 直接看到 `System.register("chunks:///_virtual/AIManager.ts",…)` |
| `client-js/` 是「592 个 ts」 | **591 个模块文件**（588 `.ts` + 3 `.js`）+ 1 个 `_index.json`；同样不是 TS 源码 | 文件数实测，模块名集合与 bundle 逐一对应（见 `docs/refs/verify-scripts.md`） |
| `docs/architecture-and-method.md:16` 把 client-hot 当作「唯一可信的服务端需求说明书」 | 结论仍成立，但要加限定：它是 **1.0.482 热更包**的切分，不是「TS 源码」，也不能反推类型签名 | 同上 |
| APK 内脚本与 `input/script-index.js` 相同 | 差 **12 处本地补丁**（见第三节） | `git diff --no-index` 静态 |

## 六、敏感项处置

`assets/common.properties`（APK 内，727 B）含 `game_secret`、`yinli_token` 两个密钥字段与 `wx_app_id`、`game_id=1077`、`game_channelid=99918` 等渠道参数。按全局约定 **本文档不复述其值**；如需外发，先按 `AGENTS.md` A1 口径掩码。

## 七、诚实边界

- APK 的 `versionName` 未取到（`AndroidManifest.xml` 是二进制 XML，容器内无 aapt/androguard），基线用 **sha256** 而不是版本号标识；如需版本号，真机 `adb shell dumpsys package com.yxmxt.hardtime.tt | grep versionName` 可取。
- `input/script-index.js` 与 APK 内 bundle 的差异方向（12 处补丁）由 `build.sh` 推定为「先抽官方包→打补丁→重打包」，未逐行核对 `tools/build-hotpatch.py` 的注入点；但 9 处补丁内容与 `docs/real-device-acceptance.md` 描述的本地联调手段一致，定性可信。
- `backups/cache-20261114-after` 缺 `MANIFEST.md`（before 有），是 after 快照没有补文档，本轮未补采。

## 八、复现命令汇总

```bash
# 1) 输入 hash
sha256sum build/signed/yxmxt-local-aligned-signed.apk input/yxmxt-base.apk input/script-index.js

# 2) APK 内 bundle vs 官方抽出副本（应按模块切分后比，见第四节）
python3 - <<'PY'
import zipfile
open('/workspace/.tmp/apk-script.js','wb').write(zipfile.ZipFile('build/signed/yxmxt-local-aligned-signed.apk').read('assets/assets/script/index.js'))
PY
git diff --no-index --stat input/script-index.js /workspace/.tmp/apk-script.js

# 3) 热更版本与本机模块数
python3 -c "import json;d=json.load(open('backups/cache-20261114-after/update_res/project.manifest'));print(d['version'],d['packageUrl'],len(d['assets']))"
python3 -c "import json;d=json.load(open('client-hot/_index.json'));print(d['module_count'],d['source'])"
```
