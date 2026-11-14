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

**未完成**：游戏内角色骑马的外观还没验证 —— `net_mountId` 已发、`showId` 已回，但截图里角色仍是站姿。下一步查 `MountManager` 消费方（角色渲染 `roleComp.showPlayer({mountId})` 或 `ThingManager` 的坐骑节点）以及 `so_mountsystem` 面板入口。

## 6. 顺带修的两个 bug
- `ctx.log(...)` 写成 `log(ctx, ...)` → `handler C2S_683 threw ReferenceError: log is not defined`（`server/src` 里日志助手挂在 `Ctx` 上）。
- `ErrorMsg{errorNum:0, param:[]}` 编码后 0 字节 → 整帧被服务端 try/catch 静默丢弃，表现为「点了没反应」。目前错误提示仍不可见，需要找一个真实 `errorNum` 才好在客户端弹 toast。
