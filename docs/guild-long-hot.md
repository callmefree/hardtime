# 公会长队 / 公会终极 Boss（热更表）：GuildLong + GuildUltBoss 两族镜像

热更表 `PROTO_DIR=hot` 下，公会长队走 **1622/1623/1624/1625/1627/1628/1629/1631/1633/1634/1637**，公会终极 Boss 走 **1802–1817** 的完全镜像号（偏移 +180）。落地前这两个号段在 `server/src/index.ts` 里一条 handler 都没有，客户端表现是：点「公会组队长队」没反应（1622 落到 `GENERIC_RESP` 反射空包，`roomData.ginfoList` 是 undefined，`renderList1Item` 直接崩）、队伍列表永不刷新（没人推 1633）、Buff 面板空白（1637 无回包）。

数据面分三层：
- `server/src/guild.ts` / `guildsync.ts`：公会本体，长队只读 `p.guild` 拿 id / members / rank；
- `server/src/guildlong.ts`（420 行）：两张常量表 + 房间模型 + 全部载荷构造器；
- `server/src/index.ts`：22 个 handler（`server/src/index.ts:2199-2223`）+ `gl*Req` 六个 helper（`server/src/index.ts:430` 起）+ `broadcastGuildLong`。

## 消息表（`proto/hot/msgmap.json` + `proto/hot/gamepb.proto`）

| msgId | 请求 → 响应 | 客户端调用点 | 服务端语义 |
|---|---|---|---|
| 1622 | `IdMsg{str:mapId}` → `GuildLongRoomInfo` | `GuildManager.onShowGuildLongTeamInfoDlg()`（`sendMsgCallBack`） | 首次访问物化公会房间；roomId = `gl-<guildId>`、mapId 取 `MTLongConstData.mapId`（真实值 `fns004`）、leaderId = 公会 `rank===1` 的成员、canReady = `startedAt?0:1` |
| 1623 | 无请求体 → `Partners` | 布阵面板「佣兵」页 | 可上阵伙伴 = `rooms.partnerPlayers()`（三名 `rb-tf-*` 佣兵），`skillPrograms` 与 `players` 同长同序；空列表客户端 showText(noHuobanTip) |
| 1624 | `IntStrMsg{intValue:1, strValue:partnerId}` → 无 resp | 佣兵页「上阵」 | 把佣兵塞进自己队空位；佣兵 id 在 **`strValue`**（不是 `str`） |
| 1625 | `IdMsg{str:partnerId}` → 无 resp | 佣兵页「下阵」 | 从自己队移除该佣兵；成功后推 1633 刷新列表 |
| 1627 | `IdMsg{str:roomId}` → 无 resp | 队伍列表「加入」 | 没有队伍就新建一支（members[0]=自己，其余 4 位空串）；满 5 队 / 已开始 / 已在房都回 `code=-1` |
| 1628 | `KickRoom{mapId,roomId,playerId:selfId}` → 无 resp | 「退出」（回调 code==0 才关面板） | 清掉自己整支队伍；队长退出 = 该队消失；空房从 Map 摘除 |
| 1629 | `KickRoom{playerId:'' 或目标 id}` → 无 resp | 「解散」/ 队长「踢出」 | playerId 空 = 解散整间房；非空 = 踢掉目标整队；非会长一律 `code=-1` |
| 1631 | `StartGame{mapId,roomId}` → 无 resp | 「开始」（仅 `leaderId==selfId` 时亮） | `glStart`：只有 `room.leaderId===selfId` 才通；置 startedAt、starts+=1，随后 canReady 变 0 |
| 1633 | `IdMsg{str:roomId}` → `GuildLongRoomInfo` | `GuildLongTeamInfoDlg.initEvent` **只监听这个号** | 房态推送（`uuid=0`）+ 手动拉取共用；客户端只在 `viewType==1`（自己已在房内）处理它 |
| 1634 | `Id2Msg{str1:gid, str2:roomId}` → `AroundPlayer{players}` | 点队伍图标看 5 个具体队位 | str1 是队伍 gid（= 队长 playerId），回该队 5 个队位（含佣兵，佣兵 ViewPlayer 带 masterName） |
| 1637 | 无请求体 → `GuildLongBuff` | `GuildLongBuffDlg.refresh()` | buffList 只回 `MTLongBuffData.buffLv==0` 的首级行（未解锁格），endTime 是**剩余秒**、attrs 可空数组 |
| 1802 | `IdMsg{str:mapId}` → `GuildLongRoomInfo` | `GuildManager.onShowGuildUltBossTeamInfoDlg()` | 同 1622，房号 `gu-<guildId>`、mapId `fbp006`；额外下发 `freeCount = 3 - starts` |
| 1803 | 无请求体 → `Partners` | 终极 Boss 佣兵页 | 同 1623 |
| 1804 | `IntStrMsg` → 无 resp | 终极 Boss 上阵 | 同 1624 |
| 1805 | `IdMsg` → 无 resp | 终极 Boss 下阵 | 同 1625 |
| 1807 | `IdMsg{str:roomId}` → 无 resp | 加入 | 同 1627 |
| 1808 | `KickRoom{playerId:selfId}` → 无 resp | 退出 | 同 1628 |
| 1809 | `KickRoom{playerId:'' 或目标}` → 无 resp | 解散 / 踢人 | 同 1629 |
| 1811 | `StartGame` → 无 resp | 开始 | 同 1631，且把 freeCount 递减一次 |
| 1813 | `IdMsg{str:roomId}` → `GuildLongRoomInfo` | `GuildUltBossTeamInfoDlg` 只监听这个号 | 同 1633 |
| 1814 | `Id2Msg` → `AroundPlayer` | 队位详情 | 同 1634 |
| 1817 | 无请求体 → `GuildLongBuff` | `GuildUltBossBuffDlg.refresh()` | 同 1637，表换 `GuildUltBuffData` |

## 必须守住的三条载荷不变量

1. **`ginfoList` 的一项 = 一支队伍，不是一个人**，且 `vocations` 的每一项必须是 `"职业,种族"` 形态字符串（客户端 `vocations[i].split(',')` 取两个下标查职业图集，发裸职业会取到 undefined 图集名）。空队位**整项不发**（发了会多画一个空槽并崩在 split 上）。`gid` 必须等于队长 playerId —— 客户端 `findSelfTeamIndex` 就是拿它和 `selfId` 比。
2. **房态变化必须主动推 1633 / 1813（`uuid=0`）**，不能只靠对端下次发 1622 拉取：`GuildLongTeamInfoDlg.initEvent` 只 `on(S2C_1633)`，且仅在 `viewType==1` 时处理。本轮 join / quit / kick / disband / start / 上阵 / 下阵 七类变更全部走 `broadcastGuildLong` 扇出。
3. **无 resp 类型的号只能靠空 ack 帧的 code 判定成败**：1624/1625/1627/1628/1629/1631 与 +180 镜像在 `msgmap.json` 里没有 resp 类型，`encodeResp` 也无从编码 —— 成功回 `code=0` 的空载荷 ack 帧，失败回 `code=-1`。客户端 `sendMsgCallBack(1628…)` 只在 `code==0` 时关面板。

补充：`mapId` 必须用配置里的值（长队 `fns004`、终极 Boss `fbp006`）。`MTLongConstData.txt` 里 `mapId` 出现了**两次**（`fns004` 与 `fns003`），表解析必须取第一行，否则服务端和客户端拿到不同的图。

## 服务端实现要点

- **一个公会一间房**：`rooms: Map<'long:guildId' | 'ult:guildId', GlRoom>`，`roomId = gl-<guildId> / gu-<guildId>`。每队 `members` 固定 5 位（空串 = 空位，保留队位顺序，1634 才回得出「第几个格」）；最多 5 队（`GL_TEAM_MAX`）。
- **队长 = 公会会长**：`glEnsureRoom` 取公会 members 里 `rank===1` 的 id 当 leaderId（第 80 轮已修：入会成员是 `rank: 4`，不再人人都是会长）。`iszhuzhan` 与「开始」按钮都挂在它上面。
- **免费次数**：`GuildUltConstantData.challengeFreeCount=3` 减 `starts`；`freeCount<=0` 时客户端改显示 `challengeCosts` 金币消耗文案（本轮不真扣钱）。
- **Buff 面板**：`glBuffPayload` 只回 `buffLv==0` 的首级行，`endTime='0'`（不显示计时器）、`attrs: []`（客户端 `onRefreshAtt` 有 `if (t.attrs && t.attrs.length > 0)` 判空，空数组安全）。
- **视图来源**：队位里的 playerId 先在「同公会在线连接」的 ViewPlayer 里找（`guildViews`，第 83 轮从 `motaViews` 改名共用），找不到再落到 `rooms.partnerPlayers()` 的佣兵视图。
- **无公会 / 未登录兜底**：一律回 `glEmptyRoom()` 的结构合法载荷（`roomId:''`、`ginfoList: []`、`canReady: 0`），因为客户端这些面板都不判空。

## 诚实边界（本轮没做的）

- 房间是**进程内内存态**（Map），重启即清空；跨进程 / 跨公会不可见。
- **上阵伙伴只有 `rb-tf-*` 三名写死佣兵**（第 79 轮组队副本那套），玩家真实伙伴未接。
- **start 只置标记，不驱动真正的长队 / Boss 战**：1631/1811 之后没有进出图、Boss 血量、伤害榜、掉落（`fns004` / `fbp006` 的场景实体未生成）。
- **长队 Buff 升级已在第 139 轮实现**：`C2S_1638` 收的是「当前档行 id」，服务端沿 `MTLongBuffData.nextId` 前进一档并扣 10059（全表唯一材料），成功后补推 S2C_1637；`endTime` 仍恒 0（没有限时 Buff 模型）、`reCount` 恒 0。
- **1621 GuildLongInfo 仍无 handler**（客户端没有发送点，走 `GENERIC_RESP` 空包）；**1632 GuildLongRoomList 已在第 139 轮实现**（`GuildLongRommListDlg.refresh` 确实发 `C2S_1632{mapId}`，当年「无发送点」的判断是错的），房间行按 `playersNum == playerInfo.length`、`currSkillIndex` 0..2 下发。
- 第 139 轮另外补了 `1626`（伙伴技能方案台账）、`1630`（准备 + 扇 1633）、`1639`（公会/伤害/会内三榜）。
- `ready` 字段恒空数组（客户端 `btnReady` 只有属性声明、无发送点）。
- 不校验客户端传的 mapId 与房间 mapId 是否一致（只在日志里记）。
