<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：传送门与世界 Boss 广播缺关卡/实体（1503、1697）（2 号）
     建议标签：blocked, protocol, family:gate-boss
     归类：条件在仓库外
-->

# 传送门与世界 Boss 广播缺关卡/实体（1503、1697）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1503 1697
```

## 归类（第 213 轮复审）

**条件在仓库外**。本服地图是 FubenConfig 静态表，无传送门生成器、无世界 Boss 关卡与广播触发点。

## 为什么现在做不了

S2C_1503 在 FubenView 里是 menId = i.str（把玩家拉进指定传送门），S2C_1697 在 MTManager 里是世界 Boss 广播；两者都需要「真实传送门实体」与「世界 Boss 关卡」。本服地图是 FubenConfig 静态表，没有传送门生成器，也没有世界 Boss 关卡与广播触发点。

## 解锁条件

传送门实体（生成/进入/冷却）与世界 Boss 关卡（刷怪/血量/广播触发）。

## 解锁后要做什么

解锁 1503/1697 两个下发点。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

