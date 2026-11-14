# P2 · 邮件（151/152/153/154/155）

## 协议（全部来自 `client-js/SocialManager.ts` 与 `MailDlg.ts`）
| 方向 | id | 载荷 | 说明 |
|---|---|---|---|
| C2S | 151 | `IntMsg{it: mailType}` | 拉列表（`mailType` 1=系统，客户端 `MailDlg` 默认 1） |
| S2C | 151 | `YJListInfo{count, unreadCount, list[], mailType}` | `YJInfo{id,status,isHaveAttach,type,title,time,residueTime,fuJianType}` |
| C2S | 155 | `IntStrMsg{intValue: mailType, strValue: id}` | 邮件详情 |
| S2C | 155 | `YJInfo2{id,status,isHaveAttach,type,title,msg,resList[],itemList[]}` | 详情正文与附件 |
| C2S | 152 | `IntStrMsg{intValue: mailType, strValue: id}` | 领取单封附件 |
| S2C | 152 | `ItemsResp{weidu, items[]}` | 领到的物品（客户端 `showRewardPanel`） |
| C2S | 154 | `IntMsg{it: mailType}` | 一键领取 |
| S2C | 154 | `ItemsResp` | 同上 |
| C2S | 153 | `IntStrMsg{intValue: mailType, strValue: id}` | 删除 |

客户端 `MailDlg` 的标题走 `MailTitleAndBodyData` 配置（`getData(MailTitleAndBodyData, i.title)`），查不到时**回退成 `i.title` 原文**——所以服务端可以直接发中文字面量标题。
`residueTime` 是「剩余 N 天」的 N；`status 0/1` = 未读/已读；`isHaveAttach` 1 显示信封图标。

## 服务端
- `PlayerRecord.mails?: MailRecord[]`（`id/type/status/title/msg/items[]/createdAt/claimed`）。
- `151`：按 `type` 过滤，统计未读数，`residueTime` 固定 30 天。
- `155`：返回正文与附件，**顺带置已读并落盘**。
- `152/154`：`mailClaimItems()` 把附件写进背包（材料堆叠、装备占格），标 `claimed`，回 `ItemsResp`；`154` 把所有未领邮件一次领完。
- `153`：删除邮件。

## 验证
probe（`tools/probe-mail.mjs`）：

```
-> C2S_151 {"it":1}
<- S2C_151 YJListInfo {"count":2,"unreadCount":2,"list":[...]}
-> C2S_155 {"intValue":1,"strValue":"m-welcome"}
<- S2C_155 YJInfo2 {"id":"m-welcome","status":1,"title":"欢迎来到英雄冒险团","itemList":[...]}
-> C2S_152 {"intValue":1,"strValue":"m-welcome"}
<- S2C_152 ItemsResp {"weidu":0,"items":[{"tempId":"IE02000001",...}]}
存档 mails = [["m-welcome",1,true],["m-box",0,false]]
```

真机（主城 → 点「邮件」建筑，坐标 ≈ (524,940)）：
- 邮箱面板显示 `2/100`、`1封未读`，两封邮件分别为「宝箱补给」(剩余30天) 与「欢迎来到英雄冒险团」(已读，probe 读过)。
- 点「一键领取」(≈612,1368) → 服务端 `<- C2S_154 {"it":1}` → `MAIL CLAIM m-box 宝箱补给 -> I0050001x5` → `S2C_154` → `C2S_151` 刷新 → 客户端弹「恭喜获得」物品面板。
- 截图：`docs/shots/mail-list.jpg`、`mail-claim.jpg`。
