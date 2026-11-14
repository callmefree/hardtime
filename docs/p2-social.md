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

## 二、好友（371–377 / 380）

| 方向 | 消息 | 说明 |
|---|---|---|
| C2S 377 | 无请求体 | 拉列表；**响应是嵌套单体，之前被 `GENERIC_SKIP` 跳过** |
| S2C 377 | `HaoYouListResp{blacklist,friendlist,LianxiRen}` | 三个列表都是 `HaoYouBuilder{id,name,lv,guildName,vocation,isOnLine,serverId,currSkillIndex,zhanli,touxiang}` |
| C2S 371 | `IntStrs{strs:[id], id}` | 加好友（id=1）；响应 `AddHaoYouResp{id,type,info}`，`type 0` = 直接成为好友 |
| C2S 375 | `IntStrs{strs:[id], id:2}` | 同意申请；响应 `HaoYouDealResp{…,type:1}` |
| C2S 373 | `IntStrMsg{strValue:id,intValue:1}` | 删好友；响应 `IntStrMsg` |
| C2S 374 | `IntStrMsg` | 移出黑名单 |
| S2C 380 | `Int2StrMsg{strValue:id,intValue:FriendType,intValue2:isOnLine}` | 上下线通知 |

实现：

- `server/src/social.ts`：`DEMO_FRIENDS`（`夜风行者 lv12` / `月下独酌 lv23`）、`ensureFriends(p)`（首次访问时写入存档）、`friendPayload()`、`makeFriend(id)`（未知 id 造一个占位档案）；
- `server/src/store.ts`：`PlayerRecord.friends?: FriendRecord[]`；
- `server/src/index.ts`：`377 / 371 / 373 / 374 / 375 / 376 / 380` 七个 handler；并把 `377` 从 `GENERIC_SKIP` 里移除。

验证：

- 探针 `tools/probe-friend.mjs`：`377` 拿到 `f-npc-1/夜风行者/lv12/on1`、`f-npc-2/月下独酌/lv23/on0`；`371` 加 `f-demo-x` → `type:0` + info；`375` 加 `f-demo-y` → `type:1`；`373` 删除后列表剩 3 人 → `PASS friend`；
- 真机：登录时客户端自动发 `C2S_377`（uuid=119），服务端回 `HaoYouListResp bytes=254 / FRIEND LIST n=3`，`[PAT]dispatch` 计数 0；
- `FriendsDlgUI` 的独立入口尚未找到（`LayerManager` 里注册了 `social/FriendsDlgUI`，`SocialManager` 只在收到好友申请时拉起），加好友的实际入口是玩家菜单 `PlayerMenuTips` 的「加好友」按钮。
