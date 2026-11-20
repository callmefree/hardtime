<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：弹珠小游戏缺客户端常量 tanXianCost（1852、1853）（2 号）
     建议标签：blocked, protocol, family:tantan
     归类：条件在仓库外
-->

# 弹珠小游戏缺客户端常量 tanXianCost（1852、1853）（2 号）

## 缺的号（2 = C2S 2 + S2C 2）

```
1852 1853
```

## 归类（第 213 轮复审）

**条件在仓库外**。AprilFoolsConstData 22 个键里没有 tanXianCost，TanTanView 直接 .value 崩溃；这是客户端配置常量，服务端补不了。

## 为什么现在做不了

TanTanView.updateBallCount() 直接 S.getData(AprilFoolsConstData, "tanXianCost").value.split(",")，而 AprilFoolsConstData.txt 的 22 个键里**没有 tanXianCost**（只有 xunBaoCost / xunBaoCost10 / niuDanCost / niuDanCost5 / niuDanCost10 等）⇒ 客户端一开弹珠页就 null.value TypeError。服务端侧配置齐全（AprilFoolsDanZhuData 60 行 = verNum 0/1 各 30、AprilFoolsDanZhuLJData 10 行 60/120/180/240/300 累计档），缺的是**客户端**这份常量；仓库不含客户端配置 bundle，服务端补不了。

## 解锁条件

官方客户端配置里补 tanXianCost（或从新版客户端 bundle 反解该常量），客户端不再崩之后 1851/1852/1853 才能真实验收。

## 解锁后要做什么

解锁 1852 抽奖与 1853 累计领奖；服务端已具备按 weight 抽取与累计档发放的数据基础。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

