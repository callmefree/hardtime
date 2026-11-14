# P1 战斗闭环（2026-11-14 打通）

链路：技能栏点技能 → `C2S_111 ReleaseSkill` → 服务端算伤害/死亡 → `S2C_111 ReleaseSkillResp{actors}` → 客户端扣血条、飘伤害字、死亡移除 → 结算经验 + 掉落 + 重生。

## 1. 让客户端有技能可放

只发 `S2C_193 SkillsMsg` 是不够的，快捷栏仍然全空（六个 `+`）。必须再发一条 `S2C_196 SkillUseRes`：

```js
// S2C_193: 学会技能
{ skillList: [{ id: '10004', lv: 1, exp: 0, talentPoint: 0, type: 0, cdTime: 0, releaseNum: 1 }] }
// S2C_196: 技能预设 + 快捷栏摆放
{ index: 0, currSkillIndex: 0, indexName: '', talentList: [],
  skillQuick: [{ index: 0, skillId: '10004' }] }
```

- `id` 是 `SkillData.txt` 的 `id` 列（不是 `realId`），`lv` 会被拼成 `"%d%03d"`（`10004`+`001` = `10004001`）去查表，所以 **`realId` 必须存在**，否则 `initSkillUp` 里 `skillInfo[r.model.id]` 直接抛。
- 两条都必须 **在 S2C_4 之后** 推（`setTimeout` 800 ms），早于主界面创建就白推。
- 学会技能会弹「新技能」横幅，客户端提示「点击任意位置返回并自动装配技能」。
- 职业 1（战士）1 级只有 `10004 勇武挥击`（`roleLv=1`）；其余两个技能 `10001 战斗姿态`、`10008 愤怒战吼` 要 2 级。

## 2. 攻击请求与回包

客户端点击快捷栏技能后发：

```json
{"skillId":"10004001","selfX":3030,"selfY":1770,"releaseX":3030,"releaseY":1770,
 "targetX":3090,"targetY":1770,"dir":2,"mapId":"m1001",
 "targetId":"demo-m1","targetList":["demo-m1"],"startSing":-1,"castingTime":0}
```

坐标是**像素坐标**（`py` 取负），`dir` 是八方向枚举。回包 `ReleaseSkillResp` 里 `actors[]` 才是伤害载体：

| 字段 | 含义 |
| --- | --- |
| `id` | 受击者 id（怪物 id） |
| `curHp` | 结算后血量，客户端直接写血条 |
| `hurt` | 伤害值，用于飘字 |
| `attackResult` | `Attack_Result`：0 MISS / 1 SUCCESS / 2 CRIT / 3 DODGE / … |
| `death` | 1 表示这一击致死，客户端播放死亡并移除 |
| `dispX`/`dispY` | 击退位移，0 表示不击退 |
| `status` | 1 = 命中生效 |

回包顶层要带 `id`（施法者 id）、`skillId`、`source: 0`、`time`、`dir`、`targetX/Y`，并把请求里的坐标原样带回去，客户端据此播放动作与特效。

## 3. 死亡结算

- 经验：`S2C_11 AttributeChangeResp{id: 玩家id, attrs:[{key: 20006, value: 累计经验}]}`（`net_exp`）。
- 掉落：`S2C_18 AroundItem{mapId, itemList:[{uuId, tId, count, x, y, canPickup:1, owner, protectedTime:'0'}]}`，客户端在对应格子生成可拾取物。
- 重生：8 秒后再发一条 `S2C_17 AroundMonster`（同一 id、满血），客户端会重新建怪。
- 怪物状态（hp/maxHp/dead/x/y/tId）维护在服务端 `Ctx.monsters` 里，每个连接一份。

## 4. 目前的简化

- 伤害固定 10，没有读 `SkillEffectData` / 玩家攻击属性；命中率、暴击、闪避都没做。
- 怪物完全被动：不索敌、不移动、不还手（`AroundMonster` 只负责摆位）。
- 经验只加不升级（缺 `LevelData` 表驱动的升级逻辑）。
- 拾取还没接（`C2S_55 PickMsg` 无 handler）。

## 5. 调试循环（每次都一样）

```bash
# 服务端改动
bash tools/restart-server.sh <序号>

# 客户端改动（补丁/开关）
bash tools/build.sh install
ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb
$ADB shell am force-stop com.yxmxt.hardtime.tt
$ADB shell am start -n com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity
sleep 26 && $ADB shell input tap 450 1420     # 进入游戏
```

新手引导会吞掉所有点击，`tools/repack.py` 默认给 `GuideManager.showGuideView` 加了 `globalThis.__HT_GUIDE` 开关（默认关闭）；要看引导时用 `bash tools/build.sh install --guide` 之外的方式重建（`repack.py --guide`）。

## 6. 怪物 AI（索敌 + 靠近 + 还手）

服务端每 2 s tick 一次（`startMonsterAI` / `aiStep`）：

- **索敌**：`hypot(玩家格 - 怪格) <= 5`（`AGGRO_RANGE`）才开始行动。
- **靠近**：够不着就发 `S2C_13 MoveReq{id: 怪id, mapId, points:[{x,y,px,py}]}`，客户端对怪物走 `addWalkPath + doWalk`，一格一跳。
- **还手**：`dist <= 1.6` 时发 `S2C_111 ReleaseSkillResp`，**施法者是怪**（`id` = 怪 id），`actors[0].id` = 玩家 id：
  ```js
  { id: 怪id, skillId: '23001001', source: 0, time: Date.now(), dir: 0,
    targetId: 玩家id, targetX: 0, targetY: 0,
    actors: [{ id: 玩家id, curHp: 68, hurt: 4, attackResult: 1, status: 1, death: 0,
               dispX: 0, dispY: 0, monsterExp: 0 }] }
  ```
  客户端 `useSkillResp` 对「自己挨打」有专门分支：扣血、飘红字、`emit(SELF_INJURY)`。
- `skillId` 必须能在 `SkillData.txt` 里查到，否则客户端直接 `return` 不打伤害。怪物近身普攻用 `23001001`（「近身攻击（怪物近身攻击）」）。
- 玩家坐标靠 `C2S_13/14 MoveReq.points` 最后一格回写 `ctx.px/py`（客户端权威）。

## 7. 升级

- 经验表不在 519 张配置表里，公式在服务端：`maxExpOf(lv) = floor(50 * lv^1.35)`（`server/src/progress.ts`）。
- 击杀加 10 经验 → `applyExp` 循环扣减并升级 → 一次 `S2C_11` 把 `net_lv(20000)/net_exp(20006)/net_maxExp(20007)/net_maxHp(18)/net_maxMp(23)` 一起发出去；升级时额外发 `net_currHp(24)/net_currMp(25)` 回满，避免血条显示 `108/120`。
- 客户端收到 `net_lv` 变化会播升级动画（`MainUI` 里 `spGradeAnim` 移到 `TipsLayer`）。左上角等级文字仍显示旧值，待查（可能走另一条消息）。

## 8. 编码失败的兜底

任何 `S2C` 编码错误（比如把 int 字段写成 string）以前会 `throw` 把整个 node 进程带走，客户端看到「网络连接已断开」。现在 `ctx.send` 里 catch 住、打 `!! encode S2C_x failed` 就跳过这一帧，AI 定时器也有 try/catch。

## 9. 刷怪点配置化（替换写死的演示怪）

官方刷怪表在**服务端**，客户端配置里没有（`MonsterPointData.txt` 只有 17 行 boss 点、`TuijianGuajiMonster.txt` 是挂机推荐怪，均不含 m1001 的野怪）。所以本地服务端自己定义刷怪点：

- `server/data/spawns.json`：`{ "<mapId>": [ {tId, x, y, respawnSec} ] }`，一个点一只怪。
- `server/src/monsters.ts`：解析 `MonsterData.txt` → `getMonster(tId)` 给出 `lv/maxHp/exp/alertDistance/moveSpeed/attackSpeed/minAttack/maxAttack`；`rollAttack(def)` 在 min~max 之间取值。
- `server/src/index.ts`：`spawnForMap(ctx)` 在 `pushExtend` 之后 1.5 s 按当前地图点位刷怪并下发 `S2C_17`；死亡处理用 `MonsterData.exp` 经验、`respawnSec` 重生（重生换新 id，否则客户端不重建实体）；怪物 AI 伤害用 `rollAttack`。

验证（真机，`m1001` 配了 5 个点）：

```
03:13:12.298 [#2] SPAWN m1001 5 monsters
-> S2C_17 AroundMonster bytes=295
击杀鬃尾猪后 exp 29 -> 32   （MonsterData 里 Mb1101001 exp=3，之前写死 +10）
```

当前 m1001 刷怪表：`Mb1001003 疲倦鼠人(51,29) / Mb1101001 鬃尾猪(49,30) / Mb1001003(55,33) / Mb1001001 幼年青鬃狼(45,34) / Mb1001004 年长鼠人(58,24)`。

## 10. 技能下发：S2C_193 必须每次登录都发（踩坑记录）

一开始想让「新技能」横幅只在第一次出现，于是把 `S2C_193` 改成只在 `PlayerRecord.skills` 为空时发。结果**快捷栏变成一排空 `+`**——客户端要靠 `S2C_193`（`initSkillUp`）注册技能，再靠 `S2C_196` 把技能放进快捷栏；少了前者，后者指向的技能 id 不存在。

结论：`S2C_193` + `S2C_196` 每次登录都发，代价是每次都弹一次「新技能」横幅（点任意位置关闭）。`PlayerRecord.skills` 字段保留（记录已学技能），但不再用于跳过下发。

## 11. 死亡与复活（C2S_22 / S2C_22）+ 血量持久化 + 断线重连

### 死亡
怪物 AI 打到 `ctx.hp <= 0` 时进入死亡态：`p.hp = 0` 落盘、`S2C_11` 发 `{key:24 curHp,"0"}` 与 `{key:5011 net_dead,"1"}`。客户端收到后播死亡动画并弹「失败 / 死亡复活」面板（安全复活 / 原地复活）。

`net_dead = 5011`（`client-js/NetAttConst.ts` 的 NET_ATT 里 `net_dead:5011`）。

### 复活
客户端面板按钮走 `ReliveBianQiangDlg.sendRelive(type)` → `sendMsgCallBack(C2S_22,{type},cb)`，回调 `reliveCallBack(t,code)` 在 `code==0` 时读 `t.x/t.y`（`>-1` 才生效）并 `player.notifyRelive()`。**因为用的是 sendMsgCallBack，响应必须回显请求 uuid**，否则面板不关。

服务端 `revivePlayer(ctx, reason, uuid?)`：回满血蓝、`S2C_22 ReliveResp{id,death:0,x,y,curHp,maxHp,curMp,maxMp,moveSpeed}`（有 uuid 才发）+ `S2C_11 {24,25,5011:0}`（超时路径靠它触发 `notifyRelive`）。

**兜底**：死亡 12 秒内没收到 C2S_22 就自动原地复活（`PLAYER RELIVE (auto-timeout)`），避免卡在死亡面板。

### 血量持久化
`PlayerRecord` 增 `hp?/mp?`；登录时 `ctx.hp = Math.min(p.hp ?? maxHp, maxHp) || maxHp`（存 0 视为满血复活）。

### 断线重连
服务端重启后客户端会自动发 `C2S_35 LoginAuthReq{reconnetUseId}`；把登录逻辑抽成 `enterRole(ctx, id, uuid)` 后，`C2S_3 / C2S_35 / C2S_38` 共用同一路径（35 取 `reconnetUseId`），重连即恢复会话，不用重开 App。

### 实测
```
03:24:49.128 <- C2S_35 LoginAuthReq {... "reconnetUseId":"pmwfpcy8646b"}
03:24:49.129 enter role pmwfpcy8646b 定心丸千雁      ← 服务端重启后自动恢复
03:25:19.191 PLAYER DEAD
03:25:31.217 PLAYER RELIVE (auto-timeout) at 50,29
```
死亡面板截图可见「失败 / 死亡复活 / 安全复活 / 原地复活」；world.json 里 `hp 140 mp 70`。

### 顺带调整
`AGGRO_RANGE` 从 5 降到 3.5：之前一进图就被 5 格外的怪追着打进死亡循环，现在只有贴近才索敌（进图 140/140 满血待机）。

### 已知卡点
死亡面板上的按钮点不动：`S2C_193` 的「新技能」横幅层留在最上面吞掉了点击（横幅文字「点击任意位置返回并自动装配技能」仍在死亡面板背后可见）。所以目前复活靠 12 秒超时兜底，面板按钮路径（C2S_22）虽然服务端已实现但还没在真机上走通。

## 12. 死亡面板点不动的真因（已修）+ 新技能横幅（补丁 7）

### A. 新技能横幅吞点击 —— 补丁 7
`MainQuickCellUI.showNewSkill()` 里 `I.instance.showDlg(D.NewSkillDlg,this.newSkillsId)` 弹出的是全屏模态层，弹出后所有点击都被它吃掉（连地图点击都不发包），并且不会自己关。

`tools/repack.py` 新增 `NEWSKILL_ANCHOR`（该调用是唯一弹出点，`count==1` 断言），替换为「弹完 600ms 自动 `closeDlg`」：

```js
this.waitNewSkill=!1,this.newSkillsId.length>0&&(I.instance.showDlg(D.NewSkillDlg,this.newSkillsId),
  setTimeout(function(){try{I.instance.closeDlg(D.NewSkillDlg)}catch(e){}},600))
```

保留 `NEWSKILL_ANI` 的装填动画与 `skillQuickMap` 落盘，但不再长期遮挡 UI。验证：打补丁后世界点击恢复发包（`C2S_14 MoveReq`），横幅文字不再残留。

### B. 死亡面板按钮无效 —— 服务端缺数据
打掉横幅后按钮仍然点不动，logcat（`adb logcat -s Cocos`）给出真因：

```
[ERROR] JS: [PAT]dispatch 11 code 0 Cannot read properties of undefined (reading 'ints')
    at k.isShowChongTip (assets/script/index.js:575:5221)
    at b.thingDie (613:10086) → V.setPlayerAttr (747:2162)
```

`MainBtnActivityView.isShowChongTip` 直接读 `playerData.shouChongStatus[0].ints`；而 `ReliveBianQiangDlg.isCheckShouChong()` 还要读 **`[1]`**：

```js
isCheckShouChong(){ ... t=e(m.playerData.shouChongStatus[0].ints), i=e(m.playerData.shouChongStatus[1].ints) ... }
```

我们 S2C_4 里 `shouChongStatus` 是 `blankResp` 填的空数组 → 死亡瞬间抛 TypeError，`ReliveBianQiangDlg` 的 `initView/initEvent` 中断，按钮因此从未绑定。

修法：S2C_4 下发 `shouChongStatus: [{ints:[0],str:''},{ints:[0],str:''}]`（两项都要，`ints` 里任一值 != -1 即视为「已处理过首充」，`nodeShouchongTip` 不会显示）。修后死亡瞬间 `index.js:797` 报错计数 = 0，面板正常初始化。

### C. 原地复活要消耗道具
`ConstantData.txt`：`fuHuoXiaoHao` = `I0020102`（重生十字勋章，ItemData 描述「当你死亡时，可以用来复活」）、`fuHuoXiaoHaoNumber` = 1。面板上「原地复活 (0/1)」就是在提示缺这个道具。已在存档里给了 5 个（bag 0 slot 3）。

### D. 协议侧验证（假客户端，绕开 UI）
`tools/probe-relive.mjs`（新）：`C2S_1 → C2S_3 → C2S_22{type:0}` uuid=77，输出：

```
<- S2C_22 ReliveResp uuid=77 code=0 {"id":"pmwfpcy8646b","death":0,"x":50,"y":29,"curHp":"140","maxHp":"140","curMp":"70","maxMp":"70","moveSpeed":100}
<- S2C_11 AttributeChangeResp {"attrs":[{"key":24,"value":"140"},{"key":25,"value":"70"},{"key":5011,"value":"0"}]}
```

uuid 正确回显、血蓝回满、`net_dead=0`，说明「面板按钮 → C2S_22」这条链路服务端侧完备；剩下的只是客户端点击时序问题（12 秒超时兜底仍然保留）。
