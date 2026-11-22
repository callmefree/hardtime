<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：职业天赋点缺台账与学习协议（197）（1 号）
     建议标签：blocked, protocol, family:talent-point
     归类：条件在仓库外
-->

# 职业天赋点缺台账与学习协议（197）（1 号）

## 缺的号（1 = C2S 0 + S2C 1）

```
197
```

## 归类（第 213 轮复审）

**条件在仓库外**。配置齐全（本仓 VocationTalentData 副本 1,233 行含 needPoint、官方 1,369 行；TalentOpenData 9 行），但本服没有任何天赋点台账：net_talent_point 在 server/src 零命中、190/191/192 三个 handler 全为原样回显、ssTalentChange 零调用。

## 为什么现在做不了

S2C_197 是 TalentManager.updateExtraTalent：把 {it1:职业, it2:额外点数} 写进 vocationExtraTalentPoint（it3 非 0 走 TBC 那套）。服务端有 C2S_190/191/192 天赋三件套 handler，但三个 handler 都是**原样回显**（index.ts:13704/13714/13719，注释写明是为了让客户端面板不崩；第 264 轮复核：旧记的 13630/13640/13645 已漂移 74 行），PlayerRecord 里没有天赋点字段，playerview.ts:141 的 talentPoint: 0 是 SkillMsg 里逐技能字段、与 197 无关；也没有「学习/重置天赋」的 C2S。唯一含 talentPoint 列的 ShenqiData/ShenqiPiFuData 走 ShenQiManager 另一套 Map（shenqi.ts:465-471 不读该列），不能复用。

## 解锁条件

天赋点来源（升级/任务/道具）与天赋学习台账（已学节点 + 已用点数），并把 190/191/192 从回显改成真校验。

## 解锁后要做什么

解锁 197，并让天赋面板的三件套具备真实状态。

## 验收

- 1 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

