# Cocos Creator 3.8 构建产物格式（本项目实测版）

> 用途：不依赖任何外部工具，凭本文档就能从 APK/热更包里定位脚本、资源、配置和版本。
> 依据：`build/signed/yxmxt-local-aligned-signed.apk`（`assets/src/settings.json` 内 `"CocosEngine":"3.8.4"`）与热更包 `backups/cache-20261114-after/update_res/`（1.0.482）。
> 所有数字均为本轮实测；复现命令见文末。

## 一、顶层结构

```
APK
├── assets/
│   ├── src/                       ← 引擎与引导（3.x 才有，2.x 是 src/project.js）
│   │   ├── settings.json          ← 引擎/平台/包体清单，含 CocosEngine 版本
│   │   ├── import-map.json        ← 裸导入映射（37 B，只有一条）
│   │   ├── system.bundle.js       ← SystemJS 运行时
│   │   ├── cocos-js/cc.js         ← 引擎本体（1.27 MB）
│   │   └── chunks/bundle.js       ← 首屏分块（30 KB）
│   ├── application.js             ← 平台适配层入口（1.4 KB）
│   ├── main.js                    ← 热更入口（2.2 KB）
│   ├── jsb-adapter/               ← web-adapter.js(173 KB) / engine-adapter.js(166 KB)
│   ├── common.properties          ← 渠道/SDK 参数（含密钥字段，勿外发）
│   └── assets/                    ← 资源包（bundle）根
│       ├── internal/  (3 文件)     ← 引擎内置资源
│       ├── main/      (20 文件)    ← 首场景包
│       ├── resources/ (771 文件)   ← 主资源包
│       ├── BundleImages/(18 文件)  ← 图片包
│       └── script/    (2 文件)     ← 脚本包：index.js + cc.config.json
└── lib/arm64-v8a/libcocos.so      ← 引擎 native 层（本项目未触碰）
```

`settings.json` 关键字段（实测）：`CocosEngine:"3.8.4"`、`engine.platform:"android"`、`engine.debug:false`、`engine.customLayers`（`scene`/`thing`/`head` 三层，位 0/1/2）、`assets.preloadBundles:[{bundle:"resources"},{bundle:"main"}]`、`assets.remoteBundles:[]`（**空的**：热更走 `main.js` 的 manifest 流程，不走 remoteBundles）。

## 二、bundle 结构

每个 bundle 目录固定三件套：`cc.config.json` + `index.js` + `import/` +（可选）`native/`。

`cc.config.json`（以 `script` 包为例，263 B 全量）：

```json
{"importBase":"import","nativeBase":"native","name":"script","deps":[],"uuids":[],
 "paths":{},"scenes":{},"packs":{},"versions":{"import":[],"native":[]},
 "redirect":[],"debug":false,"extensionMap":{},"hasPreloadScript":true,
 "dependencyRelationships":{},"types":[]}
```

字段含义（实测推断，标注处为未追证）：

| 字段 | 作用 | 本项目观察 |
| --- | --- | --- |
| `name` | bundle 名 | `main`/`resources`/`BundleImages`/`internal`/`script` |
| `deps` | 依赖 bundle | `main.deps=["resources"]` |
| `uuids` | 本包资源键清单 | `main` 里同时出现 **22 位压缩 uuid**（`02MpXvfspIhJYIZOEJKvvp`）与 **9 位短 id**（`0ed71263a`）两种表示 |
| `paths` / `scenes` | 逻辑路径与场景入口 | `script` 包为空（纯脚本包） |
| `hasPreloadScript` | 是否含预加载脚本 | 仅 `script` 为 true |
| `types` | 资源类型表 | 除 `script` 外非空 |
| `packs` | **多资源合包**：包键 → 成员在 `uuids` 中的下标数组 | 实测存在：`internal` 的 `0ca60d3e4`=[1..18]、`resources` 164 个包、`main` 2 个、`BundleImages` 1 个；成员资源**没有独立 json 文件**，只能从包文件里解 |
| `redirect` | 扁平对 `[uuids 表下标, deps 数组下标, …]`：该 uuid 的真实内容在**别的 bundle**，本包只留一个空壳 | 实测非空：`main` 106 项、`BundleImages` 534 项（APK）/ 933 对（热更）、`resources`/`internal` 为 0。本项目 1054 行「声明了但本包无文件」**全部**是这种跨包 redirect（1033→resources、21→main），不是丢文件；运行时引擎报 `Please load bundle <name> first` 提示先加载目标包 |
| `versions` / `extensionMap` / `types` / `scenes` | 增量版本、扩展名映射、类型表、场景表 | `versions` 恒 2 项；`types` 2~11 项；`scenes` 仅 `main` 有 7 项 |

## 三、资源文件：两种格式并存

### 3.1 打包数组格式（PackedJson，多数 `import/<xx>/<uuid>.json`）

结构：`[版本号, 依赖 uuid 表, 字符串表, 类定义表, …按类展开的实例数据…]`

SpriteFrame 实例（746 B，`deb330b5-…@f9941.json`）：

```json
[1,["deszC1g25M9pKP5WcWcvFS@6c48a"],["_textureSource"],["cc.SpriteFrame"],0,
 [{"name":"springFestival","rect":{"x":1,"y":1,"width":1129,"height":1019},…}]]
```

场景实例（`9e28af1d-…json`）的类定义表形如
`[["cc.Sprite",["_sizeMode","_isTrimmedMode","node","_spriteFrame"],1,1,6],["cc.Node",[…],1,1,9],["cc.SceneAsset",["_name"],2],["cc.Scene",["_name","autoReleaseAssets","_children","_prefab","_globals"],1,2,4,4],…]`。

图像源（72 B 最小样例）：`[1,0,0,["cc.ImageAsset"],0,[{"fmt":"0","w":0,"h":0},-1],[0],0,[],[],[]]`。

### 3.2 普通 JSON（图集型 pack）

`BundleImages/import/01/01e2d95ed.json`（248 B）：

```json
{"type":"cc.Texture2D","data":[["2,2,2,2,0,0",["0fzC9SRIVAiJMAj2QQU2JQ"]],…]}
```

即「纹理 → [裁剪参数, 子资源 uuid 列表]」，用于 BundleImages 这类图集包；此文件正是 pack `01e2d95ed`（成员 5 个，见 3.3），所以**pack 文件两种格式都可能出现**。

### 3.3 合包文件（packs）

`cc.config.json` 的 `packs` 把多个资源塞进**一个** `import/<xx>/<包键>.json`，成员资源本身没有独立文件。

`internal/import/0c/0ca60d3e4.json`（158 KB，`packs:{"0ca60d3e4":[1..18]}`）结构：

```
[1, [5 个依赖 uuid], ["_effectAsset"], [类型表…],
 [[1,0,1,2,3,5],[0,0,1,2,4],[0,0,3,1,2,5],…],   ← 逐实例：[类索引, 字段值…]
 […每个实例的数据…]]
```

即：类型表之后是**实例数组**，每个实例首元素是类型表下标；`packs` 的成员下标（对应 `uuids` 顺序）与实例顺序一一对应。

## 四、资源键的三种表示

| 形态 | 样例 | 出现位置 |
| --- | --- | --- |
| 完整 uuid（36 位） | `de9607a8-a763-450e-833a-20d524daa0de` | `import/<前2位>/` 目录与文件名（有独立文件的资源） |
| 压缩 uuid（22 位 base64） | `02MpXvfspIhJYIZOEJKvvp`、`d3CCvCAZ1GhYlJbnkYtQBn@f9941` | `cc.config.json` 的 `uuids`、PackedJson 的 `deps` 表 |
| 短 id（9~10 位） | `0fcac3a3d`、`01e2d95ed` | **pack 包键**（`packs` 的 key）与 pack 文件名 |

子资源用 `@` 后缀：`<父键>@f9941`（SpriteFrame）、`@6c48a`（Texture2D）、`@45885`/`@46320` 等（其它子类型）。**同一个父资源可挂多个子资源，落盘为多个文件**，因此「文件总数 ≠ 资源数」（本项目 9204 行映射里 7633 行有实体文件、1054 行是 redirect 空壳、517 个 pack 覆盖 8199 个成员，见 `asset-map.md`）。

**踩坑（必读）**：直接对资源 JSON 正则抽 22 字符 token 会大量命中节点 `_id`/PrefabInfo id（同为 22 字符、解码后也像合法 uuid），本项目 naive 扫描曾得出 87,655 个「缺失引用」，其中 52,927 个来自 `main/deafa2bf-…json` 一类场景文件，**全部是伪阳性**。正确口径只有 build 数组第 2 元素 `deps`。

## 五、脚本包形态（与 2.x 的根本差异）

`script/index.js`（3.35 MB / 热更 9.83 MB）是 **SystemJS 单文件 bundle**：

```js
System.register("chunks:///_virtual/<Module>.ts",["./dep.ts","cc"],(function(t){…
  t.cclegacy._RF.push({},"<8位压缩uuid>","<Module>",void 0);
…}));
```

- 模块边界 = `System.register("chunks:///_virtual/` 字面量，**一行一模块**；
- 明文，未加密（无 JSC、无 XXTEA）；
- 模块体内 `_RF.push` 的第二个参数是 8 位压缩 uuid，可与资源层交叉定位；
- 2.x 是 browserify 的 `project.js`（需 AST/browserify 切片、JSC 需 XXTEA 解密），3.x 是 SystemJS 明文——**这是本项目「不需要 cc-reverse 的解密链路」的根因**。

## 六、热更链路

```
main.js
  └ localStorage.HotUpdateSearchPaths → jsb.fileUtils.setSearchPaths(paths)
      └ <storage>/_temp/project.manifest.temp 与远端 manifest 比对
          └ 下载差异资源到 update_res/
              └ assets/script/index.js（脚本热更）+ assets/<bundle>/…
```

实测：`update_res/project.manifest` = `{"version":"1.0.482","packageUrl":"https://bsy2.highgame.com.cn/azeroth/11091058/","updating":true,"assets":{…2049 项…}}`，`update_res/` 共 2,020 文件 / 230 MB（`assets/` 228 MB + `src/` 1.6 MB）。

**推论（证据不足处已标注）**：manifest 的 `assets` 是「相对路径 → md5 + size」的清单，可用于判断本机热更是否完整；本轮未逐项校验 md5。

## 七、与 Cocos 2.x 的差异（选型参考）

| 维度 | 2.x | 3.8（本项目） |
| --- | --- | --- |
| 脚本入口 | `src/project.js`（browserify） | `src/application.js` + `script/index.js`（SystemJS） |
| 脚本加密 | 常见 `.jsc` + XXTEA | 明文（本项目） |
| 资源索引 | `settings.js` 的 `packedAssets` | `cc.config.json` + `import/<2>/<key>.json` |
| 资源序列化 | 纯 JSON | PackedJson 数组（共享字符串表/类定义表） |
| 场景/预制体还原 | cc-reverse 的 2.x 分支 | 需解 PackedJson（cc-reverse 3.x 分支覆盖） |
| 热更 | `project.manifest` | 同（3.x 沿用） |

## 八、复现命令

```bash
# 版本与包体清单
python3 - <<'PY'
import zipfile,json
z=zipfile.ZipFile('build/signed/yxmxt-local-aligned-signed.apk')
s=json.loads(z.read('assets/src/settings.json'))
print(s['CocosEngine'], s['engine']['platform'], s['assets']['preloadBundles'], s['assets']['remoteBundles'])
PY

# bundle 清单与文件数
python3 - <<'PY'
import zipfile,collections
z=zipfile.ZipFile('build/signed/yxmxt-local-aligned-signed.apk')
c=collections.Counter('/'.join(n.split('/')[:3]) for n in z.namelist() if n.startswith('assets/assets/'))
print(c.most_common())
PY

# 热更版本
python3 -c "import json;d=json.load(open('backups/cache-20261114-after/update_res/project.manifest'));print(d['version'],len(d['assets']))"
```

## 九、诚实边界

- `versions`/`extensionMap`/`types`/`scenes` 的精确语义（尤其 `types` 的类型表如何被运行时消费）**未追证**；`redirect` 的「键=uuids 下标、值=deps 下标」已按 1054 行实测归类验证，但**运行时行为**只依据引擎报错文案推断，未真机取证。
- PackedJson 的完整 schema（版本号 1 的字段顺序、类定义的 `1,1,6` 这类标志位含义）未逆向，只做到「能读出 name/rect/uuid 引用」的程度；完整的场景还原需 cc-reverse 的 3.x 分支或自写解码器。
- 「三种资源键表示」的分工已实测确认（完整 uuid = 有独立文件的资源；22 位 = `uuids`/`deps` 表内引用；短 id = pack 包键），但**未证明**短 id 是由 uuid 派生（可能是构建期按包分配的序号）。
- 热更 manifest（2049 条）与磁盘（2015 文件）的差额已逐条解释（30 条未变仍留 APK + `src/` 3 + `application.js` 1），但 **md5 未逐项校验**，「本机热更与 manifest 完全一致」仍是按文件数推断。
