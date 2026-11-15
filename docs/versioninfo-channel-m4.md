# S2C_49 VersionInfo 数据通道（M4 热更表，第 75 轮）

> 结论先行：热更（1.0.482）客户端的「藏品 / 强化 / 篝火 / 天赋」四类数据**不再随 S2C_4 下发**，改由 S2C_49 `VersionInfo` 单独下发；且 S2C_49 是热更客户端进入主界面的**唯一 ENTER_GAME 触发点**。不下发 49 ＝ 加载界面永不关闭；重复下发 49 ＝ UI 反复重建。本文件记录表结构、客户端消费者、枚举语义、实现与验证。

## 1. 背景

第 66 轮切热更表时发现 `proto/hot/gamepb.proto` 的 `LoginPlayerExtendRes` 删除了 6 个字段（`zbStrengLvs` / `zbStrengSuits` / `cards` / `cardsj` / `gouHuoInfo` / `xunLianYingInfo`），而 `proto/gamepb.proto`（APK 表）仍有。第 75 轮全表审计（`tools/check-proto-compat-full.mjs`）把这条固定为 `SAME_NAME_FIELD_LOST=1`（唯一一条同名类型字段缺失），并定位到替代通道 `S2C_49 VersionInfo`。

## 2. 表结构

`proto/hot/gamepb.proto:392-410`：

```proto
message VersionInfo        { repeated VersionDataList versionDataList = 1; }
message VersionDataList    { VerDataInfo verDataInfo = 1; int32 verNum = 2; }
message VerDataInfo {
  repeated CardInfo cards          = 1;
  repeated CardSj   cardsj         = 2;
  Int2Msg           xunLianYingInfo = 3;
  repeated LvMsg    zbStrengLvs    = 4;
  repeated Int2Msg  zbStrengSuits  = 5;
  GouHuoMsg         gouHuoInfo     = 6;
  repeated TalentMsg currOneTalents = 7;
  repeated SterngVerData sterngVerData = 8;
}
message GouHuoMsg { repeated AuthPlayer players = 1; int32 gouhuoLv = 2; repeated SkillInfo gouhuoSkill = 3; int32 gouHuoExp = 4; int32 verNum = 5; }
```

`verNum` 取自 `Const.ts` 的 `VerNumType`：`DEFAULT_TYPE=0` / `TBC_TYPE=1`。本服只有基础版本，固定下发 `verNum=0`。

## 3. 客户端消费者（`client-hot/NetClient.ts` 的 `netFun[ln.S2C_49]`）

```js
this.netFun[ln.S2C_49]=function(n,t){if(0==n&&t){for(let n=0;n<t.versionDataList.length;n++){const e=t.versionDataList[n];
  F.playerData.initVersionInfo(e.verDataInfo,e.verNum),
  F.playerData.initBurnZheng(e.verDataInfo,e.verNum),
  F.playerData.initBonfireData(e.verDataInfo,e.verNum),
  Zn.getInstance().initTalentData(e.verDataInfo,e.verNum)}
  b.getInstance().isMineBattleMap()||c.instance.emit(u.ENTER_GAME,n,null)}}
```

四个消费者逐字段要求（`client-hot/PlayerData.ts`）：

| 字段 | 消费函数 | 缺字段后果 |
| --- | --- | --- |
| `cards` / `cardsj` | `initVersionInfo` → `a(t)` 里 `for(let i=0,s=t.length;...)` | **直接 TypeError**（对 undefined 取 `.length`），必须给数组（空数组可以） |
| `xunLianYingInfo` | `initVersionInfo` → `n&&this.xunlianYingMap.set(e,n)` | 有 `n&&` 守卫；不发则红点路径 `if(!e\|\|!a)` 走"隐藏"分支，安全 |
| `zbStrengLvs` / `zbStrengSuits` | `initBurnZheng` → `for(let t=0,s=i.length;...)` | **直接 TypeError**，必须给 |
| `gouHuoInfo` | `initBonfireData` → `this.bonfireData.set(e,i)` | 不会抛错，但 `bonfireData.get(verNum)` 恒为 undefined；`XunlianItem.checkActiveRed` 里 `u.playerData.bonfireData.get(this._verNum).gouhuoLv` 无守卫 → **点开训练营红点即 TypeError**。另注意 `gouHuoInfo` 一旦存在，`BonFireDlg.refreshList` 的 `let n=t.gouhuoSkill; for(let t=0;t<n.length;t++)` 与 `BonfireManager.getBonfireChenYiData` 的 `(null==n?void 0:n.gouhuoSkill.length)` 同样无守卫 → `gouhuoSkill` 必须是数组 |
| `currOneTalents` | `TBCTalentManager.initTalentData` → `t&&(this._talentList.set(e,t.currOneTalents),...)` | 空数组安全 |
| `sterngVerData` | 无消费者 | 不发即可（官方可能用于后续版本，本服不拟合） |

补充证据：热更客户端的 `initOther(t)`（S2C_4 回调里唯一处理 extend 体的函数，`client-hot/PlayerData.ts`，函数体 2838 字符）**完全不引用**这 6 个字段——精确切片验证 `zbStrengLvs/zbStrengSuits/cardsj/gouHuoInfo/xunLianYingInfo/currOneTalents` 全部 `false`。这从客户端侧证实「热更表把这些数据搬到了 49」，而非我们臆测。

## 4. ENTER_GAME 语义（接手文档 §6.3 的疑问 → 已定案）

接手文档担心「补发 49 可能重复触发 ENTER_GAME」。实测静态证据如下（`ENTER_GAME` 全库引用 8 处）：

| 位置 | 角色 |
| --- | --- |
| `client-js/NetClient.ts` S2C_4 回调尾部 `c.instance.emit(o.ENTER_GAME,n,null)` | **APK 客户端唯一 emit 点** |
| `client-hot/NetClient.ts` S2C_49 回调尾部 `c.instance.emit(u.ENTER_GAME,n,null)` | **热更客户端唯一 emit 点**（S2C_4 回调里已无 emit） |
| `client-hot/HexGameManager.ts` `onMapRendererFinished` | 挖矿战斗图专用，与本链路无关 |
| `LoadingUI.ts` `enterGameCallBack` | 监听者：`this.node.destroy()` + `showDlg("MainUI")` |
| `MainManager.ts` `enterGame` | 监听者：`1!=Msg.lookPlot && H.getInstance()` + `C.getInstance()` |
| `MainTaskUI.ts` | 监听者：`branchTask=null; updateBranchTask()` |
| `ChatManager.ts` | 监听者：`hasGuild && !isMineBattleMap() && sendMsg(C2S_264)` |

**结论**：热更客户端把「进主界面」的开关从 S2C_4 搬到了 S2C_49 尾部。不是重复触发，而是**唯一触发**——官方服务端必然在登录链路下发 49。由此三条实现约束：

1. **必须发**（否则 `LoadingUI.enterGameCallBack` 永不执行，加载界面卡死）；
2. **必须在 S2C_4 之后**（`isMineBattleMap()` 与 `playerData.curMapId` 依赖 S2C_4 的 `doEnterMap` 已落地）；
3. **只能发一次**（`LoadingUI` 的 `node.destroy()` 不幂等，重复 emit 会让 MainUI 二次 `showDlg`）。

## 5. 服务端实现

- `server/src/index.ts` `pushVersionInfo(ctx)`：守卫 `!p || !isHot() || ctx.versionInfoPushed`，发 `S2C_49`，`versionDataList` 长度 1、`verNum=0`、`verDataInfo` 含 `zbStrengLvs`（7 维度 × 16 部位，`strengthLvOf`）、`zbStrengSuits`（7 条）、`cards`（`cardsPayload`）、`cardsj`（`blankCardsj`）、`gouHuoInfo`（空壳：0 级 / 无成员 / `gouhuoSkill: [{}]` 一个空占位条目）、`currOneTalents: []`。空 repeated 字段不上线（空数组编码后解码即 undefined），故 `gouhuoSkill` 必须留一个空条目占位，否则上面两处无守卫的 `.length` 仍会抛错；空条目的 `skillId/skillLv` 为 undefined，`getBonFireBySkillId` 必然落空 → UI 列表为空，零可见副作用。
- `pushExtend` 尾部 `if (isHot()) setTimeout(() => pushVersionInfo(ctx), 700)`：落在 S2C_4 之后、`pushSkills`（800ms）之前。
- `pushExtend` 里那 6 个字段改为 `...(isHot() ? {} : {...})`：**OLD 表 S2C_4 字节完全不变**（第 75 轮用同一份 world + git worktree 基线双服务登录对拍：两边 S2C_4 md5 均 `d7e6b5f04301c6ab426e2820c60dbbe6`，24904 B）。

## 6. 探针与取证

- `tools/check-hot-login-extend.mjs`：双服务对拍（HOT 9100 / OLD 19100），17 条断言（HOT 有 S2C_4 无 6 字段、有 S2C_49 且 6 字段到位、49 在 4 之后且只来一次；OLD 反之）。实测 **17/17 PASS，VERDICT=HOT_VERSIONINFO_CHANNEL_OK**，HOT `S2C_4=479B fields=36`、`S2C_49=24482B`；OLD `S2C_4=24904B` 且无 49。
- `captures/traffic-versioninfo-m4.jsonl`：从最终 HOT 服务的 traffic 里抽 `s2c msgId=49` 去重（22 帧 → 2 个不同载荷，各 24482 B；文件 254330 B，md5 `faecdc86a1aa55a7c344c28b7dc62fc9`，每次重生成因帧内 `t` 时间戳不同而 md5 变化，字节长度与载荷不变），`tools/check-versioninfo-evidence.mjs` 逐帧 `decode → toObject → fromObject → encode` 与原始 hex 全等并断言 7×16 强化 / 7 条套装 / 藏品 / `gouHuoInfo` 空壳形状 → `DECODE_MATCH 2/2`、`VERDICT=EVIDENCE_OK`。

## 7. 验证

（见 `docs/status.md` 「第 75 轮」段的完整数字：OLD 表 regress 40/0、HOT 表联机全套 `ACCEPTANCE_ALL_GREEN`、`PROTO_DROP` 归零。）

## 8. 诚实边界

- `gouHuoInfo` 是**空壳**：本服没有篝火业务（等级 / 经验 / 技能 / 成员都没有增长逻辑），只保证客户端读取路径不崩、红点不误报。`gouhuoSkill` 里的 `[{}]` 是纯占位（proto 空 repeated 不上线，而客户端无守卫读 `.length`），不代表任何已解锁篝火技能。`C2S_571/572/573/574` 等篝火协议仍未实现，`BonfireManager.updateBonFireData` 的增量路径在拟合服务上不可达。
- `xunLianYingInfo` 不下发：训练营红点固定隐藏；`sterngVerData` 不下发（客户端无消费者）。
- `cards` / `cardsj` 内容来自本地拟合（`p.cards` + 背包 tempId 集合），不宣称与官方账号一致。
- `verNum` 恒 0（`DEFAULT_TYPE`），TBC 版本（`verNum=1`）数据未拟合。
- `S2C_49` 的数据是**全量快照**，不含增量推送；官方在版本切换 / 强化变更时是否重发 49 未验证（本服强化变更走 S2C_4 之外的其它通道，热更表下暂以登录快照为准）。

## 9. 复现

```bash
# 1) OLD 表服务（19100）+ HOT 表服务（9100）
cd /workspace/hardtime
PORT=19100 WORLD_FILE=server/data/world.json node server/src/index.ts &
PORT=9100 PROTO_DIR=hot WORLD_FILE=server/data/world.json node server/src/index.ts &

# 2) 双表对拍
HOT_PORT=9100 OLD_PORT=19100 node tools/check-hot-login-extend.mjs

# 3) 取证复核
node tools/check-versioninfo-evidence.mjs
```
