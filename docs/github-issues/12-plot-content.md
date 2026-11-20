<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：主线剧情对白与副本属性列缺失（1395、1504）（2 号）
     建议标签：blocked, protocol, family:plot-content
     归类：条件在仓库外
-->

# 主线剧情对白与副本属性列缺失（1395、1504）（2 号）

## 缺的号（2 = C2S 0 + S2C 2）

```
1395 1504
```

## 归类（第 213 轮复审）

**条件在仓库外**。只有 TBCPlotData，无主线对白表；FubenConfig 表头无 isBasicsFuBen 列（本轮已核）。

## 为什么现在做不了

S2C_1395 是 PlotMainUI 的 showFightDialogue2(e.str)——剧情战斗对白，仓库里只有 TBCPlotData，没有主线对白表；S2C_1504 让 TBCEveManager 用 0==e.it 切 isBasicsFuBen（活动图/基础图），而 FubenConfig 表头只有 mainType（第 26 列）与 mainTypeImg（第 29 列），**没有 isBasicsFuBen 列**，服务端无法判断某张图属于哪一类。

## 解锁条件

主线剧情对白配置（含触发点），以及 FubenConfig 补 isBasicsFuBen 之类的图属性列（或客户端给出判定依据）。

## 解锁后要做什么

解锁 1395/1504；1504 之前活动图会被客户端当基础图。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

