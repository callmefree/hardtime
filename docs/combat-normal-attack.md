# 真机可玩闭环：野外刷怪 / 普通攻击 / 掉落与任务（第 266–267 轮）

本文只记「真机实测出来的硬契约」，改这几处之前先读。

## 1. 普通攻击为什么曾经永远发不出去（已修）

真机探针（DBG_ATK=1 构建的工具链补丁，见 tools/repack.py）在客户端 logcat 打出：

```
[ATKDBG] mov=false voc=1 act=idle tid=Mb1003012-a7 have=1 ing=false pre=false nxt=0 now=... dis=10000
[ATKSK] no-skill 10000
```

- PlayerControl.checkUseBaseAttack 的所有门禁都通过（不在移动/施法，目标存在，cd 就绪）。
- 失败发生在 SkillControl.useSkill 第二行：K.getSkill(10000) 返回空。
- SkillManager.getSkill(t){return playerData.skillInfo[t]}，而 skillInfo 只由 initSkill(t) 用
  **S2C_4 LoginPlayerExtendRes.skills（tag9）** 建立，键是 SkillData.id。
- 客户端公共技能默认 defaultSkillId=1e4（普通攻击 SkillData.id=10000，realId 10000001）。
  服务端原来**从不填 S2C_4.skills** ⇒ skillInfo 为空 ⇒ 普攻每帧 return false。

修法（服务端，不动客户端）：server/src/index.ts 的 pushExtend 里保证角色至少学会
{id:'10000', lv:1}，并下发 skills: skillListOf(p)；store.create 给新角色同款初始技能。

验证：真机 C2S_111 16 帧（服务端 S2C_111 16 帧同数），怪物血条归零、右下角滚出
「获得: 绢金X20 / 金币X20」，主线「干掉幼年森林熊」由 4/10 推到 10/10 COMPLETE。

## 2. 野外刷怪（AOI 环）

- server/data/spawns.json 的坐标是自拟的（MonsterPointData 没有坐标列），离玩家 20~40 格，
  屏幕可视只有 ±5.5 格 / ±6.5 格 ⇒ 按固定点位摆怪时「看不见怪却掉血」。
- 现在野外图（有 spawns 键且非副本/活动/剧情/公会龙/魔塔）不摆固定点位，改为 aoiTopUp 在
  玩家周围环带 AOI_RING_MIN=3.0 ~ AOI_RING_MAX=5.0 补怪到 AOI_KEEP=3 只，杀完在玩家附近重生；
  更远的怪直接「搬」过来复用 id。
- 任务进行中的击杀目标怪会并进刷怪池（AOI QUEST POOL 日志），否则主线 190 环里 95 环的
  目标怪全表没有刷点，任务永久 0/N。
- 怪物移动帧 S2C_13 必须至少两个点（Thing.addWalkPath 只读 points[1]），
  px=(x+0.5)*60、py=(y+0.5)*60（py 为正，客户端自己取负）；moveSpeed 线上值 3
  （100 = 1px/s 量级 ⇒ 怪会「瞬移」）。

## 3. 战斗属性与掉落

- server/src/combatstat.ts：攻击/护甲 = EquipsData.mainAttr（minAttackVal/maxAttackVal/defenseVal）
  + 强化加成 + 等级基础；面板 net_minAttack(1)/net_maxAttack(3)/net_defense(2) 由 combatAttrsOf 下发。
  EquipsData random=1 的行没有数值列 ⇒ 本地设计值兜底（非官方还原，量级刻意压小）。
- drops.json 的 money 是自拟分级值，按怪物等级封顶 10 + lv*3，避免经济被灌穿。
  > r316 Stage 1 更新：money 已改为**官服口径恒 1/杀**（四样本实测 1.009~1.0139，与怪物等级无关），
  > 该封顶现在不会触发、仅作护栏保留；drops.json 由 `tools/fit-config.py` 生成，别手改磁盘。
- 怪物被一击必杀时客户端不播血条动画（伤害远大于血量），属正常表现，不是「没打中」。

## 4. 真机操作口径（MuMu 192.168.1.221:5555）

- adb shell input tap 对本客户端**无效**（Cocos 不处理 0ms 触摸），一律用
  input swipe X Y X Y 150 当长按点击；摇杆 input swipe 415 1015 415 880 800。
- 启动：am start -n com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity
  → 等 26s → 点 (450,1450) 进游戏 → 等 ~16s 进图。
- 客户端装的是 OLD 表包（build/signed/yxmxt-local-aligned-signed.apk），服务端必须**不设**
  PROTO_DIR（为空 = OLD；PROTO_DIR=hot 才会发 HOT 帧；PROTO_DIR=old 会 ENOENT）。

## 5. 怪物出招为什么曾经「全程站桩」（第 270–271 轮，已修）

真机探针（DBG_ACT=1，工具链补丁见 tools/repack.py）抓到决定性证据：

```
[SKR] id=Mb1001003-... sk=23001001 sing=0 ct=0        <- 服务端没写 startSing，protobuf 默认 0
[DMA] status=0                                        <- 客户端直接 return，整包动作被丢
[SKR] id=<玩家> sk=10000001 sing=-1 ct=1000
[DMA] status=-1 acts=["attack"] / [SPN] name=attack ok=1  <- 玩家一直能播
```

- 链路：SkillControl.useSkillResp 第一行 setValue(net_skill_status, e.startSing)；
  Thing.doMulAction 开头 `if(n==EndSing(0)||n==Interrupted(2)) return;`。
  官方近身攻击是瞬发动作，必须 startSing=Normal(-1)。不写 ⇒ 0=EndSing ⇒ 怪物每一刀都被丢，
  血照掉、画面站桩。
- 修法（server/src/index.ts aiStep 的怪物 S2C_111）：startSing:-1、castingTime:0、
  selfX/selfY/releaseX/releaseY = 怪物格心 px、targetX/targetY = 玩家格心 px，并给 dir。
- dir 公式（第一版写成 atan2(sy,sx)+2 是 180° 反向，已按真实流量对拍修正）：
  `dx = ctx.px - m.x`、`dy = ctx.py - m.y`（都是逻辑格），`deg = atan2(dx, -dy)`，
  `dir = ((round(deg/45) % 8) + 8) % 8`，DIR 枚举 0=上 1=右上 2=右 3=右下 4=下 5=左下 6=左 7=左上。
  线上 py 越大＝屏幕越靠下（客户端 logicPos2PixesPos 取负），所以「目标在下方」必须给 dir=4。
- 验收口径：tools/realdevice/rd-frames.py 逐帧连拍 + 拼图（--frames/--interval/--crop/--scale/--cols），
  既算 full-diff 也算 crop-diff，画面在动与否用数字判定，不靠肉眼。

> 杀服坑：只杀掉一个 PID 时旧进程仍占 9100，新代码「看起来生效」其实没生效。
> 判定依据看 `/proc/<pid>/cmdline` 里的进程数 + 流量时间戳，不看重启命令的返回。

