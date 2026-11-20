# world.json 存档一致性与自愈可行性（只读取证，第 224 轮）

落档说明（第 224 轮）：本报告原稿写在 `/workspace/.tmp/r224/save-audit.md`（临时目录会清理），这里是仓库内留档版；只读取证脚本（`saveaudit.mjs`/`refine.mjs`/`clientprobe*.mjs`）未入库，文中计数均可用「读 `server/data/world.json` + 对照 `server/data/config/*.txt`」复现。

范围：`/workspace/hardtime`，HEAD=`e8644d9`，`git status --porcelain` 为空（**仓库零改动**）。
只读脚本：`/workspace/.tmp/r224/saveaudit.mjs`（分类计数）、`refine.mjs`（slot 细化）、`clientprobe*.mjs`（客户端契约）。
样本：`server/data/world.json`（sha256 前缀 `5242b9906a0c75c7`，version=1，3 名玩家：`pmwfpcy8646b`定心丸千雁 lv52 / `pm3test2`联机测试二号 lv50 / `pmwoe916243a`hero lv1）。
判据来源：`ItemData.txt`(3649 行)、`EquipsData.txt`(4779)、`MountSystemData.txt`、`TaskData.txt`(995)、`MapConfig.txt`(166)。

---

## 1. 实测异常分类（计数 + 样例）

| # | 类别 | 实测计数 | 样例（脱敏） |
|---|---|---|---|
| A | item 缺 `slot` 字段 | **1600**（p1 1584 / p2 13 / p3 3） | p1 `uuid=eq-mwg7jn7j730 tempId=F01000026 bag=4`（无 slot）；来源前缀：`seed-acce`×741、`seed-r183`×810 |
| B | 已定义 slot 冲突（同 bag 同 slot） | **20 键 / 21 件多余**（p1 18/19、p2 2/2、p3 0） | p1 `bag0 slot6`：`I0030001` 与 `I0050006`；`bag0 slot158`、`slot175/176/194` 同病 |
| C | slot 稀疏越界 | p1 `bag0 maxSlot=3201` 但只有 359 件；`bag4 maxSlot=2847` 有 2401 件 | 客户端格子数取常量 `bagMax`/`pBag`/`storageMax`（`client-hot/ItemManager.ts` 的 `getCountByIndexX`），远超容量的 slot 落在 UI 网格外 |
| D | 物品 id 不在客户端物品表 | **810 件**，全部 `I0030118`（bag4） | `ItemData.txt` 0 行、`EquipsData.txt` 0 行；该 id 只出现在 `ShenqiHeChengData`/`ShenqiCoreDecData`/`HuDongPaiHangRewardData`/`ZhanQianPassData`，服务端拿它当器灵材料默认值（`server/src/shenqi.ts:365-367`） |
| E | 玩家挂牌指向已不存在的拍卖 id | **22 / 31**（p1 `auctions` 31 条中 22 条 dangling；p2/p3 无） | 见 `store.ts:23-24` 字段注释「详情在 world.auction 里」 |
| F | 顶层遗留键 `auctions` | **6 条**（`world.auction`=14 条，`world.auctions`=6 条） | 6 条是早期种子副本：5 条 id 与 `world.auction` 重复、1 条 `au-seed-6` 只在 legacy 里；代码只读写 `data.auction`（`server/src/store.ts:805-811`），`auctions` 无人读 ⇒ 纯冗余 |
| G | 版本位形同虚设 | `version=1` | `WorldFile.version`(`store.ts:742`)、缺文件时默认 1(`store.ts:757`)，**全仓无任何 world.version 分支**（`grep '.version' server/src` 只命中 sandclock 的业务字段）⇒ 没有迁移派发能力 |
| H | 结构混合体（老轮次写出的字段缺失） | 3 人 `wallets`/`fubenBoxes` 均 undefined；hero 无 `friends`/`blacklist`/`skills`/`boxes` | 读取处一律用空值兜底（`??` 与默认值），非崩溃项，但说明存档跨多版 schema |

**已确认干净（不要重做）**：
- 坐骑 `5000001` **合法**（`MountSystemData.txt:3` 首列即 id）。早期脚本拿 ItemData/EquipsData 比 id 把它判成未知，属误判，本报告已纠正。
- `tasks`/`doneTasks`/`acceptable` 无未知任务 id（0/0/0），无非法 status、无负计数。
- `friends`/`blacklist` 幽灵 0、自指 0、重复 0（第 223 轮 `cleanupSocial` 已生效）。
- 负数量 0、`count=0` 0、非法 bag 0、重复 uuid 0、玩家 id 无重复、邮件物品 id 全部存在。

### A/B/C 为什么不是洁癖——客户端坐标系
- 客户端背包是二维网格：`setItemInfo(x,y,item) → itemsInfo[currIndexX][currIndexY]=item`（`client-hot/ItemManager.ts` offset≈4897 的 addList 分支、`initItemInfo` offset≈14288）。**同 (bag,slot) 后写覆盖先写**，服务端 `server/src/bank.ts:231` 注释亦如此描述。
- 登录全量：`C2S_8` 分 bag 回 `S2C_8 ItemsResp`，`currIndexY: it === BANK_BAG ? (it2.slot ?? i) : i`（`server/src/index.ts:11497`，tarIndexY 同 `11499`）——**非银行背包用稠密下标 i，不用 slot**。
- 增量：一律 `it.slot ?? 0`（`index.ts:1300` pushItemStock、`1913`、`9725`、`11704`）。
  ⇒ 1583 件无 slot 的 bag4 物品被**全部压到 (4,0)**，客户端只剩最后一件可见，其余 1582 件在服务端账上仍在、UI 与 `getAllItemCountById` 全对不上；删除帧同理会删错格子。
  ⇒ 初始下发（稠密 i）与增量下发（真 slot）**两套坐标系本身不一致**，B/C 类冲突与越界会随机放大。

---

## 2. 读/写路径与既有清洗先例

- `server/src/store.ts:752-758` `new World(file)`：`JSON.parse(readFileSync)` 直读，**零校验、零迁移**；文件不存在才写 `{version:1, players:[]}`。
- `store.ts:814-818` `save()`：写 `.tmp` 再 `renameSync`——**没有 .bak、没有 fsync**，任何自动修复前必须自行备份。
- `store.ts:764-766` `byId`（线性 find）、`769-771` `allPlayers()` 返回活引用。
- `store.ts` 内**不存在** normalize/migrate/validate 任何函数（全文已读，819 行）。

已有清洗先例（两种范式，可照抄）：
1. **启动期批量**：`server/src/guildsync.ts:21` `rechainGuilds(players)`；`guildsync.ts:35` `sanitizeLegacyGuilds(players)`（过滤 `LEGACY_DEMO_APPLY_ID='g-apply-1'`）。接入点 `server/src/index.ts:578`(`new World`)、`583`(rechain)、`585-586`（清理数 >0 → `world.save()` + `console.log('GUILD SANITIZE ...')`）。
2. **登录期惰性**：`server/src/social.ts` `cleanupSocial(p)` 幂等清洗，调用点 `index.ts:14720-14724`（`SOCIAL CLEAN removed=`），顺手 `world.save()`。

配置表读取：仓库**没有 config.ts**，各模块自己 `readFileSync` 解析反引号分隔表（表头 0 行、类型 1 行、数据 2 行起）。

---

## 3. 启动自愈的安全性判据

### 可确定性修（幂等、非破坏、可从备份回滚）
1. **补 slot（仅缺失项）**：同一 bag 内按「首个未占用下标」或 `max(已定义)+1` 递增分配。缺失值本无信息可丢，属补全而非改写。
2. **解 slot 冲突**：同一 (bag,slot) 保留一件原位，其余搬到空位；只动 `slot`，`uuid/tempId/count` 一律不动。
3. **删悬空指针**：`p.auctions` 中不在 `world.auction` 的 id（22 条）、顶层 legacy `auctions` 键（6 条）。删的是指针/死表，不碰资产。
4. **负 count 夹 0 / 空串与非字符串 id 清洗**（当前 0 例，但 social 已有同构实现可复用）。
   共同前提：**先 `copyFileSync(WORLDFILE, WORLDFILE+'.bak-'+ts)` 再 save**（`store.ts:814-818` 无备份）。

### 绝对不能自动改
- **删物品**（尤其 810 件 `I0030118`）：`uuid/count` 是资产本体，删即流失；且客户端对未知 id 有兜底不崩——`ItemManager.getItemName` 返回 `'tempId'`、`getItemRichName` `a.error(...)` 后原样返回 id（`client-hot/ItemManager.ts` offset≈2470/2556）。属「显示不全」不是「崩溃」，按 R5 不能以「清理脏数据」为名销毁。
- **改 lv/exp**：`server/src/progress.ts:4-7` 注释自认经验表「按手感自拟」，`maxExpOf(lv)=Math.floor(50*Math.pow(lv,1.35))`（`progress.ts:11-13`）与官方不同；按自拟规则「修正」玩家进度＝编造。
- **改 tasks/doneTasks/acceptable**：完成态直接驱动发奖，改写会二次发奖或吞奖励。
- **改 money/gold**：经济值无权威来源。
- **改 guild.members/applies**：归属 `guildsync` 语义，重复清洗会与 `rechainGuilds`/250 广播打架。

---

## 4. 现有工具/测试盘点（避免重复造轮子）

- `tools/` 下**没有** `check-*save*`；`tools/audit-evidence.py` 只比对 `captures/traffic-*.jsonl` 的抓包证据，不碰存档结构。
- `tools/*.mjs` 有 **182** 个引用 `world.json`，但都当 fixture 用（`WORLD_FILE` 环境变量 + 独立副本，如 `tools/check-a1view.mjs:21`、`tools/check-a3social.mjs:20`），**没有一处对存档做结构断言**。
- `server/src` 无 `sanity|validateWorld|auditSave|repairSave` 任何符号（grep 为空）。
- `tools/acceptance.sh` 102 个 `run` 项，无一针对存档完整性；只有 `acceptance.sh:5-7` 的 WORLD_FILE 副本纪律与 `145` 行的落盘断言说明。
⇒ 存档完整性是空白区，新工具不与既有重复。

---

## 5. 最小真实化方案骨架（savefix.ts）

新文件 `server/src/savefix.ts`（纯函数 + 一次启动调用，不碰 `store.ts`）：
```ts
export interface SaveIssue { kind: 'missing-slot' | 'dup-slot' | 'dangling-auction' | 'legacy-auctions' | 'unknown-item'; playerId: string; detail: string }
export function auditWorld(players: PlayerRecord[], refs: { auctionIds: Set<string>; legacyAuctions: number }): SaveIssue[]; // 零 IO、纯读
export function repairWorld(players: PlayerRecord[], refs: { auctionIds: Set<string> }): { applied: number; kinds: Record<string, number> }; // 只做 §3 的 1/2/3
export function savefixEnabled(): boolean; // process.env.SAVEFIX === '1'，默认关闭＝只打审计日志
```
启动接入（`server/src/index.ts:586` 之后，紧邻 `GUILD SANITIZE` 那段）：
```ts
const issues = auditWorld(world.allPlayers(), refsOf(world));
console.log('SAVEFIX audit issues=' + issues.length + ' kinds=' + JSON.stringify(countBy(issues)));
if (savefixEnabled() && issues.length) {
  copyFileSync(WORLDFILE, WORLDFILE + '.bak-' + Date.now());   // store.ts 无备份，必须自备
  const r = repairWorld(world.allPlayers(), refsOf(world));
  if (r.applied > 0) { world.save(); console.log('SAVEFIX applied=' + r.applied + ' ' + JSON.stringify(r.kinds)); }
}
```
探针 `tools/check-savefix.mjs`（沿用 `check-*` 的 `WORLD_FILE` 副本范式）：
1. 复制 `server/data/world.json` → `/workspace/.tmp/r224/w-savefix.json`，记原 sha256；
2. `SAVEFIX=1 WORLD_FILE=<副本>` 起服，断言日志 `SAVEFIX applied>0` 且出现 `SAVEFIX audit issues=`；
3. 读修后文件断言 `missingSlot=0`、`dupSlotKeys=0`、`dangling=0`、物品总数与 uuid 集合**与修前完全相同**（守恒断言，最重要）；
4. 重启一次断言 `applied=0`（幂等）；
5. 不带 `SAVEFIX` 起服断言副本 sha256 不变（默认不写盘）。
验收接入：`tools/acceptance.sh` 追加只读项 `run save_integrity node tools/check-save-integrity.mjs`（不启服，只跑 auditWorld 的 node 版）。
已知副作用（须写进 status）：补 slot 会让 p1 装备包布局重排一次；810 件 `I0030118` 保持原样只记 `unknown-item` 日志。

---

## 6. 与「好友申请台账」路线的取舍

- 好友/黑名单/申请：第 223 轮已实体化（`social.ts` 重写 + `cleanupSocial`），本轮实测 ghosts=0/self=0/dup=0，`g-apply-1` 已被 `guildsync.ts:35` 清掉 ⇒ 继续投入边际收益极低。
- 存档自愈：p1 是主账号（2766 件物品），1600 件缺 slot + 21 处冲突 + 22 条悬空挂牌，且**增量推送与初始推送坐标系不一致**是持续性 bug 源（`index.ts:11497` vs `index.ts:1300`），影响面覆盖所有背包/银行/公会仓库操作，且有守恒型探针可写、零业务语义依赖。
- **结论：本轮做存档自愈（P0 slot 归一 + 悬空指针清理），好友申请台账押后。** 理由是可验证性（物品守恒断言）与影响面都优于后者。

---

## 7. 未证实项

- 同格覆盖在真机客户端上的具体表现（是否额外弹错误框/红点异常）未实测，仅由 `ItemManager.ts` 的 `itemsInfo[x][y]=` 写法与 `bank.ts:231` 注释推断为「后者覆盖前者」。
- 1583 件 bag4 无 slot 物品的写入方**未证实**：`uuid` 前缀是 `seed-*`（造数脚本不在仓库）；仓库内 `addItemToBag0`(`index.ts:14061-14072`) 与 `pushBag0`(`index.ts:549-552`) 都会写 slot。
- 顶层 `auctions` 键由哪一版代码写出**未证实**（当前 `store.ts` 只写 `auction`）。
- 1583 件 bag4 物品里 I 前缀（`I0120015` 495、`I0120046` 246）进装备包是否符合原设计**未证实**（`addItemToBag0` 只把 E/F 前缀放 bag4，`index.ts:14068-14072`）。
