# 第 286 轮诚实边界（r286 / goal round 2）

本轮目标（goal `goal-1cc3b93b-a43f-4ba1-9d9a-623fe13a467b`，契约见 m12195/m12670）：把 S2 核心战斗闭环的自服实现打通到真机可见——具体是 r285 遗留的「自动战斗不出手、怪物血量恒满」。

结论：**根因已定位并在服务端修掉，真机自动战斗发 C2S_111 → S2C_111 伤害 → 怪物死亡 → DROP 掉落 → 客户端拾取提示 → 重登背包仍在**，全链跑通。

## 1. 范围

- 只改服务端（`server/src/mzstat.ts`、`server/src/index.ts`），**不改客户端**；真机用的是 r283 的基线补丁包（`/workspace/.tmp/r282/index.patched.js`，md5 `9ce72108e2b94a2e58dc19eb719c2332`），本轮只在该包上打**临时注桩**做取证，取证完已逐字节还原（`/workspace/.tmp/r286/restore-client.sh` + `md5sum` 复核）。
- 未触碰官服账号，未新增录包；官服口径全部来自既有夹具 `captures/official/20261124-s1/frames.jsonl`（离线 protobuf 解码）。

## 2. 代码改动

### 2.1 技能来源：按职业补全，不再硬覆盖

- `server/src/mzstat.ts` 新增 `vocationSkillIds(vocation)`（`mzstat.ts` 内 wrap `skillsOf`），供 index 侧按职业取技能 id。
- `server/src/index.ts` 新增 `ensureVocationSkills(p)`（约 `index.ts:15071`）：按 `p.vocation` 把该职业 1 级技能补进 `p.skills`，并保证含普攻 `10000`；`pushSkills` 里原先的 `p.skills = [{id:'10004',lv:1}]` 硬覆盖删除，改为先 `ensureVocationSkills` 再全量下发 `S2C_193`（每行 `type: 1`）。

### 2.2 快捷栏（skillQuick）预置与迁移

登录时若 `p.skillQuick` 为空 / 含不可用技能 / **全部 auto=0**（历史存档特征），按「本职业技能 rank 0 → 其他职业技能 rank 1 → 普攻 10000 最后（rank 2）」重建，`auto` 取 `id==='10000'?0:1` 并落盘，日志打 `SKILLQUICK seed` 或 `SKILLQUICK migrate auto n=<n>`。

### 2.3 S2C_196 的 auto 语义（关键）

`pushSkills` 登录时下发的 `S2C_196` 保留（本地验收契约 quickbar U8b/U8c 要求它回灌真台账），但 `auto` 语义改对。客户端 `client-hot/SkillManager.ts` 的 `skillOrderUseResp(e)` 是逐字的：

```js
e.skillQuick) for(let t=0,l=e.skillQuick.length;t<l;t++)
  C.playerData.skillInfo[e.skillQuick[t].skillId] &&
  (C.playerData.skillInfo[e.skillQuick[t].skillId].type=e.skillQuick[t].auto);
```

即 **196 的 `skillQuick[].auto` 会被直接写进 `skillInfo[].type`**，而 `updateAutoSkillList()` 只收 `checkSKillIsAuto`（`1==i.type && i.id==e`）为真的栏位。我们此前在 196 里发 `auto=0`，于是刚被 `S2C_4/S2C_193` 写成 `type=1` 的技能又被刷回 0 ⇒ `autoSkillList` 空 ⇒ `getAutoUseSkillId()` 恒 0 ⇒ 自动战斗每 600ms 空转、一个 C2S_111 都不发。

官服夹具口径（`captures/official/20261124-s1`，离线解码）：`S2C_4.skillQuick` 7 格 **auto 全 0**，`skills` 10 条 `type` 全 1；整个登录过程 **0 条 S2C_196 / S2C_188 / S2C_189**。即官方从不靠 196 打开自动战斗，全靠 `S2C_4.skills[].type=1` 撑住 `autoSkillList`。

处理：**登录 196 与 196 handler 回包都把 `auto` 归一为「非默认技能=1、默认技能 10000=0」**，于是 196 落到客户端后写进 `skillInfo[].type` 的就是 1，与官服的等效结果一致；同时保留 196 通道满足本地验收契约。这是本仓库相对官服的 **P2 差异（多一帧 196）**，已记入 §6。

## 3. 取证链（真机三级注桩，均已回滚）

| 级 | 注桩文件（临时改设备包） | 输出 | 结论 |
| --- | --- | --- | --- |
| 1 | `patch-client-atkdbg.py` → md5 `206cb2e15b4ab246e445c91862dd12f3` | `ATKDBG mov=false tid=null af=false near=Mb1003005-s3` | 找怪与 `startAutoFight` 都正常，推翻「找不到怪」 |
| 2 | `patch-atk2.py` → md5 `de9228511fd79ef317511b7d69952dbe` | `ATK2 auto=0 rel=[20002,20001] bar=["20002","20001"]` | 技能可释放、栏位已含技能，但 `getAutoUseSkillId()` 仍 0 |
| 3 | `patch-atk3.py` → md5 `f3c742efabc44630fd7d24e5dfd521b1` | `ATK3 auto=0 asl=[] t=["10000:1","10004:1","20001:0","20002:0","20003:1"]` | **autoSkillList 空 + 栏位技能 type 被清 0** ⇒ 锁定 196 覆写 |

修好后同一注桩输出 `ATK3 auto=20001 asl=[20002,20001] t=[...20001:1,20002:1...]`。

## 4. 真机验证（MuMu 192.168.1.223:5555，自服 9100）

- 角色：`pmwur6ftbfx` 落花无相依 Lv15 法师，地图 m1003（曙光森林）。
- 协议链（traffic 解码）：`C2S_111 {skillId:'20002001', targetId:'Mb1003005-s3', startSing:-1}` → `S2C_111 actors[{id:'Mb1003005-r419q', curHp:76, hurt:52, attackResult:1, death:0}]` → 24 → `0` + `death:1` → `DROP Mb1003005 money=8 items=I0110107x2×2`。
- 量化：一轮内 12 帧 C2S_111 / 12 帧 S2C_111 / 4 次 DROP；金钱 14→149；`exp` 6→8；背包堆叠 I0110107×9、I0110206×4。
- 客户端可见（截图 `/workspace/.tmp/r286/d2_b.png`、`fight3_b.png`）：怪物血条 `0/128`、伤害数字 108/52、拾取提示「获得: 暗金×9 / 银金×18 / 伊雷斯朗斯×1」、技能格冷却「5秒」、小地图红点。
- 断线重连（DoD ③）：`am force-stop` → `18:10:25 SAVE on close player=pmwur6ftbfx map=m1003 at 148,39` → 重登位置 (148,39)、金钱 69 保留、背包走 `S2C_8`（登录 11 帧，`S2C_8 weidu 0 items 3` 含 I0110107/I0110206）。
- logcat 全程无 `JS: .*(TypeError|is not a function|Cannot read|undefined)`。

## 5. 本轮修掉的缺陷

| 级别 | 缺陷 | 处置 |
| --- | --- | --- |
| P0 | 自动战斗零出手（怪物血量恒满、无 C2S_111） | 已修（§2.2/§2.3），真机验证 |
| P1 | 登录时 196 覆写 skillInfo.type，与官服口径相反 | 已修（删除 + handler 归一） |
| P1 | `p.skills` 硬覆盖成单一 10004，法师无本职业技能 | 已修（`ensureVocationSkills`） |
| P2 | `S2C_4.items` 为空曾被误判为「背包不持久化」 | 口径纠正：官服 AuthPlayer.items 只是选角预览，背包真源是 `S2C_8`，已有 11 帧 |
| P1 | 本轮自造的回归：登录栏位「没本职业技能就重排」冲掉玩家上传快照 | 已修（判据改为「栏位为空才 seed + 全 0 才迁移 auto」），quickbar e6/e9/e10、rd_items 3A.7 恢复绿 |
| P1 | `S2C_193.skillList` 首行变成普攻 10000，rd_items 4.1 读 `list[0].cdTime` 恒 0 | 已修（10000 固定排末行） |

## 6. 遗留边界（诚实记录）

1. **伤害数值未走官方公式**：`progress.ts:16 statsOf` 是本地设计值（官方无玩家等级/属性表），`combatstat.ts:97 ARMOR_K=300` 是自拟常数，MonsterData 的 `pDefense/magicDefense1-6` 列仍未接入 ⇒ 52/108 这类伤害数字与官服不可比，只保证「血量归零→死亡→掉落」的因果闭合。
2. **S2C_201 缺 dir**、**AOI 对有 `OFFICIAL_POINTS` 的图仍全塞一帧**（r285 遗留，未修）。
3. **死亡/复活面板口径未对拍**：客户端有 60s 复活面板（`S2C_22 ReliveReq{type:1}`），本轮只验证了死亡 → 复活可走通，未逐字段对拍官服。
4. **掉落表是自拟**：官方 601 表无任何掉落表，`server/data/drops.json` 是我们按地图/怪种拟的（round-284-boundary §2 已记），本轮未扩表。
5. **快捷栏迁移是启发式**：判据「全部 auto=0 即迁移」对官服原生存档不成立（官服本来就全 0），只对**我们自己的历史存档**做一次性修复；新存档走 seed 分支。若将来要与官服存档互通，需要另一条显式迁移路径。迁移只改 `auto`，**不动玩家上传的 index/skillId**（玩家快照是权威，r286 修过一版把快照冲掉导致 quickbar e6/e9/e10 与 rd_items 3A.7 全红）。
6. **登录多一帧 S2C_196**：官服登录 0 条 196，我们仍下发（auto 已归一），纯 P2 噪声，不影响客户端行为。
7. **`S2C_193.skillList` 行序变了**：现在含 10000 普攻 + 本职业全部 1 级技能（5 行），10000 固定在末行；老存档里被上一版 `unshift` 到队首的 10000 会在登录时挪到末尾一次。rd_items 4.1 依赖「首行是玩家原有技能」验证 CD 台账，行序因此有契约含义。
8. **注桩仅用于取证**：客户端包已还原到基线 md5（`9ce72108e2b94a2e58dc19eb719c2332`），仓库内无任何客户端改动。

## 7. 下轮计划

- 补 S2 剩余：MonsterData 防御列接入 + `ARMOR_K` 参数化（须全量验收回归），复活面板字段对拍；
- 或直接进 S3（背包 S2C_10 增删改 → 穿脱装备属性重算 → 商店买卖 → 邮件领取），因 S3 静态表与客户端 UI 都已就绪。
