<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：团本通行证缺战备积分来源（2148、2149）（2 号）
     建议标签：blocked, protocol, family:zhanqian-pass
     归类：条件在仓库外
-->

# 团本通行证缺战备积分来源（2148、2149）（2 号）

## 缺的号（2 = C2S 2 + S2C 2）

```
2148 2149
```

## 归类（第 213 轮复审）

**条件在仓库外**。六张 ZhanQian*.txt 无任何积分列（本轮已核 6 张表头），战备积分来源缺配置依据；2147 现为占位回包 teamFbFundPayload。

## 为什么现在做不了

client-hot/TeamFbPassView.ts 用 S2C_2147/2148/2149 驱动通行证面板：`updatePanel` 读 FundInfo.count 作为当前战备积分、与 conditionPara 比较切「买等级」按钮，2148 领奖走 Int2Msg{it1,it2}、2149 走 SpringBuyVitDlg 的 `zhanqianActivity`。server/data/config/ZhanQianPassData.txt 20 档门槛（50→1500）与双轨奖励齐全，但 6 张 ZhanQian*.txt 里没有任何积分列（ZhanQianTaskData 只有 finishCondition/awards，ZhanQianConstData 13 行 key/value 只有 openCondition/openTimeDay/buyHuoYueDu 等），官方积分从哪来没有配置依据；2147 现有实现只是占位回包（teamFbFundPayload）。

## 解锁条件

确定战备积分的真实来源（最可能是战备任务 10202 战备币的累计值，或团本通关/战前签到次数），并在配置或客户端消费路径上找到显式绑定；在此之前不发 FundInfo 面板正文、不实现 2148/2149。

## 解锁后要做什么

解锁 2147 真面板 + 2148 领奖 + 2149 购买（三号都是 HOT-only，OLD 无 resp 类型）。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

