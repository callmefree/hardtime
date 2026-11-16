# 魔塔联动（热更表）：小游戏 + 机缘好感度

热更表 `PROTO_DIR=hot` 下，魔塔联动本轮补齐两族：**小游戏 1711/1712/1713** 与 **机缘好感度 1722/1724/1725/1726/1727/1728**（并升级第 19 轮留的结构性桩 1721/1725）。落地前这一族一条 handler 都没有，客户端表现是：塔内「小游戏」页永远空列表、点进去没反应；「机缘」按钮点了不弹面板；好感度面板/排行/送礼全部落到 `GENERIC_RESP` 反射空包，界面读 `awards` 直接抛错。

数据面分两层：
- `server/src/mt.ts`（777 行）：配置表解析 + 存档读写 + 全部载荷构造函数（小游戏段 `server/src/mt.ts:579-639`，机缘段 `server/src/mt.ts:641-777`）；
- `server/src/index.ts:3079-3180`：10 个 handler（1711/1712/1713/1721/1722/1724/1725/1726/1727/1728）。

## 消息表（`proto/hot/msgmap.json` + `proto/hot/gamepb.proto`）

| msgId | 请求 → 响应 | 客户端调用点 | 服务端语义 |
|---|---|---|---|
| 1711 | `IdMsg{str:MTGameMainData.id}` → `Str2Msg` | `MTSamllGameDlg.renderCallItem` 点击某行 | `strValue` 回显主玩法 id，`strValue2` 是「当前该打的子关 id」（`gameId[min(已通关数, len-1)]`）；未知主玩法回 `code=-1`（客户端只有 `code==0` 才 `showDlg`）|
| 1712 | `Str2Msg{strValue:主玩法, strValue2:子关}` → 无 resp 类型 | `MTFoodDlg/MTDaTiDlg/MTShootDlg` 全部答对后 | **无响应体，客户端只读 `code`**；只有「当前该打的子关」推进 `cleared+1`，其余（跳关/重复上报/满关后重报）一律 `code=0` 但不推进（幂等优先，网络重发不会把进度打乱）；子关不在配置里才 `code=-1`；成功后补推 1713 |
| 1713 | 无请求体 → `MTSmallGameInfo{gameInfo:[3 条 Int3StrMsg]}` | `MTSamllGameDlg.refresh`（只发这一个号）| `intValue` 恒 1（开放）、`intValue2` 是「今日是否解锁」（`now >= gameOpenTime[已通关数]`，秒级时间戳）、`intValue3` 是已通关关数；`strValue` = 主玩法 id |
| 1721 | 无请求体 → `MTSearchForData{mTRoleData:[3 条]}` | `MTFubenView.refresh` 进场、1722/1724/1728 之后补推 | `isSearchFor` 直接来自存档 state：**1 未解锁 / 2 可交互 / 3 线索已找齐**；未登录回全 1（客户端 `e[0..2].isSearchFor` 不判空）|
| 1722 | `IdMsg{str:roleID}` → 无 resp 类型 | `MTFubenView` 点「机缘」| 1→2（已解锁再点幂等成功）；`code==0` 客户端才弹 `MTPhaseOneRecoverDlg`；成功后补推 1721 |
| 1724 | `Id2Msg{str1:roleID, str2:sta}` → 无 resp 类型 | `MTPhaseOneClueDlg.gotoFind` / `MTPhaseOneRecoverDlg.gotoFind` | 必须 `state>=2` 才允许（否则 `code=-1`），成功置 3（线索找齐，地图 NPC 变形态）；成功后补推 1721 |
| 1725 | `IdMsg{str:roleID}` → `MTHgdInfo{haogandu, xiansuoId, awards}` | `MTPhaseOneRecoverDlg.selectRole` 之后；`MTPhaseOneClueDlg` 也发 | `awards` 与 `MTJiJieFavorabilityData` 过滤 `sta` 后**同序同长**（4 档），`state`：0 未达成 / 1 可领 / 2 已领；`xiansuoId` 必须命中 `MTJiJieClueData.id`（1..9），取该角色在 `liandongjuese` 里的序号 |
| 1726 | `IntStr3Msg{strValue:roleID, strValue3:道具, intValue:数量}` → `MTHgdInfo` | `MTPhaseOneRecoverDlg.gotoGive` | 每件加多少由 `MTJiJieConstantData.haogandu` 决定（`I0120037,1;I0120038,5;I0120039,10`）；道具不在该表或背包不足回 `code=-1` 并**仍回完整 MTHgdInfo**（客户端刷新用）；成功后扣道具 + 补推道具库存 + 回包 |
| 1727 | `Id2Msg{str1:roleID, str2:sta}` → `GuiNaRankInfo` | `MTPhaseOneFavorRankDlg.refresh` | 自己 + 4 名确定性合成对手（联盟守夜人/远征老兵/酒馆诗人/见习牧师），按好感度降序连续编号；`diaoyuRank` 是自己的名次（`<=0` 客户端显示「未上榜」）、`diaoyuSorce` 是自己的好感度；未登录回空榜 |
| 1728 | `IntStr2Msg{strValue:roleID, strValue2:sta, intValue:档位 id}` → `MTHgdInfo` | `updateFavor` 里点 `state==1` 的档位 | 门槛 `haogandu` 达标且未领才成功（否则 `code=-1` 并回完整面板）；成功发 `MTJiJieFavorabilityData.awards` 进背包 + 补推 1721 |

## 必须守住的三条不变量

1. **1721 的 `isSearchFor` 是单调状态机 1→2→3**：1 只能看气泡、2 才能点开机缘面板、3 是线索找齐后的地图态。客户端 `MTPhaseOneRecoverDlg.initRoleIcon` 用 `isSearchFor<=1 / <=2 / ==2` 三态切头像，任造一个 4 或 0 都会让头像全灰。
2. **1725/1726/1728 的 `awards` 必须与 `MTJiJieFavorabilityData`（过滤 sta）同序同长**。客户端 `updateFavor` 不做 id 匹配，纯按下标取 `rewardData[i]`。
3. **1712/1722/1724 没有 resp 类型**：msgmap 里只有 req 没有 resp，服务端回的是空载荷 ack 帧（`ackCode`），探针必须读原始帧的 `code`，不能用「解出正文」判断成功。

## 服务端实现要点

- **存档**（`server/src/store.ts` 的 `PlayerRecord.mt`）：`game`（主玩法 id → 已通关关数）与 `favor`（roleID → `{state, hgd, got[]}`）。第一处把活动族状态真正落盘的轮次，重启不丢。
- **小游戏进度**：`mtFinishGame` 只在 `levels.indexOf(subId) === cleared` 时推进，且上限是 `levels.length`；`mtEnterGame` 永远回「当前该打的子关」（满关后停在最后一关）。
- **好感度**：`mtGiveFavor` 按 `haogandu` 表算 `n*unit`；`mtClaimFavor` 校验「未领 + 达标」，`got[]` 记档位 id（不是下标），`mtHgdPayload` 用 `got.has(id)` 判 2。
- **排行榜**：没有跨服榜，`mtFavorRank` 用角色 seed 造 4 名对手（好感度是自己好感度的 0.9/0.72/0.54/0.36 倍再加确定性抖动），保证每次同输入同输出、自己名次可复现。
- **无公会/未登录兜底**：1721/1725/1727 在未登录时**也回结构合法载荷**（1727 回空榜），因为这三个界面都不判空；1713/1726/1728 需要玩家，回 `code=-1`。

## 诚实边界（本轮没做的）

- **1723 不做**：客户端全局零调用点（`liandongjuese` 的第三个号只在配置里出现）。
- **小游戏只做「进程/进度」不做玩法状态**：1711 只回子关 id，食物/答题/射击的具体判定在客户端本地，服务端不校验分数、不记录单局成绩。
- **`MTConstData.jieBangShiJian` 在本地表里缺失**：`MTPhaseOneFavorRankDlg.initView` 直接读它，打开好友排行会抛 `TypeError`。这是上游配置数据缺陷（表被 `.gitignore:9 server/data/` 忽略，不进提交），服务端无法用代码绕过，已在 `docs/status.md` 记录。
- **1727 的对手是合成的**，不是真实跨服数据；`mtFavorRank` 没有分页。
- 好感度只吃 `MTJiJieConstantData.haogandu` 的三个道具，`haogancanyu/haoganchenhao`（参与/称号）未接。

## 复现

``@
node tools/check-mt-favor.mjs --unit                          # 78 断言：配置表 / 小游戏推进与幂等 / 状态机 / 赠送 / 领奖 / 排行
PORT=9106 WORLD_FILE=/workspace/.tmp/mtf93/world.json node tools/check-mt-favor.mjs   # 三连接 e2e（A=test1 / B=test2 / C 只连不登录）
``@
