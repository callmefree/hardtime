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
