<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：TBC 前夕 / 世界 Boss 复活弹窗缺内容实体（1501、1791）（2 号）
     建议标签：blocked, protocol, family:tbc-relive
     归类：条件在仓库外
-->

# TBC 前夕 / 世界 Boss 复活弹窗缺内容实体（1501、1791）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1501 1791
```

## 归类（第 213 轮复审）

**条件在仓库外**。无 TBC 前夕副本与世界 Boss 场景实体（worldboss.ts 只有时间窗与商店/排行，无场景内死亡）。

## 为什么现在做不了

客户端 S2C_1501 与 S2C_1791 都弹同一个 TBCEveReliveDlg（id 分别是 tbceve / worldboss），并把玩家置 net_dead；两个号要的是「TBC 前夕副本」与「世界 Boss 场景」里的真实阵亡与复活事件。本服没有这两个场景实体（worldboss.ts 只建模了 sjPhase 时间窗与 1782/1784/1793/1794 商店与排行，没有场景内死亡）。

## 解锁条件

TBC 前夕副本与世界 Boss 场景本体（进入/刷怪/阵亡/复活结算），或明确放弃这两个玩法。

## 解锁后要做什么

解锁 1501/1791；1781 已能播报窗口，接上场景后复活链路才闭合。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

