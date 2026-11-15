# 副本房间家族（大秘境 / 木桩 / 伙伴）热更表落地

第 81 轮交付。范围＝客户端 FubenRoomDlg / FubenApplyDlg / FubenCreateRoom2Dlg / XunlianDlg(木桩) 会发的 23 个 C2S，
另有 2 个 OLD 家族的老号（322 普通副本房申请、794/796 大秘境审批/切换加入方式）一起补齐。

## 消息表

| C2S | req | resp | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 782 | CreateMjRoom | Room | FubenCreateRoom2Dlg 建房 | 建房（ceng 夹到 FubenConfig.maxCeng，非秘境图强制 0），**房态推送号写死 303** |
| 783 | JoinRoom | — | FubenRoomDlg btn4/btn7 | 带密码/直接加入 → applyToRoom |
| 784 | KickRoom | — | FubenRoomDlg btn2 退出 | 自己退出（房主退出＝解散） |
| 785 | IdMsg{str roomId} | — | btn6 申请（大秘境） | 写 applies + 扇 303 + 推 786 给房主 |
| 786 | IdMsg{str roomId} | ApplyRoom | FubenApplyDlg.reqApplyData | 申请列表（playerInfo=applicantsOf） |
| 787 | RoomConditions | RoomList | FubenMeetingView tab3 集结 | 房间列表（按 mapId 过滤） |
| 791 | KickRoom | — | btn0 解散 / btnTi 踢人 | 无 playerId＝解散（扇 308），有＝退出或踢人 |
| 794 | IntStrMsg | — | FubenApplyDlg.onCheckApply/onCheckAllApply | 大秘境审批：0 同意（dealApplies 入队）/1 拒绝；strValue 空＝全量 |
| 796 | IntStrMsg | IntStrMsg | FubenApplyDlg.onToggleEvent | 切换 join（0 自由加入 / 1 申请加入），**必须回显 intValue** |
| 797 | StartGame | — | btn3 开始（大秘境） | 置 startedAt/join=1 + 扇 S2C_797 + 房态 |
| 322 | IdMsg{str roomId} | — | btn6 申请（普通副本房） | 与 785 同链 |
| 327 | — | Partners | FubenRoomDlg.refresh → FubenHuobanView | 伙伴列表（普通房） |
| 1072 | — | Partners | 同上（木桩房） | 伙伴列表（木桩），载荷与 327 完全一致 |
| 200 | IntMsg{it scene} | SkillYuSheList | FubenHuobanItem 技能方案 | 技能预设；房间里已有佣兵时只回这些佣兵 |
| 328 | IntStrMsg | — | 伙伴加入按钮 | 伙伴入队（robots）+ 记方案序号 + 扇 303 |
| 329 | IdMsg{str 伙伴id} | — | 伙伴移除按钮 | 伙伴离队 |
| 334 | IntStrMsg | — | 方案点击（普通房） | 写 skillPrograms 下标 |
| 1081 | IntStrMsg | — | 方案点击（木桩） | 同上 |
| 341 | IdMsg{str mapId} | Int2Msg | FubenCreateRoom2Dlg.getIsOpenTeamMode | it1=我在该图房间的人数（客户端 it1<5 才提示还差人） |
| 1071 | IntMsg{it 5} | MzTeam | XunlianDlg.openTeamFubenMuZhuangView | 木桩队伍（**MzTeam 就是木桩房间**，没有独立房态） |
| 1073 | IntStrMsg | MzTeam | 木桩加伙伴 | 队伍加伙伴，回最新队伍 |
| 1074 | IntStrMsg | MzTeam | 木桩移出伙伴 / 踢人 | 移出，回最新队伍；成员清空时计时与 mzId 归零 |
| 1075 | StartGame | — | 木桩开始 | 计时开始 + 给同玩家所有连接 push S2C_1075 |

## 三条不变量（踩过的坑）

1. **S2C_303 与 S2C_703 不能混**。组队副本房间（702 建）走 `roomPushId()`＝HOT 703 / OLD 303；
   而 FubenRoomDlg（大秘境/普通副本）**不管协议表只监听 S2C_303**。所以 RoomState 增 `pushId?`，
   782 建房写死 `pushId: 303`，`broadcastRoom` 改成 `room.pushId ?? roomPushId()`（server/src/index.ts:4451）。
2. **MzTeam 就是木桩房间**。木桩（mapId `fxlc1001`）没有 RoomState，队伍全在 fubenroom.ts 的 `mzTeams`；
   `time` 未开打回 `'300'`（客户端 `startTimer(Number(time))` 当秒数倒计时），开打后回已过秒数。
   队伍清空必须把 `startedAt`/`mzId` 一起归零，否则二次进木桩直接是「已开打」。
3. **Partners.skillPrograms 与 players 必须同长同序**（客户端按下标取方案列表），
   且伙伴的 ViewPlayer 必须来自 `rooms.partnerPlayers()`（内部按佣兵字段构造），
   不能拿 `playerview.viewPlayerOf(partnerCatalog()[i])` —— 后者读 `p.items` 会抛 TypeError。

## 诚实边界

- 木桩 Boss 战（1076/1077/1078/1079/1080）不在本轮；1075 只置计时与推送，不打伤害。
- 大秘境层数只做夹取与回显，不下发怪物波次/掉落；宝箱 343/727（CopyBoxList）与 777/781/803（DaMiJingInfo）留下一轮。
- 341 的 it1 是「我在该地图房间里的当前人数」，不是上限；客户端同时用 `guildBattlePlayers` 之类的配置做上限判断。
- 审批（794）与普通房 312 共用 `dealApplies`：申请人按最小信息补进 members，名字等由 703 回填给本人。

## 复现

```bash
node tools/check-fuben-room.mjs --unit                     # 29 断言
PORT=9106 PROTO_DIR=hot WORLD_FILE=/workspace/.tmp/fb81/world.json \
  node --experimental-strip-types server/src/index.ts &
PORT=9106 WORLD_FILE=/workspace/.tmp/fb81/world.json node tools/check-fuben-room.mjs   # 84 断言
```

探针前置会先解散自己带 `leaderId===self` 的房间、并清空 rb-tf-1/2/3 的木桩队伍，所以可以反复跑。
