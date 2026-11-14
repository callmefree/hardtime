# P2 · 坐骑系统（C2S_681/682/683/684）

## 1. 客户端只问两件事
`client-js/MountManager.ts` 的 `initData()`（每次进游戏都会跑）：

```js
u.sendMsg(r.C2S_684, null);                       // 无载荷
u.sendMsgCallBack(r.C2S_682, { it: 0 }, (t, e, ...) => {
  if (0 == e && t.mountIds) this.arrayMountData(t.mountIds.strs, t.showId);
});
```

- `S2C_684 StablesResp{ IdsMsg mountIds=1; int32 haveCount=2; int32 stablesLv=3 }`
- `S2C_682 StablesInfoResp{ repeated AttrTypeStatistics typeAttrs=1; IdsMsg mountIds=2; string showId=3 }`
- `IdsMsg{ repeated string strs = 1 }`

坐骑的**外观、品质、图标、属性文案全在配置 `MountSystemData.txt`（65 条）里**，服务端只需要回答「拥有哪些 id」+「正在展示哪一匹」。`arrayMountData` 里 `s.isHave = set.has(s.id)`、`showId` 命中则 `isShow = true`。

## 2. 展示/取消展示 = 骑乘开关
`client-js/MountTipDlg.ts`：`button_show` 发 `C2S_683 {strValue: mountId, intValue: 1}`，`button_cancel` 发 `{intValue: 0}`。
服务端在展示时把该坐骑写进 `mountShowId`，并推一条 `S2C_11` 带上 **`net_mountId(20054)`**；取消时发空串。

## 3. 坐骑升级
`MountSystemDlg` 的升级按钮发 `C2S_681`（无载荷），回 `S2C_681 IntMsg{it: 新等级}`；红点判定用 `maJiuLvData[lv]` 的 `trainingLevel / bindMoney / cost[1]`：

| 列 | 含义 | 例（lv1） |
|---|---|---|
| `lv` | 坐骑等级 | 1 |
| `maJiuAttrs` / `maJiuAttrsPars` | 属性短名 / 数值（`hpVal;attackStrenVal;magicStrenVal;atkPlayerHarmRate` = `10;8;8;0.005`） | 同上 |
| `bindMoney` | 消耗绑金（`money`） | 400 |
| `cost` | `I0030023,5`（雪影钉 ×5） | 同上 |
| `trainingLevel` | 驯养等级要求（玩家等级） | 30 |

## 4. 服务端实现
- `server/src/mounts.ts`：`loadMounts()/getMount()/allMounts()`（解析 `MountSystemData.txt`）、`loadMaJiuLv()`（解析 `maJiuLvData.txt`）。
- `server/src/store.ts`：`PlayerRecord.mounts?: string[]`、`mountShowId?: string`、`maJiuLv?: number`；新角色默认送 `5000001 迅捷山羊`。
- `server/src/index.ts` 新增 handler：

| msgId | 行为 |
|---|---|
| `682` | 回 `{typeAttrs: [], mountIds: {strs: p.mounts}, showId: p.mountShowId ?? ''}` |
| `684` | 回 `{mountIds: {strs}, haveCount: ids.length, stablesLv: p.maJiuLv ?? 0}` |
| `683` | 展示/取消展示 → `world.save()` + `S2C_11{20054}` + 重发 `S2C_682` |
| `681` | 校验等级/绑金/材料 → 扣除 → `maJiuLv+1` → `S2C_681{it}` + `S2C_11` |

- 登录 `S2C_3` 的属性里也补了 `{key: 20054, value: p.mountShowId ?? ''}`（否则重登后坐骑掉不下来/骑不上去）。

## 5. 验证
`tools/probe-mount.mjs`：

```
<- S2C_684 {"mountIds":{"strs":["5000001"]},"haveCount":1,"stablesLv":0}
<- S2C_682 {"mountIds":{"strs":["5000001"]},"showId":"5000001"}
<- S2C_11 net_mountId = "5000001"
<- S2C_681 {"it":1}
05:54:21 [#1] MOUNT LEVEL 0 -> 1 cost=400money + I0030023x5
05:54:07 [#1] MOUNT SHOW 5000001 迅捷山羊
```

## 5.1 「骑马外观」为什么还是没出现（本轮到这里的结论）

排查路径与证据：

1. `client-js/UserModelComp.ts` 里唯一处理坐骑的地方：
   ```js
   setMount(e,i){ if(e){ this.bodyNode.setPosition(-100,0);
     const i=m.getData(C.MountSystemData,e.toString());
     if(null==i||!i.resId) return void I.error("UserModelComp --- setMount config or resId is empty");
     this.mountRes=i.resId } else this.bodyNode.setPosition(0,0),this.mountRes="" }
   ```
   以及 `set mountRes(e){ e?(this.mountsSpineComp.node.active=!0,this.mountsSpineComp.play("mounts/"+e…)) : … }`。
   也就是说**坐骑一旦设置成功，角色本体节点会被挪到 -100**（用坐骑 spine 顶替）。而截图里角色本体清晰可见 → `setMount` 拿到的是空值。
2. 加了一次性调试补丁（`DBG_MOUNT=1 bash tools/build.sh install`，会把 `setMount` 入参打到 logcat）：
   ```
   11-14 14:02:03 D Cocos : JS: [PATCH] setMount undefined
   ```
   并且**全程只出现一次**，说明 `setMount` 只在选角/角色预览那条路径被调用，进图后的世界角色没有走它。
3. 客户端属性链路本身是通的：`NetDataManager.initMainData(e)` 里 `this.parseData(e.attrs, t)` 会把 `S2C_3.attrs` 写进 `playerData.netData`，所以 `net_mountId` 放在登录包里是对的（`traffic` 里确认 `20054 = "5000001"`）。
4. `ThingPlayer.ts` / `Thing.ts` 里没有任何 `mount` 相关代码 → 世界角色的坐骑不是这两个类负责的。

**下一步方向（已进一步收窄）**：
- `UserModelComp` 的使用方全部是**弹窗预览**：`ArenaDlg`、`FashionTips`、`FubenApplyDlg`、`FubenHuobanItem`、`FubenRoomListItem`、`GuildOtherInfoDlg`、`HofDlg` 等，没有一个是世界场景。
- `client-js/ThingPlayer.ts` 里 `mount` 关键字 **0 命中**；`client-js/ThingConst.ts` 的 Thing 类型只有 `THING_SELF/THING_USER/THING_MONSTER/THING_MONNPC/THING_NPC/THING_ITEM/THING_COLLECT/THING_TRAP/THING_DART/THING_FOLLOWER/THING_HERO/THING_NONE`，**没有坐骑 Thing**。
- 播放 `mounts/xxx` spine 的模块只有 `MountSystemDlg`/`MountTipDlg`/`MountLegendDlg`/`ShowRewardMountDlg`/`PageComponent`/`UserModelComp` —— 全是 UI。
- 推论：世界里的"骑乘外观"很可能不是独立坐骑节点，而是**服务端换发 `net_resData`（角色 spine 资源）或 `net_skin_type`/pifu** 来表达骑乘形态；`net_mountId` 只驱动 UI 与属性。要确认需要抓官方服的 `S2C_3/S2C_11` 对照（我们没有官方服凭据），或找 `MapControl`/`PlayerControl` 里对 `net_resData` 的重载逻辑。
- 结论：单机侧到此为止 —— 坐骑**数据/协议/属性/升级全部可用**，仅世界内的骑乘美术形态未还原。

**踩坑记录**：调试补丁里用 `console.log(...),const t=…` 这种逗号连接会在 `const` 前触发 `SyntaxError`（客户端直接黑屏）。注入语句一律用 `;` 分隔，改完必须 `node --check` 验证从 apk 抠出的 `index.js`。

## 6. 顺带修的两个 bug
- `ctx.log(...)` 写成 `log(ctx, ...)` → `handler C2S_683 threw ReferenceError: log is not defined`（`server/src` 里日志助手挂在 `Ctx` 上）。
- `ErrorMsg{errorNum:0, param:[]}` 编码后 0 字节 → 整帧被服务端 try/catch 静默丢弃，表现为「点了没反应」。目前错误提示仍不可见，需要找一个真实 `errorNum` 才好在客户端弹 toast。

## 6. 马厩协议 682/684（2026-11-14 补齐）

`MountManager.initData()` 在登录时发两条：

| C2S | 请求 | 响应 | 说明 |
|---|---|---|---|
| 684 | 无请求体 | `StablesResp{mountIds.strs, haveCount, stablesLv}` | `sendMsg`，只刷新角标 |
| 682 | `IntMsg{it:0}` | `StablesInfoResp{typeAttrs, mountIds.strs, showId}` | **`sendMsgCallBack`，必须回显 uuid** |

服务端直接映射存档：`mountIds.strs = p.mounts`、`stablesLv = p.maJiuLv ?? 1`、`showId = p.mountShowId`。
探针 `tools/probe-stables.mjs`：`S2C_684 {"mountIds":{"strs":["5000001"]},"haveCount":1,"stablesLv":1}`、`S2C_682` 同 ids + `showId:"5000001"`。
