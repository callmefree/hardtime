# M1 交付：热更自动化构建流（2026-11-15）

> 状态：**✅ 已实现并跑通**。用户 (m02589) 已正式授权 M1–M4 全量自主推进，解除「等确认后再动」冻结；本轮按授权从 M1 开工。本轮 **只构建、绝不 push / 冷启动 / 写设备**（零设备操作）。

## 1. 交付清单

| 产物 | 路径 | 说明 |
|---|---|---|
| 七步流水线 | `tools/build-hotpatch.py` | 纯标准库；load / apply_patch / node --check / 字节级 manifest 窗口替换 / emit / 幂等两连跑 / no_cdn_assert |
| 补丁集 | `tools/hotpatch-patches.json` | schema 1；首版最小集 2 条：引导补丁 6 重写 + 双通道执行标记 |
| 可复核报告 | 构建产物 `build-report.json` | 每步状态、每补丁 delta、manifest 条目 diff、常量、no_cdn 断言 |
| 本清单 | `docs/hotpatch-build-m1.md` | 结论、常量、防呆、复现、诚实边界 |

## 2. 首版最小补丁集（用户已拍板）

| id | mode | 定位 | 作用 |
|---|---|---|---|
| `guide-6-rewrite` | replace | 热更包 `showGuideView(e,t=!0,i=null){const s=c.getData(v.GuideData2,e);` 唯一命中 | 方法入口注入 `if(!globalThis.__HT_GUIDE)return;`，默认关闭引导遮罩；`expect` 断言 `showGuideView("zhiyinfirstboss")` 字面量命中 1 次以确认是新 1423 模块包；`absent` 断言旧 repack.py 的 `GUIDE_ANCHOR` 不在包内 |
| `dual-channel-marker` | append | 文件末尾（必须最后一条） | 273B 顶层立即执行尾部，与第 3 项真机 PASS 归档 `docs/evidence/hotpatch-20261114/patch/index.js` 的尾部字节完全一致；`console.log`(Cocos JS) + `jsb.reflection`(android.util.Log) 双通道，共有子串 `patched index.js loaded OK` |

旧 `tools/repack.py` 的 `GUIDE_ANCHOR`（`showGuideView(e,t=!0){const i=c.getData(v.GuideData2,e);`）在新热更包命中 **0 次**已复核；新包方法签名多了第三参数 `i=null`、局部变量由 `i` 改名 `s`。故本补丁集按新代码重写，而非迁移旧锚点。

## 3. 关键常量（本轮构建产物）

| 项 | 官方基线 | M1 构建产物 |
|---|---|---|
| `assets/script/index.js` | 9827756 B / `6ade9a4b07f993932999ed00fe6f1d85` | **9828062 B** / `8c2fca73ec0d594e341da5944998a3de` |
| `project.manifest` | 409063 B / `3c6fa5c0157ad8087b32d30f48538a6b` | 409063 B / `c8dfba5b752ac724e8017abbd8238905` |
| index.js 条目窗口 | `md5=6ade…` / `size=9827756` | `md5=8c2fca…` / `size=9828062`（仅此两处变化，`downloadState: 2` 不变） |

> 注：M1 产物 md5（`8c2fca…`）与第 3 项真机 PASS 归档的 `8e2878…` **不同**——因本轮在双通道标记之外**新增了引导补丁 6 重写**（+33 B），这是预期差异；双通道标记尾部 273B 与归档逐字节相同。两者互不覆盖，第 3 项取证归档保持原样。

## 4. 七步流水线与防呆

1. **load**：源 `index.js` / `project.manifest` 的 size+md5 必须等于官方基线，且 manifest 含 `1.0.482`；任何污染即 ABORT。
2. **apply_patch**：逐补丁做 `bytes.replace(anchor, replacement, 1)`；`replace` 类锚点命中数 ≠1 直接 ABORT；支持 `expect`（字面量命中数）与 `absent`（字面量必须不存在）断言；`append` 类必须是最后一条且 marker 子串不能已在数据中。
3. **node_check**：`body_new` 落临时文件跑 `node --check`（语法错只表现为黑屏，必须前置拦截）。
4. **rebuild_manifest**：只在 `assets/script/index.js` 条目窗口内替换 `md5`/`size` 两处，其余 2048 个 assets、`version`、`packageUrl`、`downloadState` 一字不动；用「反向替换回旧值 == 原始 manifest」证明窗口外字节 identical。
5. **emit**：写 `update_res/{assets/script/index.js, project.manifest}` + `build-report.json`；`--check-only` 只校验不落地。
6. **verify_idempotent**：同输入再内存构建一次，断言两次产物字节级一致（另由外层两连跑逐文件 `cmp` 复核）。
7. **no_cdn_assert**：`undo()` 逐步逆操作回到官方 bundle 并断言字节相等，证明官方主体未被意外改动；版本 / downloadState / 窗口外 manifest 均未变（不触发 CDN 重下载）。

## 5. 验收结果（全绿）

- 七步流水线 check-only 首跑：`VERDICT=BUILD_OK`，7 步全 OK。
- 全量构建两连跑：`index.js` / `project.manifest` / `build-report.json` 三者逐文件 `cmp` identical（幂等）。
- 独立字节级验证 18 项：`VERIFY_ALL_OK`（产物 md5/size、报告常量自洽、官方主体仅 guide 一处改动、旧锚点缺席 / 新锚点唯一、marker 双通道子串命中 2 次、`node --check`、manifest 窗口新 md5/size 与窗口外 identical）。
- 六项负向防呆 `NEGATIVE_GUARDS_OK 6/6`：锚点 0 次 / 锚点 11 次 / 基线 md5 污染 / append 非最后 / marker 重复 / `--check-only` 零落地，全部按预期 ABORT 或不写文件。
- 引导短路语义：`DEFAULT_SHORT_CIRCUIT=true`（默认 guard 生效、不进方法体）、`ENABLED_REACHES_BODY=true`（`__HT_GUIDE=true` 时正常执行）、`GUIDE_SEMANTICS_OK`。
- `python3 -m py_compile tools/build-hotpatch.py` OK；`node --check` 产物 OK。

## 6. 复现命令

```bash
cd /workspace/hardtime
python3 tools/build-hotpatch.py --check-only
python3 tools/build-hotpatch.py --out /workspace/.tmp/m1-build/update_res --emit-constants /workspace/.tmp/m1/constants.sh
cat /workspace/.tmp/m1-build/update_res/build-report.json
```

## 7. 与现有脚本的边界 / 诚实边界

- `tools/build-hotpatch.py` **只构建**；真机部署仍由 `tools/hotpatch-verify.sh`（deploy 层，含 DIRTY/回滚/判据）在**人工授权**后执行，本轮未调用。
- `tools/rebuild-hotpatch.py`（第 3 项专项取证）、`tools/repack.py`（APK 591 模块重打包）、`tools/hotpatch-preflight.sh`、`tools/hotpatch-verify-dryrun.sh` 全部保留，不混用、不改写。
- 首版补丁集只含用户拍板的「双通道标记 + 引导补丁 6 重写」最小集；`tools/repack.py` 其余 7 个补丁语义（initNative ip/cdrUrl、NativeLogin、LoginTest、dispatch、maoxian、cardsj、newskill、split 双基址等）按用户授权「后续进入 M2–M4 前后端联调时根据实际缺口自主补齐，直接迭代提交」，本轮**未迁移**，不伪称已全部迁移。
- M1 产物**尚未经真机加载验证**（第 3 项 PASS 证明的是只含双通道标记的旧补丁路线）；含引导重写的 M1 产物留待里程碑门禁的 `--keep` 部署时一并人工验收。（第 64 轮 M4 五补丁已含同类引导重写并真机加载 PASS，见 `docs/hotpatch-deploy-m4.md` 第 9 节；此为 M1 模块级历史边界留痕。）
- 官方私有掉落/刷怪/经验表不可得、多人世界未做等硬限制见 `docs/final-acceptance.md`，不因 M1 完成而销账。
