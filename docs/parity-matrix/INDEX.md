# hardtime 客户端-服务端语义对齐总台账（INDEX）

> 手工同步注记（batch38）：功能开放门禁全量收尾已落地（FU-005 → FIXED_VERIFIED；FU-006 猎人补给 type8 维持 C 类登记 OPEN、FU-008 死引导 7 组登记订正 OPEN），119 行终态：已对齐 68 / C 类 45 / 冻结 6，详见 feature-unlock.md §8-9；本文件其余为自动生成索引，下次重生成时保留本注记。

> 本文件由 `tools/audit/gen-index.mjs` 自动生成（Phase 1 只读静态索引）。

## 扫描追溯信息

- **客户端真源目录**：`client-hot-486`
- **Manifest MD5**：`239ee897ed60771a4f281d21036cbd53`
- **扫描客户端文件数**：1436
- **协议总数**：1385（proto req=748 / resp=1099 / 客户端未引用=54）
- **疑似只回话 C2S 总数**：226 / 1097
- **配置表规则/效果字段**：追踪 1627（已消费 608 / 未消费 1019）；显示类字段另列（未消费 80）
- **枚举/类型字段值级覆盖**：识别 34 个字段共 417 种取值（已处理 165 / 未处理 252）
- **生成时间**：2026-12-10T12:51:22.471Z

## 优先推进顺序（定稿）

1. **发奖/领取/购买**（通用发奖函数、所有只 ack 的领取入口，详见 [grant-paths.md](grant-paths.md)）
2. **天赋与战斗效果**（与 batch23k 合并，不重复）
3. **背包/装备/宝石/铁匠铺**
4. **活动与运营**

## 模块总台账（按客户端业务域分组）

| 模块 | 优先级 | C2S | S2C | 客户端引用覆盖 (≤100%) | 服务端独有号 | 疑似只回话 | 表字段未消费 | 值级未处理 | 冻结项 (FROZEN) | 状态 | 映射服务端文件（含 shared/core/index.ts） |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| 发奖/领取/购买 | P1 (优先1) | 213 | 226 | 223/226 (99%) | 1 | 54 | 199 | 13 | 0 | IN_PROGRESS (batch25a: RW-012; batch25b: RW-001..004; batch25c: RW-006/007; batch25d: RW-008/009; batch25e: RW-010/020/021; batch25f: RW-011/022/023; batch25g: RW-013/014; batch25h: RW-015/016/026/027; batch25i: RW-017/018/019; batch25j: RW-025/028/029/030; batch25k: RW-040/RW-005[13 wallet+6 DEFERRED_CAPTURE]) | `index.ts`, `modules/activity/index.ts`, `modules/activity/wyweve.ts`, `modules/bag_equip/index.ts`, `modules/blacksmith/index.ts` 等16文件 |
| 天赋与战斗效果 | P2 (优先2) | 132 | 136 | 136/139 (98%) | 1 | 15 | 138 (HEAD:143) | 91 | 0 | IN_PROGRESS (batch26a: [talents.md](talents.md), TC-001..TC-030; batch26b: TC-001/TC-003 FIXED_VERIFIED; batch26c: TC-002/TC-004/TC-005 FIXED_VERIFIED; batch26d: TC-006..TC-009 FIXED_VERIFIED; batch26e: TC-013..TC-015 FIXED_VERIFIED; batch26f: TC-012/TC-016/TC-026 FIXED_VERIFIED; batch26h: TC-017/TC-019/TC-020/TC-021 FIXED_VERIFIED; batch26i: TC-018/TC-022/TC-023 FIXED_VERIFIED; batch26j: TC-024/TC-025 FIXED_VERIFIED; batch26k: TC-027 FIXED_VERIFIED; batch26l: TC-028/TC-029 FIXED_VERIFIED; batch29b: TC-031 FIXED_VERIFIED; batch30c: 召唤物换图保留+进图重推46 FIXED_VERIFIED) | `index.ts`, `modules/activity/index.ts`, `modules/activity/wyweve.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts` 等14文件 |
| 背包/装备/宝石/铁匠铺 | P3 (优先3) | 133 | 124 | 128/134 (96%) | 0 | 8 | 118 | 12 | 4 (魔盒1291, 魔盒1292, 魔盒1303…) | IN_PROGRESS (batch27a: [bag-equip-gem.md](bag-equip-gem.md) BG-001~BG-012; batch27b BG-001/BG-002 FIXED_VERIFIED; batch27c BG-003/BG-004 FIXED_VERIFIED; batch27d BG-005/BG-006 FIXED_VERIFIED (BG-007 登记确认现状待 BG-014); batch27e BG-009/BG-010/BG-011/BG-012 FIXED_VERIFIED, BG-008 FROZEN; batch29d BG-015/BG-016 FIXED_VERIFIED (BG-016 保底真逻辑拆出另立项); batch30a BG-017 OPEN（983 横排溢出只读诊断）; batch30d BG-017 排序收口 FIXED_VERIFIED（布局待客户端 GRID 预制体补丁定案）; 1291/1292/1303/1304 FROZEN) | `index.ts`, `modules/activity/index.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts`, `modules/blacksmith/index.ts` 等16文件 |
| 活动与运营 | P4 (优先4) | 201 | 236 | 230/233 (99%) | 4 | 53 | 73 | 14 | 1 (年兽751) | IN_PROGRESS (batch28a: [activities.md](activities.md), AC-001~AC-017; batch28b: AC-001~004 FIXED_VERIFIED; batch28c: AC-005/AC-006/AC-009 FIXED_VERIFIED; batch28d: AC-007/AC-008/AC-010/AC-011 FIXED_VERIFIED; batch28e: AC-013/AC-014/AC-015 FIXED_VERIFIED（活动模块 OPEN 清零，余 AC-016/017 DEFERRED_CAPTURE）) | `index.ts`, `modules/activity/index.ts`, `modules/activity/wywecombat.ts`, `modules/activity/wyweve.ts`, `modules/auth/index.ts` 等15文件 |
| 公会与战团 | P5 | 135 | 154 | 158/160 (99%) | 0 | 31 | 21 | 0 | 0 | NOT_STARTED | `index.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts`, `modules/combat_scene/index.ts`, `modules/fuben_room/index.ts` 等10文件 |
| 副本与组队房间 | P6 | 139 | 164 | 156/166 (94%) | 0 | 20 | 28 | 0 | 2 (团本许愿724, 团本许愿725) | NOT_STARTED | `index.ts`, `modules/activity/index.ts`, `modules/activity/wywecombat.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts` 等14文件 |
| TBC/战线/竞技场/六边形 | P7 | 64 | 82 | 82/83 (99%) | 0 | 21 | 28 | 0 | 0 | NOT_STARTED | `index.ts`, `modules/activity/index.ts`, `modules/auth/index.ts`, `modules/combat_scene/index.ts`, `modules/fuben_room/index.ts` 等10文件 |
| 任务/主线/托管 | P8 | 28 | 29 | 29/30 (97%) | 0 | 9 | 11 | 45 | 0 | NOT_STARTED | `index.ts`, `modules/auth/index.ts`, `modules/combat_scene/index.ts`, `modules/fuben_room/index.ts`, `modules/gm/index.ts` 等12文件 |
| 社交/聊天/好友 | P9 | 33 | 38 | 40/40 (100%) | 0 | 11 | 4 | 0 | 2 (玩家交易(无C2S), 玩家寄信(无C2S)) | NOT_STARTED | `modules/activity/index.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts`, `modules/guild/index.ts`, `modules/social/index.ts` |
| 登录/系统/杂项 | P10 | 66 | 148 | 96/120 (80%) | 2 | 4 | 399 | 77 | 13 (跨服42, 跨服43, 技能改造114…) | NOT_STARTED | `core/playerstyle.ts`, `index.ts`, `modules/activity/index.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts` 等20文件 |
| **合计** | — | **1144** | **1337** | **1278/1331 (96%)** | **8** | **226** | **1019** | **252** | **22** | — | — |

> 注：以上「表字段未消费」仅统计规则/效果/奖励类字段；各域显示类字段（文本/图标/排序等）未消费另列合计 **80** 个（不计入主台账）。

## 冻结项明细（FROZEN，依据 docs/STATUS.md）

- 跨服：42 / 43
- 玩家交易 / 玩家寄信：客户端无对应 C2S 入口
- 技能改造：114–122
- 团本许愿：724 / 725
- 年兽结算：751
- 客服码：779
- i18n 弹窗：1795
- 魔盒转化/腐化：1291 / 1292 / 1303 / 1304
