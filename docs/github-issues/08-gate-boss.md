<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：传送门开门时机与魔塔传送门广播缺数据源（1503、1697）（2 号）
     建议标签：blocked, protocol, family:gate-boss
     归类：条件在仓库内、后续可做
-->

# 传送门开门时机与魔塔传送门广播缺数据源（1503、1697）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1503 1697
```

## 归类（第 213 轮复审）

**条件在仓库内、后续可做**。两个号都不需要「新场景实体」：1503 在 FubenView 里只驱动 menNode.active（UI 节点信号，C2S_541 已纯回显），缺的是「何时开门」的地图绑定；1697 的 payload 客户端在真用（FubenView 当 menId、MTManager 播 mt_chuansongmen），缺的是魔塔副本 Boss 定义（Mt_LDBS1000001..3 只在 MTConstData 出现、MonsterData 无行）。

## 为什么现在做不了

S2C_1503 在 FubenView 里是 menId = i.str（把玩家拉进指定传送门），S2C_1697 被 FubenView 当 menId、并被 MTManager.dealMsg_1697 播 mt_chuansongmen 特效。第 261 轮复核：1503 卡在 CollectData.txt 88 行的 mapId/mapPoints/mapPointsicon/referPoints 全部为空（无官方开门时机依据，只能本地设计值）；1697 卡在魔塔副本首领 Mt_LDBS1000001..3 在 585 张配置表里只存在于 MTConstData、MonsterData 无对应行（mota.ts 阶段机纯时间驱动、无楼层进度）。

## 解锁条件

1503：给定「哪张图/哪个进度开哪扇门」的设计值与账本；1697：补魔塔副本首领定义或改由现有怪物驱动楼层进度。

## 解锁后要做什么

解锁 1503/1697 两个下发点（均属本地设计值·非官方还原，落地时必须标注口径）。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

