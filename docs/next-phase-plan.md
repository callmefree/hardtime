# 下一阶段执行方案（M1–M4，2026-11-15 已开工）

> 状态：**用户已确认开工（m02589，2026-11-15）**，按 M1 → M2 → M3 → M4 全量自主推进；中间子任务自主拆解排期、无需逐项请示。**M1 ✅ 84fd1a8 / M2 ✅ 738c504 / M3 ✅ 已交付**（`docs/hotpatch-build-m1.md` / `docs/config-fit-m2.md` / `docs/multiplayer-m3.md`），M4 重定向补丁集 已交付（离线全绿，见 `docs/hotpatch-deploy-m4.md`）。真机 `--keep` 人工双开验收门禁授权已到（m03102）；第 64 轮已起容器 9100 多人服 + relay 复核 + 双角色预置，并执行已授权部署 PASS·补丁已保留（见 `docs/hotpatch-deploy-m4.md` 与 `docs/evidence/hotpatch-m4-deploy-20261115/`），现停在用户人工双开验收。
> 权威总目标与人机验收分工见 `docs/final-acceptance.md` 的「总目标（正式锁定）」「人机验收分工」两节；阶段路线摘要见 `docs/HANDOVER-next.md`。
> 唯一暂停门禁：联机里程碑全部自动化探针绿灯后、须真机 `--keep` 供用户人工双开验收时，输出《人工验收清单》并申请设备写入+冷启动授权。

## 0. 起点事实（已取证，不重猜）

| 事实 | 值 | 来源 |
|---|---|---|
| APK 旧包 | 591 模块 / C2S 226 / S2C 303 | `client-js/`、`proto/msgmap.json` |
| 官方热更包 1.0.482 | 1423 模块 / C2S 727 / S2C 1064 | `client-hot/`、`proto/hot/msgmap.json`、`docs/hot-msgmap-diff.md` |
| 服务端现状 | handler 145 / C2S 实测 114 全实现 / S2C 已下发 118/303 / 38 探针 38-0 | `docs/p2-progress.md`、`docs/p2-regress.md` |
| 热更链路 | 真机 PASS（双通道标记命中、未被 CDN 覆盖、已回滚） | `docs/hotpatch-verify-result.md`、`docs/evidence/hotpatch-20261114/` |
| 补丁锚点 | `static initNative(){`、dispatch、`remote_data/`、`remote_res/` 仍在；引导补丁 6 锚点失效（新字面量 `showGuideView("zhiyinfirstboss")`） | `docs/hot-module-diff.md`、`tools/repack.py` |
| 配置表 | 掉落/刷怪/经验为自拟，官方表在服务端私有 | `docs/final-acceptance.md` 硬限制 |

## 1. M1 热更自动化构建流（`tools/build-hotpatch.py`）

**目标**：把「改热更包 → 重算 manifest → 语法自检 → 产出可部署 update_res」做成一条幂等命令，替代目前 `tools/rebuild-hotpatch.py`（只追加标记）与 `tools/repack.py`（面向 APK 591 模块）之间的空白。

### 1.1 CLI

```bash
python3 tools/build-hotpatch.py --src backups/cache-20261114-after/update_res \
    --out /workspace/.tmp/hotpatch-build --patches tools/hotpatch-patches.json
python3 tools/build-hotpatch.py --check-only     # 只校验锚点命中数，不产出文件
```

- `--src`：官方 update_res 源目录（只读，绝不改写）。
- `--out`：构建输出根（写 `/workspace`/vol2，按全局约定不进 overlay 根盘）。
- `--patches`：补丁集描述文件（JSON，见 1.2）。
- 附加 `--emit-constants`：打印 `PATCH_MD5` / `PATCH_SIZE` 等，供 `tools/hotpatch-verify.sh` 常量校验。

### 1.2 补丁集格式（`tools/hotpatch-patches.json`，M1 ✅ 已交付）

| 字段 | 含义 | 防呆 |
|---|---|---|
| `id` | 补丁名（对应 `tools/repack.py` 9 补丁编号语义） | 唯一 |
| `file` | 相对 `--src` 的目标文件（首版仅 `assets/script/index.js`） | 必须存在 |
| `anchor` | 字节级定位子串 | **必须恰好命中 1 次**，0 次或多次即 ABORT |
| `replacement` | 替换字节串 | 与 anchor 同文件内做一次 replace |
| `note` | 该补丁为什么改、影响面 | 写进构建报告 |

按用户拍板（m02589），M1 首版只做**「双通道标记 + 引导补丁 6 重写」最小集**（2 条补丁），已交付于 `tools/hotpatch-patches.json`：

- 旧 `tools/repack.py` 的 `GUIDE_ANCHOR` 在热更包命中 **0 次**，新包方法签名变为 `showGuideView(e,t=!0,i=null){const s=…`；用 `showGuideView("zhiyinfirstboss")` 字面量 `expect` 断言确认是新 1423 模块包，再在方法入口注入 `if(!globalThis.__HT_GUIDE)return;`。
- 双通道标记尾部 273B 必须与第 3 项真机 PASS 归档逐字节一致，且作为**最后一条 append**。
- 任何 `replace` 锚点命中数 ≠1 即整次构建 ABORT，绝不静默跳过（防呆与 `tools/extract_modules.py` 的 roundtrip 断言同口径）。

`tools/repack.py` 其余补丁语义（initNative / NativeLogin / LoginTest / dispatch / maoxian / cardsj / newskill / split 双基址）由用户授权「M2–M4 前后端联调按实际缺口自主补齐、直接迭代提交」，M1 未迁移、不伪称已迁移。

### 1.3 主流程（7 步，任一步失败即 ABORT，不产出半成品）

1. **load**：读 `--src/assets/script/index.js`（9827756 B / `6ade…`）与 `--src/project.manifest`；校验源未被污染（md5 等于官方基线）。
2. **apply_patch**：按补丁集顺序逐个做 `bytes.replace(anchor, replacement, 1)`，每步记录命中数、改动前后长度；改完的脚本记 `body_new`。
3. **node_check**：把 `body_new` 写临时文件后跑 `node --check`（`docs/00-overview.md` 已知坑：语法错只会表现为黑屏，必须前置拦截）。
4. **rebuild_manifest**：复用 `tools/rebuild-hotpatch.py` 的字节级窗口替换法——只在 `project.manifest` 的 `assets/script/index.js` 条目窗口内替换 `md5` 与 `size` 两处，保持其余 2048 个 assets 条目、`version 1.0.482`、`packageUrl`、`downloadState: 2` 一字不动；断言 `json.loads` 后该条目 `{md5,size,downloadState}` 与 `body_new` 一致、且 manifest 除该窗口外字节 identical。
5. **emit**：把改动文件 + manifest 写入 `--out/update_res/assets/script/index.js`、`--out/update_res/project.manifest`；输出 `--out/build-report.json`（每补丁命中数、改动前后 md5/size、manifest 条目 diff、`node --check` 结果、补丁集 sha256）。
6. **verify_idempotent**：同输入再构建一次，断言两次 `--out` 逐文件 byte-identical（与 `rebuild-hotpatch.py` 的 `IDEMPOTENT_REBUILD_OK` 同口径）。
7. **no_cdn_assert**：断言 manifest 的 `version` / `packageUrl` / `lastupdatever` 相关字段均未变（不触发 fixGame / CDN 重下载，第 3 项真机已证：冷启动后补丁未被覆盖）。

### 1.4 与现有脚本的边界（不重复造轮子）

| 脚本 | 职责 | M1 后是否保留 |
|---|---|---|
| `tools/build-hotpatch.py` | **只构建** update_res 产物，绝不 push / 冷启动 / 改设备 | 新增 |
| `tools/hotpatch-verify.sh` | 部署 + 冷启动 + 取证 + 判据 + 默认回滚（STEP0 断言 / DIRTY / EXIT trap） | 保留，作为 deploy 层 |
| `tools/rebuild-hotpatch.py` | 第 3 项双通道标记补丁的幂等重建与常量校验 | 保留（专项取证用） |
| `tools/repack.py` + `tools/build.sh` | APK 重打包/签名/装机（P1 链路） | 保留（不混用） |
| `tools/hotpatch-preflight.sh`、`tools/hotpatch-verify-dryrun.sh` | 只读预检 / 离线状态机自检 | 保留 |

M1 只产出文件；真机部署仍须人工授权后由 deploy 层执行。为人工验收清单准备的 `--keep` 部署，走 `verify.sh --keep` 同一套 DIRTY/回滚纪律。

### 1.5 产物布局

```
/workspace/.tmp/m1-build/update_res/        # --out 指向本目录
  assets/script/index.js                 # 补丁版脚本（9828062 B / 8c2fca73…）
  project.manifest                       # 仅 1 条目 md5/size 变化
  build-report.json                      # 可复核清单（7 步状态 + 常量 + no_cdn 断言）
```

## 2. M2 配置表重建与全单人玩法闭环（✅ 已交付，2026-11-15）

> **状态**：M2 ✅ 已交付（`docs/config-fit-m2.md`）。「补齐 9 条 repeated + 321」经复核在 145-handler 时代早已全部有专属 handler，无需再补；拟合表由 `tools/fit-config.py` 从 519 张官方表字段派生；单人闭环 `tools/probe-single-loop.mjs` 11/11、全量回归 39/0。验收里「单开 ADB 完整单人循环」按 m02589 纪律留待真机 `--keep` 门禁补验，本轮零设备写入。硬限制「官方私有数据不可直接取得」已收窄为掉落池概率/刷怪坐标/玩家经验曲线 3 类。

| 项 | 内容 |
|---|---|
| 目标 | 用客户端公式 + 协议字段**拟合重建**掉落/刷怪/经验/强化/装备等配置表，替换 `server/data/*.json` 自拟数据；补齐「响应只有 repeated 字段」的 9 条与 `321` Boss 面板等空包跳过项 |
| 交付 | `server/data/*` 拟合表 + 拟合依据文档（哪条客户端公式、哪个协议字段、如何验证闭环）+ 新增 `tools/probe-*.mjs` |
| 验收 | 38+ 协议探针全绿；单开 ADB 跑完登录→战斗→掉落→任务→强化→复活的完整单人循环，logcat 无 `[PAT]dispatch` 异常 |
| 依赖 | M1（热更脚本可读可改）；不改前端交互时可不部署 |
| 诚实边界 | 官方私有数据表**不可直接取得**，拟合值只保证协议合法与客户端不崩，不宣称与官方数值一致（硬限制） |

## 3. M3 多人 AOI 与社交/PvP 联机（附多并发探针）· ✅ 已交付 2026-11-15

> 状态：AOI 视野广播骨架（16/19/21/27）与状态隔离已交付并经 `tools/probe-multi.mjs` 7/7 多并发探针 + 40/0 全量回归验证，见 `docs/multiplayer-m3.md`。契约表述「A 离场 → 校验 `27` 移除」经客户端消费者复核更正：真实移除语义是 `S2C_21 removeThings`（`S2C_27` 无 `netFun` 注册），按 `21` 实现。组队/公会/交易/PvP 的实时多连接同步仍未做，留待后续联机里程碑。

| 项 | 内容 |
|---|---|
| 目标 | 服务端多并发连接 + 世界状态隔离；多场景实例 + AOI 视野广播（`16/19/21/27` 周围玩家/移除/位置纠正）；组队/公会/聊天/排行榜/交易/PvP |
| 交付 | `server/src/` 多人世界模块 + **多并发虚拟客户端探针** `tools/probe-multi.mjs`（N 连接并发：A 移动 → 校验 B 收到广播扇出；A 拾取/强化 → 校验 B 存档不被污染；A 离场 → 校验 `S2C_21` 移除，契约原写 `27` 系笔误已更正） |
| 验收 | 多并发探针验证广播扇出与状态隔离；单开 ADB 仅验证联机入口发包无异常 |
| 人工验收 | **每个联机里程碑收尾**：Agent 产出精简《人工验收清单》（测试账号、触发步骤、预期现象），待用户授权后以 `--keep` 部署，由用户人工双开验收多端同屏同步、实时组队/PvP/交易体验 |
| 依赖 | M2 配置表、M1 部署链 |
| 风险 | `16` 的 `createByEyeUser` 无条件索引主/副手装备槽有崩溃风险（既有硬限制），需客户端消费者级复核后再下发 |

## 4. M4 剩余长尾协议清零

| 项 | 内容 |
|---|---|
| 目标 | 服务端从 APK 旧表 226/303 整体切换到热更 727/1064（`proto/hot/` 已隔离就绪）；长尾 S2C 清零（原样回显路线已到头，须读消费者 → 定字段语义 → 造合法响应） |
| 交付 | 切换后全量探针重跑；前端依托 `update_res` 热更链路的完整界面与交互修复（引导补丁 6 重写等） |
| 验收 | 全协议探针 + 单开 ADB 主体功能 + 人工双开联机全通过；`docs/final-acceptance.md` 硬限制逐条销账或如实保留 |
| 依赖 | M1/M2/M3 全部 |
| 诚实边界 | `27/181` 三机制全无消费者、`183` 空回调等仍按硬限制如实标注，不伪造完成 |

## 5. 全局纪律（贯穿 M1–M4）

1. 改 `server/src/*.ts` 后 `node --check`；探针 → `tools/regress.sh` → 补 `docs/`。
2. 隔离端口 19100 起新代码服务，不重启 9100 老服务、不写真机（除已授权里程碑）。
3. 写设备私有目录 + 冷启动须先备份 + 人工授权；自动 `goal_round` 与 `ask_user_question` 的 `pending` 均非授权。
4. 每个联机里程碑收尾产出《人工验收清单》，`--keep` 部署待授权。
5. `docs/final-acceptance.md` 硬限制（官方私有数据不可得、真机 UI 入口不可达、多人世界未做）如实标注，不伪造完成。
6. 临时/构建产物一律 `/workspace/.tmp/` 或 vol2，不进 overlay 根盘；收尾清理自造临时目录。

## 6. 三项前置确认（用户已一次性拍板，m02589 / 2026-11-15）

1. **顺序与范围**：批准 M1 → M2 → M3 → M4 全量推进，严格围绕「前后端完整复现（含多人联机）」总目标；中间子任务自主拆解排期，无需逐项请示。
2. **M1 首版补丁集**：先做「双通道标记 + 引导补丁 6 重写」最小集把七步流水线与幂等校验跑通；M2–M4 按实际缺口自主补齐 `repack.py` 其余补丁语义，直接迭代提交。
3. **测试账号与真机窗口**：双开账号自主命名并预置两套可用角色存档（如 `test1` / `test2`）；真机 `--keep` 部署窗口统一放在**每个联机里程碑全部自动化探针绿灯之后**再申请。

自主持续推进纪律：只要当前里程碑的编码/配置表拟合/补丁构建/多并发虚拟客户端探针回归/文档更新/Git 提交未全部完成，每轮收尾必须自主判断下一步并持续调用 goal_round 推进；报错自主闭环重跑全量回归直到绿灯；唯一暂停门禁见文首。

## 第 63 轮：M4 热更重定向补丁集（离线全绿，2026-11-15）

- 真机 `--keep` 双开验收门禁授权已到（m03102：批准部署并保留（--keep）（推荐））；发现 M1/M3 构建产物只含引导重写 + 双通道标记，**不含直连本地服 / 跳过 SDK / 自动进游戏**，部署后客户端仍连官方服、看不到多人世界。按用户预授权自主补齐 M4 五补丁集使授权真正有效。
- `tools/hotpatch-patches-m4.json`（5 补丁：引导短路 / `isLocalTest()` 强制 !0 / `onEnterGame` 钉死 I.ip=192.168.1.36:9100 / 底层 connect 钉死 t / 双通道标记 append 273B 最后）+ `tools/build-hotpatch.py` 七步流水线 → 产物 `61630948858302b8041853cf08ac77dc` / 9828049 B。
- 三层验证全绿：`BUILD_OK`（幂等两连跑 byte-identical / no_cdn / node --check）、`SEMANTIC_ASSERT_OK`（4 锚点各 1 命中、替换串各 1、BODY_EQUALS_OFFICIAL、manifest 窗口 roundtrip）、`EXEC_SEMANTIC_OK`（new Function 实跑 connect：任意输入均 → ws://192.168.1.36:9100）。
- `tools/deploy-m4-prepare.py` + `tools/deploy-m4.sh`（零侵入：运行时从 `tools/hotpatch-verify.sh` 派生 M4 版只改 ROOT / PATCH_MD5 / PATCH_SIZE 三行）→ `bash tools/deploy-m4.sh --check-only` 得 `DRYRUN_SELFTEST_OK (6/6 branches + rollback)`；全程零设备写入。
- 网络链已铁证：宿主 relay9100.py 0.0.0.0:9100 → 172.27.0.2:9100 双向转发，容器 node :9100 UP 时宿主/设备 curl 得 HTTP 426。部署前须在容器起多人服（PORT=9100 绑 0.0.0.0）并 `seed-multiplayer.py` 预置 test1/test2。
- 详见 `docs/hotpatch-deploy-m4.md`；《人工验收清单》第 8 节已更正为 M4 产物口径。历史第 62 轮「待授权」为该轮快照，本轮授权状态以其后第 63 轮为准。
- 诚实边界：本轮全部为离线产物与脚本验证，**尚未执行真机 --keep 部署**；真机加载 / 双开实测留待起服务后衔接。（本行为第 63 轮离线交付快照；第 64 轮已执行 --keep 部署 PASS·补丁已保留，见下节。）


## 第 64 轮：M4 --keep 真机部署 PASS·补丁已保留（2026-11-15）

- 门禁 m03102 授权已用：起容器 9100 多人服 + 宿主 relay9100.py + test1/test2 双角色预置完成后，`bash tools/deploy-m4.sh --keep`（job bash-cb65c5f88c064201）得 `RESULT marker=HIT md5_kept=YES verdict=PASS`，KEEP 模式保留补丁不回滚。
- 决定性证据归档 `docs/evidence/hotpatch-m4-deploy-20261115/`：双通道 logcat 同刻 13:08:04.503 命中 2 条 + `login-screen.png` 停在 loginTest 本地登录界面（P2 `isLocalTest()=!0` 绕开 SDK 生效）+ 设备 js=616309…/man=ff4fe…/进程 15231 存活/update_res_temp ABSENT。
- 诚实边界：9100 traffic 18 帧（归档 `traffic-predeploy-relay.jsonl`，两批 Agent relay 链路探针 05:06:42–05:06:44Z 与 05:24:41–05:24:44Z 各 9 帧）全为设备冷启动前的 Agent 侧探针，非设备业务流量；设备停在登录界面未自动 connect（M4 无自动进游戏补丁，需手输账号）；真机 PASS 只证明补丁可加载，不等于官方热更内容已还原；多人 16/19/21 由 `tools/probe-multi.mjs` 7/7 虚拟客户端验证；组队/公会/交易/PvP 仍单机模拟。
- 详见 `docs/hotpatch-deploy-m4.md` 第 9 节；**现停在唯一暂停门禁**：环境就绪、补丁保留，输出《人工验收清单》（`docs/multiplayer-m3.md` 第 8 节）供用户人工双开实测。

## 第 65 轮（M4 切热更表 727/1064 · 门禁前置修复）

- **决定性发现**（`docs/hot-table-switch-m4.md`）：设备 `update_res` 是 1.0.482 热更客户端（新表 727/1064），而第 64 轮 `--keep` 部署后 9100 服务仍跑旧表 226/303 → 玩家一进游戏 `S2C_4 LoginPlayerExtendRes` 用 HOT 表解码必崩（`index out of range: 9 + 1 > 9`）。第 64 轮「部署 PASS」只证明补丁可加载，不等于联机可玩；原《人工验收清单》登录即崩 = 门禁环境前置缺陷。
- **修复**：`server/src/proto.ts` 加 `PROTO_DIR` 开关（默认旧表逐字节不变、`PROTO_DIR=hot` → `proto/hot/`）与 `isHot()`；`server/src/index.ts` 的 191/192 handler 改双表兼容（HOT 表 `IntStrMsg` / `Int2Msg`）。`coerce` 按字段名匹配，故 `S2C_4` 的 44 个同名字段自动用 HOT 字段号编码，无需双向适配层。
- **验证（全绿）**：双隔离服务 19100(OLD)/19101(HOT) 下 `check-hot-table.mjs` → `OLD_SVC_BREAKS_HOT_CLIENT`、`check-hot-client.mjs` → `HOT_TABLE_SWITCH_FIXES_HOT_CLIENT`；`TABLE=old PORT=19100` 与 `TABLE=hot PORT=19101` 的 `check-talent-echo.mjs` 各 5/5；`check-proto-compat.mjs` 33 改类型全表。新代码默认旧表在 9100 跑全量 `regress: 40 passed, 0 failed`（默认路径逐字节不变）。
- **切表执行（本轮）**：备份 `world.json` → `/workspace/.tmp/m4-hot-switch/world-r65-acceptance-baseline.json`；停旧 9100、恢复干净 world，起 `PROTO_DIR=hot PORT=9100` 验收服务（job `bash-9037e095bc9b45e1`）。端到端复核 4/4 通过：`curl` loopback 与 relay 均 426；`check-hot-client.mjs`（`HOT_PORT=9100` 及 `HOT_HOST=192.168.1.36` 设备同入口）均 7/7、`VERDICT=HOT_TABLE_SWITCH_FIXES_HOT_CLIENT`；`TABLE=hot PORT=9100 check-talent-echo.mjs` 5/5；`check-relay-chain.mjs` PASS。
- **诚实边界**：切表只解决服务端用哪张表编解码，不等于官方热更内容还原；33 改类型中 17 个字段名零重叠（8 个有 handler，除 191/192 外强化 53/54、战场 266 在 HOT 表下会下空包）与 `resp:352` 保留为 M4 长尾；C2S 727 / S2C 1064 全协议、多场景实例、实时组队/公会/交易/PvP、配置表真值仍受 `docs/final-acceptance.md` 硬限制约束。**真机双端同屏仍须用户人工双开验收**，Agent 不代填通过。
- 详见 `docs/hot-table-switch-m4.md`；《人工验收清单》见 `docs/multiplayer-m3.md` 第 8 节（已补切表前置注记）。
