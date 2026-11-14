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
