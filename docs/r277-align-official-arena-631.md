# r277 · 对齐官服：631 竞技场榜 200 行 + 删除 313 帧 S2C_85

日期 2026-11-24。依据：官服 1.0.486.94730 三帧实测 + 客户端 9.9MB 包逐点核对（取证报告
`/workspace/.tmp/r277-631/report.md`、`/workspace/.tmp/r277-85/report.md`，均为只读取证，仓库零改动）。

## 1. 官服实测事实（631 ArenaRankInfo）

三帧来源：`captures/official/20261123-1920-relogin` seq150/177（各 1,279,833 B）、
`captures/official/20261124-1948` seq147（1,292,295 B）。三帧同构：

| 观测项 | 官服实测 |
| --- | --- |
| arenaRankPlayer 行数 | 200（三帧一致） |
| myRank / myScore / maxRank | -1 / -1 / -1（**本人在榜也是 -1**） |
| rank | 严格 1..200 连续、无重复 |
| id | 200 全唯一 |
| score / fight | 45..983 / 3,620..67,089 |
| isRobot | 189~191，且**机器人按 score 与真人混排**（rank 11 即机器人 score 534） |
| 机器人 id / name | `<20 位数字>robot<NN>` / 恒 `SCRIPTFANYI002480` |
| playerInfo | **200/200 行非空（含机器人）**，36 键 = ViewPlayer 1..36，单行 21–34 KB JSON（≈6.4 KB 二进制） |
| hurtString / skillPrograms / monengPrograms / fan / tbcLv / monengId / skillOpen / moheOpen | 全空串/空数组/0（官服也不填） |

`ascriptionSerId` 恒为本服 id（yxmxtwx_s850）⇒ 这是**跨服榜 + 固定哨兵**语义。

## 2. 为什么必须改（现网崩溃）

- 客户端 `ArenaThisSeverView.refreshTopThree()` 三个头像位调 `userModel.showPlayer(a?.playerInfo)`；
- `client-hot/UserModelComp.ts` 的 `showPlayer(e)` 首行裸读 `e.playerMsg.race`；
- 自服此前下发 `playerInfo: {}` ⇒ **本服竞技场界面必崩（TypeError）**。
  官服不崩的唯一原因就是 playerInfo 恒非空。

## 3. 改了什么

### `server/src/arenarank.ts`
- 新增官服口径：`OFFICIAL_RANK_ROWS = 200`、`officialArenaRows(players)`、`arenaRankOfficialBody(players, hot)`。
- 行源改为**世界观**（`world.allPlayers()`，在线离线都在榜），每行 `playerInfo = viewPlayerOf(p)`
  （`server/src/playerview.ts:170-214`，与 C2S_25 查看他人同一份 36 键快照，纯函数、离线角色也能算）。
- 机器人行 `robotRowAt(i)`：id `<20 位 9>robot<NN>`、name `SCRIPTFANYI002480`、lv 20..28、
  score 45..983、fight 3,620..67,089（全部由序号推导，确定性）；其 playerInfo 同样经 `viewPlayerOf` 产出。
- 排序 score 降序 + id 升序，rank 写 1..200 连续；三哨兵恒 -1（hot 表带 maxRank=-1，old 表无该字段）。
- rows 按「world 玩家签名」缓存（id/name/lv/vocation/战力/外观/背包长度），签名不变不重建。
- `arenaRankBody(self, all, hot, worldPlayers?)`：传第 4 参走官服口径，不传保持旧行为
  （旧路径仍被 `tools/check-arena-rank.mjs --unit` 的 16 条断言覆盖，未破坏）。

### `server/src/index.ts`
- 631/632/962/634/635 共 7 处调用点补 `world.allPlayers()`。
- `broadcastArenaRank()` 改为**只构造一次** body 再逐连接下发（哨兵与视角无关）⇒ 消除 O(N²) 字节（取证 R3）。
- 删除登录时对 `sjIds()` 逐条刷 S2C_85 的整段（原 313 帧/登录、≈7.9 KB），并清掉随之失效的 `sjIds` 导入。

### 工具
- `tools/check-arena-rank.mjs`：e2e 断言改为官服口径（-1 哨兵、200 行、rank 连续、每行 playerInfo 带
  `playerMsg.race`、A/B body 相同、离线不摘榜）。
- `tools/check-arena-pvp.mjs`：631 推送断言由「立即取帧」改为有界轮询（单帧从 ~200 B 变成 ~76 KB，
  立即取帧会漏读，与第 229 轮 F13① 同类反模式）。

## 4. 为什么删 S2C_85（而不是按需/合并）

- 官服 18,559 帧逐包统计：**85 = 0 帧**（87/90/84/49 也是 0）；全帧字节扫 `03005500` 0 命中。
- 客户端 9.9MB 内 `C2S_85` 只有枚举常量、**零发送点**；`cangPinSJMap` 只有 85 与 **49** 两个写入点，
  而 49 已用 `blankCardsj()` 把同 313 行同值灌进 verNum 0/1 两个桶。
- 缺行不崩：`CangManager.getCangpinSJByTempId` 全 `?.` 后 `||null`；`CangPingShouJiView` 用
  `(…?.num)??0 / (…?.status)??0` ⇒ 缺行 ≡ num0/status0，与 313 行全 0 的显示完全相同。
- 收益：−313 帧 / −7,889 B 每登录，少 313 次桶内 `sortCardjItem` 重绘。

## 5. 验收

```
node tools/check-arena-rank.mjs --unit                                  16/16 PASS
TABLE=hot PORT=9100 node tools/check-arena-rank.mjs                     21/21 PASS
TABLE=old PORT=19100 node tools/check-arena-rank.mjs                    21/21 PASS
TABLE=hot PORT=9100 node tools/check-arena-pvp.mjs                      36/36 PASS ×2
TABLE=hot PORT=9100 node tools/check-arena-signup.mjs                   12/12 PASS
TABLE=hot PORT=9100 node tools/check-arenacross.mjs                     33/33 PASS
TABLE=hot PORT=9100 node tools/check-arena-buy.mjs                      16/16 PASS
TABLE=hot PORT=9100 node tools/check-halfyearcangpin.mjs                23/23 PASS
TABLE=hot PORT=9100 node tools/check-combatlog.mjs                      23/23 PASS
node tools/check-coverage-hot.mjs       VERDICT=COVERAGE_GATE_GREEN（s2c 822 >= 807）
```

## 6. 诚实边界（与官服的残余差异）

1. **score 曲线不同**：本服仍是 `fitScore(lv)=1000+lv*20`（保护 arenapvp 胜负判据与既有断言），
   官服实测 45..983。机器人分数按官服区间生成，所以真人恒排在机器人之上；官服是混排。
   ⇒ 若要逐字节对齐，需要先把本服 PvP 积分改成官服的赛季分经济，属于独立一轮的工作。
2. **机器人 playerInfo 不带装备/技能**（`equipList`/`skillList` 为空）：官服机器人是带全套装备的
   满配假人（单行 21–34 KB）。本服不伪造装备数据，因此单帧约 76 KB 而非官服 1.28 MB。
   客户端 `showPlayer` 对每件装备都走 `t(undefined, PART)` 守卫，空装备列表不会崩（渲染为默认外观）。
3. **myRank/myScore 恒 -1**：与官服一致，但意味着客户端本服竞技场显示「未上榜」。这是官服行为，
   不是缺陷；若将来做真本服赛季榜，应改成真值并同步改这 4 条断言。
