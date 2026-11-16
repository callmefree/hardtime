# 世界 Boss 双族（试炼 WorldBoss / TBC 世界 Boss）HOT 表实现 — 第 99 轮

两族共 15 个号，代码全部在 `server/src/worldboss.ts`（796 行），`server/src/index.ts` 只做请求分发
（15 个 handler，段注释「世界 Boss 双族（试炼 WorldBoss 1831–1844 / TBC 世界 Boss 1782–1794）第 99 轮」）。

## 一、消息表（HOT 表）

| 号 | 请求类型 | 响应类型 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 1834 | 无 | TrialFieldListInfo | `worldBossDlg.refresh` | 5 个试炼首领：`strValue`=行首怪 id、`strValue2`=行名、`strValue3`=剩余开放秒、`intValue:1`=本周开放 |
| 1835 | IdMsg{str=行 id 或怪 id} | TrialFieldInfo | `WorldBossManager.getBossInfo` / `WorldBossSubView` | 详情：难度 / 排行 / 最大伤害 / `awardStatus` / 剩余次数 / 已买次数 |
| 1836 | 无 | 无（空 ack） | `WorldBossSubView` 挑战按钮 | 扣一次挑战次数或一张门票，结算确定性伤害；成功补推 1844 战果 + 1833 红点 |
| 1837 | IdMsg{str=怪 id} | Partners | `WorldBossSubView.initMsg` | 助战队伍：人数取 `worldBossRoleNum[nandu]`（1/2/3/4/5） |
| 1838 | 无 | Partners | `WorldBossSubView` 助战刷新 | 助战候选（自己 + 2 名佣兵） |
| 1831 | IdMsg{str=怪 id} | DreamRankResp | `WorldBossDayRankView` | 单日伤害榜（`myRank` / `sllyRank` / `DreamRankPlayer`） |
| 1832 | 无 | TrialFieldChallengeLog | `WorldBossRiZhiDlg.refresh` | 我的挑战日志，`timestamp` 是**毫秒字符串** |
| 1833 | 无 | Int3Msg（推送） | `RedPointManager.deal1833` | 红点三元组 `it1` 首开 / `it2` 可挑战 / `it3` 奖励 |
| 1842 | IntMsg{it=步数} | 无（空 ack） | `WorldBossBuyCount` | 按 `worldBossConstData.price` 阶梯扣 `costItem`，买挑战次数 |
| 1844 | 无 | IntStrMsg（推送） | `WorldBossManager.dealMsg_1844` -> `GuildLongPopDlg` | 挑战战果弹窗：`strValue`=本次伤害 |
| 1782 | 无 | Int4StrMsg | `TBCWorldBossDlg.refresh` | `intValue`=HP 百分比、`intValue2`=倒计时秒、`intValue3`=今日剩余次数、`intValue4`=状态（2 开启）、`strValue`=地图 Boss |
| 1784 | 无 | ArenaRankInfo | `TBCWorldBossRankDlg` | 世界 Boss 伤害榜（`hurtString` 显示伤害） |
| 1787 | IntMsg{it:3} | MzTeam | `TBCWorldBossDlg` 参加 | 扣一次入场名额、对**共享血量**造成伤害，回房间载荷供客户端开 `FubenRoomDlg` |
| 1793 | 无 | IntStrMsgList | `TBCWorldBossShopDlg` | 商店：`strValue`=giftId、`intValue`=剩余可买 |
| 1794 | IdMsg{str=giftId} | 无（空 ack） | `TBCWorldBossShopDlg` 购买 | 发 `shiJieBossGift.awards`，客户端收到后重发 1793 |

## 二、三条载荷不变量

1. **1834 的 `strValue` 必须是完整怪 id**（`SL_BS<N>0000<stage>`）。客户端用
   `worldBossData.bossId[0].indexOf(i.strValue)` 反查行，给行 id（`1`）会一行都匹配不上。
2. **1835 的 `bossId` 必须能在 `MonsterData` 里查到**（客户端拿它拼 spine `monster/<resId>`），
   且 `nandu` 决定队伍人数（`worldBossRoleNum`：1→1、5→4、10→5、999→5）。
3. **`awardStatus` 只有 0 / 2 两态**（`it2`=档位序号从 1 递增，`it1:2`=已领）。伤害达标即发奖并写 `claimed`，
   没有「可领未领」的中间态 —— 与 `WorldBossSubView.onShowBossInfo` 的 `2==it1` 判断一致。

## 三、模型

- 试炼阶段窗口是一周一轮：`wbWindowOf(row)` 用 `floor((now - worldBossConstData.opentime) / 7d) % 5` 选本周开放行，
  同一时刻只有 1 个首领开放（`wbOpenRow()`），其余行 `remain` = 距下次开放的秒数。
- 难度 `nandu` 来自玩家在该行的通关进度：`wbStageOf` = `clear+1`，上限 10；10 关全清解锁 999（无尽，怪取 `bossIds[10]`）。
- 伤害是确定性的：`strHash(playerId|monsterId|stage|done|dayKey)` → 2%–10% 的首领血量，
  再加 `min(0.03, zhanli/400000)`；累计伤害达到 `worldBossDamageAward.rewardRange` 的档位就自动发奖。
- 存档在 `server/src/store.ts` 的 `PlayerRecord.worldBoss`：`tries/bought/dmg/tbcHurt/tbcKills` 按日重置，
  `clear/claimed/logs/gift` 跨日保留。
- **TBC 世界 Boss 血量是进程内跨连接共享态**（`sjState()`）：任何连接 1787 造成伤害后，其他连接的 1782 立刻看到 HP 下降、
  1784 立刻看到伤害上榜 —— 这是本轮唯一真正跨连接的共享状态。

## 四、测试钩子

`shiJieBossData.openTime` 是 `12:00~14:00` 的真实时间窗，本地跑测试常常落在窗外。
服务端读环境变量 `SJBOSS_FORCE_OPEN=1` 时 `sjPhase()` 强制返回「开启、剩 7200 秒」，
用于让 `tools/check-worldboss.mjs` 的 1787 → 共享血量 → 1784 全链在任意时刻可跑。**该变量默认关闭**，不影响正常时间窗语义。

## 五、诚实边界

- 试炼 1836 只做数值结算，**不创建真实战斗场景**（客户端 `S2C_1836 code=0` 后自行关界面）；
  TBC 1787 返回的 `MzTeam` 只是房间载荷，真实世界 Boss 战斗场景（`fns005` / `Hd_tbc00002`）仍是下一轮。
- 排行榜里的对手行是**合成数据 + 真实玩家混合**（`wbRankPayload` / `sjRankPayload` 用 `world.allPlayers()`），
  没有独立的机器人池。
- 宝箱 / 名次奖励只发到背包（`grantSignItems`），没有邮件与流水。
- `worldBossRankAward`（名次奖励）与 `GuildPKBaoku` 式的段位奖励未接：客户端这两族走的是伤害档位发奖。

## 六、复现

```bash
node tools/check-worldboss.mjs --unit                       # 127 断言，纯逻辑
PORT=9106 PROTO_DIR=hot SJBOSS_FORCE_OPEN=1 WORLD_FILE=/workspace/.tmp/r31/world.json node tools/check-worldboss.mjs
```

e2e 覆盖：1834 列表 → 1835 详情 → 1837/1838 助战 → 1833 红点 → 1836 挑战（含 1844 战果推送）→ 1842 买次数 → 1831 排行
→ 1832 战报 → TBC 1782 面板 → 1793/1794 商店 → 1787 参加（A 打伤害，B 侧 1782 看到 HP 下降、1784 看到 A 上榜）→ C 未登录兜底载荷。
