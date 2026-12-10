# hardtime 客户端-服务端语义对齐总台账（INDEX）

> 本文件由 `tools/audit/gen-index.mjs` 自动生成（Phase 1 只读静态索引）。

## 扫描追溯信息

- **客户端真源目录**：`client-hot-486`
- **Manifest MD5**：`239ee897ed60771a4f281d21036cbd53`
- **扫描客户端文件数**：1436
- **协议总数**：1385（proto req=748 / resp=1099 / 客户端未引用=54）
- **疑似只回话 C2S 总数**：187 / 1097
- **配置表规则/效果字段**：追踪 1717（已消费 619 / 未消费 1098）
- **生成时间**：2026-12-10T12:24:43.160Z

## 优先推进顺序（定稿）

1. **发奖/领取/购买**（通用发奖函数、所有只 ack 的领取入口）
2. **天赋与战斗效果**（与 batch23k 合并，不重复）
3. **背包/装备/宝石/铁匠铺**
4. **活动与运营**

## 模块总台账（按客户端业务域分组）

| 模块 | 优先级 | C2S | S2C | 客户端引用 / 服务端Handler | 疑似只回话 | 表字段未消费 | 冻结项 (FROZEN) | 状态 | 映射服务端文件（含 shared/core/index.ts） |
|---|---|---:|---:|---:|---:|---:|---:|---|---|
| 发奖/领取/购买 | P1 (优先1) | 213 | 226 | 226/211 (107%) | 35 | 236 | 0 | NOT_STARTED | `index.ts`, `modules/activity/index.ts`, `modules/activity/wyweve.ts`, `modules/bag_equip/index.ts`, `modules/blacksmith/index.ts` 等16文件 |
| 天赋与战斗效果 | P2 (优先2) | 132 | 136 | 137/130 (105%) | 12 | 144 | 0 | NOT_STARTED | `index.ts`, `modules/activity/index.ts`, `modules/activity/wyweve.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts` 等14文件 |
| 背包/装备/宝石/铁匠铺 | P3 (优先3) | 133 | 124 | 133/127 (105%) | 7 | 123 | 4 (魔盒1291, 魔盒1292, 魔盒1303…) | NOT_STARTED | `index.ts`, `modules/activity/index.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts`, `modules/blacksmith/index.ts` 等16文件 |
| 活动与运营 | P4 (优先4) | 201 | 236 | 230/199 (116%) | 49 | 74 | 1 (年兽751) | NOT_STARTED | `index.ts`, `modules/activity/index.ts`, `modules/activity/wywecombat.ts`, `modules/activity/wyweve.ts`, `modules/auth/index.ts` 等15文件 |
| 公会与战团 | P5 | 135 | 154 | 156/135 (116%) | 27 | 21 | 0 | NOT_STARTED | `index.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts`, `modules/combat_scene/index.ts`, `modules/fuben_room/index.ts` 等10文件 |
| 副本与组队房间 | P6 | 139 | 164 | 162/135 (120%) | 19 | 29 | 2 (团本许愿724, 团本许愿725) | NOT_STARTED | `index.ts`, `modules/activity/index.ts`, `modules/activity/wywecombat.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts` 等14文件 |
| TBC/战线/竞技场/六边形 | P7 | 64 | 82 | 83/64 (130%) | 19 | 30 | 0 | NOT_STARTED | `index.ts`, `modules/activity/index.ts`, `modules/auth/index.ts`, `modules/combat_scene/index.ts`, `modules/fuben_room/index.ts` 等10文件 |
| 任务/主线/托管 | P8 | 28 | 29 | 30/28 (107%) | 6 | 11 | 0 | NOT_STARTED | `index.ts`, `modules/auth/index.ts`, `modules/combat_scene/index.ts`, `modules/fuben_room/index.ts`, `modules/gm/index.ts` 等12文件 |
| 社交/聊天/好友 | P9 | 33 | 38 | 40/32 (125%) | 9 | 5 | 2 (玩家交易(无C2S), 玩家寄信(无C2S)) | NOT_STARTED | `modules/activity/index.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts`, `modules/guild/index.ts`, `modules/social/index.ts` |
| 登录/系统/杂项 | P10 | 66 | 148 | 118/36 (328%) | 4 | 425 | 13 (跨服42, 跨服43, 技能改造114…) | NOT_STARTED | `core/playerstyle.ts`, `index.ts`, `modules/activity/index.ts`, `modules/auth/index.ts`, `modules/bag_equip/index.ts` 等20文件 |
| **合计** | — | **1144** | **1337** | **1315/1097** | **187** | **1098** | **22** | — | — |

## 冻结项明细（FROZEN，依据 docs/STATUS.md）

- 跨服：42 / 43
- 玩家交易 / 玩家寄信：客户端无对应 C2S 入口
- 技能改造：114–122
- 团本许愿：724 / 725
- 年兽结算：751
- 客服码：779
- i18n 弹窗：1795
- 魔盒转化/腐化：1291 / 1292 / 1303 / 1304
