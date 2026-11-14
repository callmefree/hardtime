# 帮派（公会）

## 协议

| msgId | 请求 → 响应 | 说明 |
|---|---|---|
| 233 | 无请求体 → `ShowBangPaiInfoResp` | `guildId` 非空 = 已入会；`count` 非 0 时客户端才吃 `list`（申请列表） |
| 234 | 服务端推送 → `BangPaiInfoChangeResp{otherCount,lv,info,money}` | 建会/改公告后补推 |
| 237 | `Str2Msg{strValue:帮派名, strValue2:公告}` → 无响应 | 创建后推 233 + 234 + 11（`net_guild_id/name`） |
| 240 | `IntStrMsg{intValue:页码, strValue:自己id}` → `MemberListResp{time, list[BangPaiMemberBuilder], Information[]}` | 成员列表 |
| 250 | 无请求体 → `BangPaiApplyResp{list[BangPaiApplyList]}` | **必须非空**：`dealMsg_250` 直接读 `e.list`，`e` 为 null 会崩 |
| 274 | 无请求体 → `BangPaiBossListResp{bossInfo[BangPaiBossInfo]}` | 帮派 Boss |

`hasGuild()` 的实现是 `isNotEmpty(netData.getString(net_guild_id))`，所以 `net_guild_id=20002` / `net_guild_name=20003` **必须进登录属性**，否则客户端永远认为没帮派。

## 关键 bug：两个 233 handler

`server/src/index.ts` 里曾经有**两个** `233:` —— 后面那个是早期的占位实现（写死 `info:'单机模式未加入帮派'`）。对象字面量里**后键静默覆盖前键**，所以 `server/src/guild.ts` 那套完整实现（建会、成员、申请、帮派 Boss）一直没生效，客户端永远显示「未加入帮派」。

删掉占位块后恢复。这是本项目第二次踩同一个坑（第一次是 `53/682/684` 重复），已加检查项：

```bash
python3 - <<'PY'
import re,collections
s=open('server/src/index.ts').read()
ks=re.findall(r'^  (\d+):', s, re.M)
print([k for k,c in collections.Counter(ks).items() if c>1])
PY
```

## 实现

- `server/src/guild.ts`：`newGuild(p,name,notice)`（id `g<base36>`、lv1、20 人上限）、`memberOfPlayer(p)`、`memberBuilder(m)`、`guildInfoPayload(p)`（无帮派时回 `limitLv:10` 与提示文案，不是空包）、`DEMO_APPLY`（一个演示申请者，避免 250 空 repeated 编码成 0 字节）。
- `PlayerRecord.guild?: GuildState{id,name,lv,money,notice,members[]}`，随 `world.json` 持久化。
- 登录属性补 `20002/20003`（见上）。

## 验证

探针 `tools/probe-guild.mjs`（幂等：存档里已有帮派就跳过创建）：

```
233 before -> guildId='gg7sgpt' info='欢迎加入'
     （存档里已有帮派，跳过创建步骤）
240 -> members=1 first=定心丸千雁 rank=1
250 -> applies=1 first=想入会的旅人
274 -> boss=1 map=m1003
PASS guild
```

真机：主城建筑「公会」≈**(287,200)** → 面板标题「公会详情」、徽章 **晨曦公会 Lv.1**、成员数 `1/20`、公告「欢迎加入」、成员行「定心丸千雁 · 等级 50 · 战力 2000 · 状态 正常」，底部 `公会捐献 / 入会申请 / 退出公会`，页签 `详情 / 活动 / 仓库 / 技能 / 列表`。

服务端日志对应：

```
<- C2S_250 ?? uuid=0 bytes=0
<- C2S_233 ?? uuid=0 bytes=0      → GUILD INFO 晨曦公会
<- C2S_240 IntStrMsg {"intValue":0,"strValue":"gg7sgpt"}
```

## 子功能（捐献 / 动态 / 审批 / 设置 / 退出）

| msgId | 请求 → 响应 | 语义（来自客户端消费者） |
|---|---|---|
| 239 | `IntMsg{it:10002 绑金 / 10004 绑钻}` | 捐献；`GuildJuanXianUI` 用 `sendMsgCallBack` 且回调只看 `code`，**msgmap 里没有 `S2C_239` 类型** |
| 258 | 无请求 → `JuanxianResp{money, count[Int2Msg], list[Int2StrMsg]}` | `count` 的 `it1`=货币、`it2`=今日剩余次数；`list` 是捐献记录（`strValue` 名字 / `intValue` 数量 / `intValue2` 货币），客户端会 `reverse()` |
| 259 | 无请求 → `Str2MsgList{list:[{strValue:名字, strValue2:贡献}]}` | 捐献排名，客户端自己按 `strValue2` 降序排 |
| 263 | `IntMsg{it}` → `GuildLogInfo{list[GuildLog]}` | 帮派动态；`eventId` 必须在 `bangpai_diarys` 白名单里，`eventParam` = **13 位时间戳 + "," + 参数串**（客户端 `t.substring(0,13)` / `t.substring(5)` 拆） |
| 248 | 无请求体 | 退出帮派，成功后推 233（无帮派）+ 属性清空 |
| 249 | `Int2Msg{it1:auto, it2:limitLv}` → `Int2Msg` | 自动收人开关与入会等级门槛 |
| 251 | `IntStrs{id:0 同意 / 1 拒绝, strs:[申请者id]}` → `IntStrs` | 审批；成功后推 250 + 240 |
| 237 | `Str2Msg` | **同一个 id 两用**：没帮派时是「创建」（`strValue`=帮派名、`strValue2`=公告）；已有帮派时 `GuildInfoView.onSave` 发的是「改公告」（`strValue`=公告、`strValue2`=guildId） |

### `ctx.ack()`：给「没有响应类型」的回调兜底

`C2S_239` 这类请求在客户端是 `sendMsgCallBack`，回调只看 `code`，但 `proto/msgmap.json` 里**根本没有 `S2C_239`**，`ctx.send(239, …)` 会打 `!! encode S2C_239 failed: no response type for msgId 239` 然后静默丢帧，客户端按钮就永远不响应。

给 `Ctx` 加了 `ack(msgId, uuid)`：直接发一帧 `code=0`、**载荷 0 字节**的帧，不走编码器。凡「只有回调、没有响应结构」的请求都用它。

## 真机验收

公会面板（主城「公会」建筑 **(287,200)**）：`2/20` 成员、帮派资金 `1000`、成员行「定心丸千雁 50 战力 2000 周捐献 100」「想入会的旅人 8 1200 0」。

点「公会捐献」→ 捐献面板：

- 捐献排名：1 定心丸千雁 **100**、2 想入会的旅人 0（我们 258/259 下发）
- 捐献记录：**定心丸千雁捐献了1000绑金**
- 两个按钮：绑金捐献 500（贡献 +50 / 资金 +500）、绑钻捐献 50（贡献 +250 / 资金 +500）

服务端日志：`<- C2S_250` → `<- C2S_259` → `<- C2S_263 {"it":0} ×2` → `<- C2S_258 uuid=148` → `GUILD DONATE LOG money=1 gold=0`。

## 仓库 / 技能 / 列表 / 帮派 Boss（265–276）

| msgId | 请求 → 响应 | 实现 |
|---|---|---|
| 264 | 无请求 → `PushMessageResps` | 与 356 同形状的系统欢迎语（空 repeated 会编码 0 字节） |
| 265 | 无请求 | **客户端 `respProtoMap` 里没有 265**，任何载荷都解不出来 → 用 `ctx.ack` 回空帧 |
| 266 | 无请求 → `IntStrMsgList{list:[{strValue:技能id, intValue:等级}]}` | 读 `guild.skills`，空时给一条 `{1,0}` 占位 |
| 267 | 无请求 | 一键申请入会，`ctx.ack` |
| 268 | `MoveEquipReq{Id:uuid, type:0 存入 / 1 取出}` → `MoveEquipReq` | 在 `p.items(bag 0)` 与 `guild.store(bag 8)` 之间搬；随后推 `S2C_10` + `S2C_270` |
| 269 | `IdMsg{str:uuid}` → `IdMsg` | 摧毁（背包或仓库都认），推 `S2C_10.delList` |
| 270 | 无请求 → `ItemsResp{weidu, items[]}` | 帮派仓库列表 |
| 271 | `IntStrMsg{intValue, strValue:mapId}` → `IntStrMsg` | 领取帮派 Boss 奖励，原样回显 |
| 272 | `IdMsg{str:mapId}` → `IdMsg` | 领宝箱，`ctx.ack` |
| 273 | `IdMsg{str:mapId}` → `IdMsg` | 客户端 `respProtoMap[273] = IdMsg`（**不是 ArenaRankInfo**），回显 `str` |
| 275 | `IdMsg{str:mapId}` → `ArenaRankInfo{arenaRankPlayer[], myRank, myScore}` | 自己 + 一个机器人 |
| 276 | `IdMsg` → `BangPaiBossLog` | 走通用兜底（`logs` 为空时整帧不发） |

注意 `msgmap` 的 `resp` 与客户端 `respProtoMap` 有两处不一致：`273 → IdMsg`、`265` 无映射。这类「服务端以为在发、客户端解不出来」的错位只能靠读 `client-js/MessageProto.ts` 的 `respProtoMap.set()` 才能发现。

## 验收

探针 `tools/probe-guild.mjs`（`KEEP=1` 保留帮派）：

```
264 -> push=1
265 -> ack
266 -> n=1
270 -> n=0
268 -> storeIn ok
268 out -> ok
271 -> echo=m1003
273 -> echo=m1003
275 -> rank n=2 my=1
PASS guild
```

真机：捐献面板与成员列表已验收（见上）；**仓库/技能页签的 UI 路径未验收**（角色存档停在地图 `f1001`，从副本里进不了主城公会，协议侧已由探针证明）。
