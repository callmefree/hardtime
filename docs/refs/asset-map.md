# 资源层还原与缺口审计（P3，第 244 轮）

> 目的：证明「APK 内旧包 + 热更 1.0.482 新包」合起来是**闭合资源图**——没有丢贴图/预制体/场景，也没有我们没发现的资源类别。
> 输入：`build/signed/yxmxt-local-aligned-signed.apk`（APK 侧 5 个 bundle）+ `backups/cache-20261114-after/update_res/`（热更侧 4 个 bundle）。
> 产物：`/workspace/.tmp/hardtime-re/p3/uuid-map.tsv`（9204 行主表）、`bundle-diff.json`、`stats.json`、`SUMMARY.md`；脚本 `build_map.py`/`merge.py`/`gap_graph.py`/`gap.py`/`gap_graph.py`。仓库未改动。

## 一、结论

1. **映射表 9204 行 / 7609 个 distinct uuid**：7633 行有实体文件，**1054 行是跨 bundle `redirect` 空壳**，517 个 pack 文件覆盖 8199 个成员。
2. **缺口为 0**：`cc.config` 的 `deps` 共 19,794 条引用 / 4,425 个 distinct，悬空 **0**；「声明了但两包都找不到内容」**0**（孤儿 0）。
3. 代码层**零** uuid 字面量（client-js 591、client-hot 1423、APK `script/index.js` 3.35 MB、热更 `script/index.js` 9.7 MB 全 0 命中）；19 个 uuid 只出现在 `assets/src/settings.json`，其中 **18/18** 命中 APK `internal` bundle 的 `engine.builtinAssets`，第 19 个 `physics.defaultMaterial` 在 `main`。
4. 热更相对 APK 是**整包换代**并**新增 `bmfont` bundle**；`internal` 只在 APK（引擎内置包不进热更）。
5. **两包内零音频资源**（`native/` 只有 png/jpg/ttf/bin/manifest）。

## 二、资源类型分布（9204 行）

| kind | 行数 | kind | 行数 |
| --- | --- | --- | --- |
| cc.SpriteFrame | 5,667 | cc.SceneAsset | 9 |
| cc.Prefab | 987 | cc.JsonAsset | 4 |
| cc.ImageAsset | 902 | cc.TTFFont | 3 |
| cc.Texture2D | 902 | cc.Asset | 2 |
| cc.SpriteAtlas | 131 | cc.PhysicsMaterial | 1 |
| cc.SpriteFrame(sub) | 23 | cc.RenderPipeline | 1 |
| cc.BitmapFont | 16 | cc.BufferAsset | 1 |
| cc.Material | 14 | cc.TextAsset | 1 |
| cc.EffectAsset | 10 | unknown | 13 |

`unknown` 13 行 = 未能从 PackedJson 类定义表识别类型的资源（多为 pack 内的匿名实例），**不影响缺口结论**（它们在表内且能找到内容）。

## 三、「无文件」1054 行逐条归类

| 来源 | 行数 | 归类 |
| --- | --- | --- |
| BundleImages | 945 | `redirect`→resources 924 / →main 21 |
| main | 76 | `redirect`→resources 76 |
| bmfont | 33 | `redirect`（全部 33 个 uuid 都是 redirect） |
| resources | 0 | — |
| **合计** | **1,054** | redirect→resources 1,033 / →main 21 / **无法解析 0** |

`redirect` 结构（实测）：扁平数组 `[uuids 表下标, deps 数组下标, …]`，含义是「该 uuid 的真实内容在另一个 bundle，本包只留空壳」。因此**不能用「本包有没有同名文件」判断资源缺失**——这是本项目早期最容易踩的坑（见 §六）。

## 四、bundle 换代对账（APK → 热更 1.0.482）

| bundle | uuids | paths | packs | 文件 | 备注 |
| --- | --- | --- | --- | --- | --- |
| resources | 2,832 → 7,726 | 2,344 → 6,326 | 164 → 400 | 771 → 1,872 | 353 个同名文件里 **303 内容变更** |
| BundleImages | 283 → 1,057 | 282 → 1,056 | 1 → 1 | — | redirect 对 267 → 933 |
| main | 74 → 103 | 9 → 11 | 2 → 4 | — | 场景 7 → 9 |
| internal | 19 | 18 | 1 | — | **仅 APK**，热更不含 |
| bmfont | — → 33 | — → 33 | 0 | — | **热更新增**，33 个全 redirect |
| script | 0 | 0 | 0 | 1 | `index.js` 3.35 MB → 9.83 MB |

两侧 `deps`/`versions` 字段结构相同，说明 bundle 组织方式未变、只是内容换代。

## 五、manifest 与磁盘的差额（2049 vs 2015）

`update_res/project.manifest` 列 2,049 条资源，磁盘只有 2,015 个文件，差 34：

- **30 条**：`md5` 未变 → 热更不重下，仍用 APK 内的同路径文件（已逐条确认 APK 内存在）；
- **3 条**：`src/` 下文件（引擎侧，非 assets）；
- **1 条**：`application.js`。

按 bundle 严丝合缝：resources 1,902 = 1,872+30、BundleImages 116、main 24、bmfont 2、script 1。→ **热更包没有缺文件**。

## 六、踩坑记录（避免重犯）

1. **22 字符 token ≠ uuid 引用**：节点 `_id`/PrefabInfo id 同为 22 字符、解码后也像合法 uuid。naive 正则会得出 87,655 个「缺失」，其中 52,927 个来自 `main/deafa2bf-…json` 一类场景文件，**全部伪阳性**。唯一正确口径是 PackedJson 第 2 元素 `deps`（`files_scanned=2124 / with_deps=1490 / dep_refs=19794 / missing=0`）。
2. **按文件名统计子资源会误判**：`@xxxxx` 子资源与 pack 成员都没有独立文件，按文件名会得出 6,269 个「无文件」，纯口径错误。
3. **去重顺序会造假缺口**：按 `(bundle,uuid)`「热更优先」去重会吞掉 APK 里有文件的行，凭空造出 104 个孤儿；正确做法是「优先保留有内容的行」，修正后归 0。**任何缺口结论都必须按「有内容的行」去重。**
4. **代码引用要区分资源路径与其它字符串**：37 条 `resources.load` 风格引用里，34 条命中 `paths`；余 3 条 `effect/siwangdonghua`（`Animation.play()` 片段名）、`config/config`（`downLoad(...,{ext:".bin"})` 远端下载）、`config/get`（gravityengine HTTP 接口）都不是资源路径 ⇒ 实际 **34/34 全中**。

## 七、复现命令

```bash
cd /workspace/.tmp/hardtime-re/p3
python3 build_map.py      # 解析两侧 cc.config + PackedJson → raw_scan.json
python3 merge.py          # → uuid-map.tsv / stats.json
python3 gap_graph.py      # deps 闭合性（missing=0）
python3 gap.py            # 代码 uuid 字面量 + settings.json 归属
python3 diff_bundles.py   # bundle 换代与 md5 变更
```

## 八、诚实边界

- `internal` 不进热更包是按「引擎内置 bundle」常规行为解释，**未逐条真机验证**。
- 1054 行 redirect 空壳的**运行时**行为只按引擎报错文案（`Please load bundle <name> first`）推断，未真机取证。
- **APK 版本号未知**：`AndroidManifest.xml` 是二进制 XML 未解出 `versionName`，APK 内也无 `project.manifest`；「APK 包 = 旧版整包」是自洽性推断，不是版本号证据。
- md5 只用于「是否变更」的判定（303 个），**未与远端 CDN 上的同版本文件比对**。
