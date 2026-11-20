<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：团本许愿配置表 0 数据行（724）（1 号）
     建议标签：blocked, protocol, family:team-wish
     归类：条件在仓库外
-->

# 团本许愿配置表 0 数据行（724）（1 号）

## 缺的号（1 = C2S 1 + S2C 1）

```
724
```

## 归类（第 213 轮复审）

**条件在仓库外**。fubenZhuFuData.txt 只有表头 1 行、0 条数据（本轮已核）；无其它同义许愿表。

## 为什么现在做不了

TeamFubenWishDlg 的 S2C_724 要下发许愿列表（e.list），但 server/data/config/fubenZhuFuData.txt 只有表头 1 行、**0 条数据**；仓库也没有其它许愿/祝福表（NewYearZhuFuData/QingRenZhuFuData 是春节/情人节的祝福语，语义不同）。

## 解锁条件

团本许愿的真实配置（可许愿的 Boss/掉落池与许愿次数规则），或确认该玩法不在本版本开放。

## 解锁后要做什么

解锁 724 与对应 C2S 许愿动作。

## 验收

- 1 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

