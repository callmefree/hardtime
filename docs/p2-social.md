# 社交：聊天与好友（P2）

## 一、聊天（351 / 352 / 356）

协议（`client-js/ChatManager.ts`、`ChatDlg.ts`）：

| 方向 | 消息 | 说明 |
|---|---|---|
| C2S 351 | `LiaotianReq{idx,type,msg,name,svrId,playerId,voiceTime,voiceUrl}` | `sendChat()` 发，**`sendMsgCallBack` 必须回显 uuid** |
| S2C 352 | `LiaotianRes{type,idx,status,time,msg,senderGm,senderVip,senderLv,senderVoc,senderSex,senderId,senderName,senderSvr,targetId/senderTouxiang…}` | 频道消息本体，广播 |
| C2S 356 | 无请求体 | 登录后取离线推送队列 |
| S2C 356 | `PushMessageResps{repeated LiaotianRes pushMessage}` | 空列表会编码成 0 字节 → 客户端当 null 崩，所以必须给至少一条 |

频道枚举 `CHANNEL_TAG{CURRENT:0,WORLD:1,GROUP:2,GUILD:3,PRIVATE:4,ALL:5,MARKET:6}`；单条上限 `CHAT_CONST.CHAT_MAX_LEN=140`；15 级才开聊天。

服务端（`server/src/index.ts`）：

- `const liveCtxs = new Set<Ctx>()`，连接时加入、`ws.on('close')` 移除；
- `351` 组装 `LiaotianRes`（发送者取 `ctx.player`），**广播给所有在线连接**：自己回显 uuid、别人 uuid=0；
- `356` 回一条系统欢迎语（顺便解决「空 repeated 编码 0 字节」的坑）。

真机验证（MuMu 900×1600）：

- 聊天入口是左侧悬浮气泡按钮，面板左列 `世界 / 公会 / 私聊`；
- 登录后立刻能看到 `356` 的系统消息：「[世界] lv.1 系统 欢迎回来，定心丸千雁。世界频道已开启。」；
- 输入框 `(409,1541)`、发送按钮 **(795,1553)**；发送后服务端日志
  `<- C2S_351 LiaotianReq uuid=139 bytes=27 {"type":1,"msg":"hello from local server"}` +
  `CHAT type=1 定心丸千雁: hello from local server`，客户端右对齐自己气泡并显示 `lv.50 定心丸千雁 [世界]`。

## 二、好友与黑名单（371–377 / 380）——第 223 轮去假数据后

| 方向 | 消息 | 说明 |
|---|---|---|
| C2S 377 | 无请求体 | 拉列表；**响应是嵌套单体，之前被 `GENERIC_SKIP` 跳过** |
| S2C 377 | `HaoYouListResp{blacklist,friendlist,LianxiRen}` | 三个列表都是 `HaoYouBuilder{id,name,lv,guildName,vocation,isOnLine,serverId,currSkillIndex,zhanli,touxiang}` |
| C2S 371 | `IntStrs{strs:[id], id}` | `id=1` 加好友（只回 `type:1` 申请已发出 + 推 372 给在线被申请人）、`id=0` 拉黑 |
| C2S 373 | `IntStrMsg{strValue:id,intValue}` | `intValue=0` 移出黑名单、`intValue=1` 删好友（只有真删掉才推 354 清聊天行） |
| C2S 375 | `IntStrs{strs:[id], id}` | `id=1` 同意申请（双向写好友）、`id=2` 拒绝 |
| C2S 374 / 376 / 380 | — | **没有 C2S 请求类型**（两版 msgmap 的 `req` 都为空），handler 只回 `null`+code -1 保帧；移黑名单真实走 373 `intValue=0` |
| S2C 380 | `Int2StrMsg{strValue:id,intValue:FriendType,intValue2:isOnLine}` | 上下线通知（uuid=0 推送） |

数据模型（`server/src/store.ts`）：`PlayerRecord.friends?: string[]`（只存真实玩家 id）、`blacklist?: string[]`；旧的 `FriendRecord` 快照接口已删除——**好友是关系，不是档案**，展示时按 id 查 `PlayerRecord`。

`server/src/social.ts`（89 行，无 `ctx.send`）：

- `bindSocial(resolve, online)`：注入 `world.byId` 与在线集合，避免循环依赖；
- `isLegacyFakeId(id)`：`/^(?:f-npc-|f-demo-|g-apply-)/`，只用于清洗老存档（`cleanupSocial`）；
- `friendIds(p)` / `blacklistIds(p)`：读路径归一化（过滤假 id、自己、空串、重复、world 里不存在的 id）；
- `cleanupSocial(p) → {changed, removed}`：幂等清洗，`enterRole` 里 changed 才 `world.save()`；
- `friendPayloadOf(t, online)`：`zhanli = zhanliOf(t) = 1000 + lv*20`（与公会成员/玩家菜单同口径），`serverId` 固定 `'1'`、`currSkillIndex` 0、`touxiang` 空串（无真实来源就不编造）；
- `buildBuilder(id, online)`：查不到返回 `null`，调用方 `flatMap` 跳过——不会补假档案。

关键契约：

1. **377 三个列表全空必须 `code=-1`**：空 repeated 编码 0 字节 → `server/src/frame.ts` 写 len=0 → 客户端 body 为 null → `SocialManager.reqFriendList` 读 `t.LianxiRen` 抛 TypeError；（顺带纠正旧注释：protobufjs decode 缺字段会得到 `[]`，不是 `undefined`）
2. 371 `id=0` 幂等：已在黑名单时回 `{id,type:0}` **不带 info**，否则客户端 `handleAddFriendData` 会往 Blacklist 桶再 push 一行；
3. 375 的 `lv`/`zhanli` 必须来自真实存档（最强防伪断言）；
4. 371/373 的 `id`/`intValue` 只能是 0 或 1——客户端按它选桶，回别的值当场崩；
5. 未登录一律 `-1` 且不改状态。

在线通知：`index.ts` 的 `socialBroadcastOnline(p, online)` 在 `enterRole`（上线）与 `ws.on('close')`（下线，且 `!onlineIds().has(id)` 时）各推一次 380。

验证（第 223 轮实测）：

- `node --experimental-strip-types tools/check-social.mjs` → `SOCIAL_PROBE OK pass=20 fail=0`（离线单测：旧快照转 id、假 id 过滤、cleanup 幂等、payload 字段、buildBuilder 未知 id → null）；
- `TABLE=hot PORT=9131 node tools/probe-friend.mjs` 与 `TABLE=old …` 均 `PASS friend`（双端 test1/test2：377 空列表 -1 → 371 申请 → 372 → 375 同意 → 376 → 双向 377 无假 id → 371 拉黑 → 373 移黑名单 → 373 删好友 + 354 → 371 未知 id 回 -1）；
- 已注册进 `tools/acceptance.sh`（`run friend node tools/probe-friend.mjs`，套件 101 → 102 项）。

已知缺口：Hot 表的 `friendShenqinglist/friendShenhelist/friendApplylist`（申请/审核列表）仍未下发，`FRIEND_APPLY` 只在内存 → 申请人重登后看不到自己的申请；旧表没有这三个字段，要补必须在 `PROTO_DIR=hot` 分支填。`375` 只读 `strs[0]`，客户端批量同意时其余 id 被丢弃（`FriendView.ts` 有批量发送）。
