<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：年兽结算缺事件源（751）（1 号）
     建议标签：blocked, protocol, family:nianshou
     归类：条件在仓库外
-->

# 年兽结算缺事件源（751）（1 号）

## 缺的号（1 = C2S 0 + S2C 1）

```
751
```

## 归类（第 213 轮复审）

**条件在仓库外**。缺的是掉落表与逐场台账，不是战斗实体：server/data/config 无 NianShou/年兽表（只有 HalfYear*/NewYear* 活动表）。**第 264 轮复核订正**：年兽战斗实体其实存在（server/src/modules/tbc/tbc.ts:510 tbcNianPayload 按参与人数合成血量、tbc.ts:566 tbcNianKill 记击杀、index.ts:4009-4011 replyNianShou 回包），结算构造器 server/src/modules/fuben_room/fubenpush.ts:443 fpNianShouSettle 也已就绪；真正缺的是 NianShouData 掉落表与「逐场伤害/击杀」台账（现只有全局计数）。

## 为什么现在做不了

751 是年兽结算帧，需要本场年兽伤害、掉落、关闭时间三个真实量；服务端有战斗实体与全局计数，但没有 NianShouData 掉落表，也没有「本场」伤害/击杀的分场台账，硬造等于编数据。

## 解锁条件

年兽玩法本体（刷怪/伤害累计/结算触发点），或明确放弃该玩法。

## 解锁后要做什么

解锁 751；构造器 fpNianShouSettle 已就绪，只差事件源。

## 验收

- 1 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

