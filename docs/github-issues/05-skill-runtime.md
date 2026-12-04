<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：技能运行时改造无发放源（114–122 七号）（7 号）
     建议标签：blocked, protocol, family:skill-runtime
     归类：条件在仓库外
-->

# 技能运行时改造无发放源（114–122 七号）（7 号）

## 缺的号（7 = C2S 0 + S2C 7）

```
114 115 116 117 118 119 122
```

## 归类（第 213 轮复审）

**条件在仓库外**。服务端与配置无来源：singChange / expendChange / ignoreCondition / ignoreHP 在 server/src 与 server/data/config 全 0 命中（本轮复核），118 还需龙骑路径几何。

## 为什么现在做不了

客户端 NetClient 把这七号分别接到 onSingAttrChanged（114 吟唱）、resetCd（115 批量重置 CD）、onExpendChanged（116 消耗）、onCDChanged（117 冷却变更）、onDragonSkillPath（118 龙技能路径 PathReq）、onIgnoreCondition（119 无视条件）、onIgnoreHP（122 无视血量）。服务端与配置侧**没有任何产生这些状态的来源**：server/src/*.ts 与 server/data/config 里 singChange / expendChange / ignoreCondition / ignoreHP 全部 0 命中（grep 实测），skillcd.ts 的台账只有单技能剩余毫秒，没有 115 的批量重置语义；118 的消费端已具备——第 264 轮复核发现 server/src/modules/gm/charstate.ts:485 的 csDragonSkillPath 已存在（PathReq 形状校验，目前只有 tools/check-charstate.mjs 调用），缺的是「谁在什么时候飞」这个产生源，本服无龙骑飞行玩法。

## 解锁条件

技能改造系统本体：改造道具或天赋来源 + 改造效果表 + 玩家改造记录（吟唱缩短/消耗改变/CD 重置/无视条件/无视血量），以及龙技能的路径数据。

## 解锁后要做什么

解锁 7 个 S2C 下发点；在此之前这 7 号保持沉默即正确（客户端消费处都有 t&& 守卫，不发不会崩）。

## 验收

- 7 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

