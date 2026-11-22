<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：通用 i18n 弹窗无配置源（1795）（1 号）
     建议标签：blocked, protocol, family:i18n-pop, out-of-scope
     归类：用户明确不做
-->

# 通用 i18n 弹窗无配置源（1795）（1 号）

## 缺的号（1 = C2S 0 + S2C 1）

```
1795
```

## 归类（第 213 轮复审）

**用户明确不做**。文案 SCRIPTFANYI002475 在 ScriptFanYiData 里，但仓库没有任何触发场景配置；给字符串等于编造运营动作（口径③）。

## 为什么现在做不了

S2C_1795 在客户端是 showPop(formatStr(getText("SCRIPTFANYI002475"), t.str))——纯文案弹窗，t.str 由服务端给。第 259 轮订正文案语义：SCRIPTFANYI002475 = "您在场景中的停留时间已达上限<br/>本次造成伤害：%s"（ScriptFanYiData.txt:2392），是**场景停留上限结算**提示，不是运营公告；但仓库仍没有任何「该上限何时触发」的配置或状态源（服务端场景层没有停留计时结算），给字符串等于编造结算动作。

## 解锁条件

该弹窗的真实触发场景（运营公告表 / 活动开启提示 / 系统维护通知等）。

## 解锁后要做什么

解锁 1795；在此之前保持沉默。

## 验收

- 1 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

本族按用户口径长期不做；只有口径变化（例如接入充值、跨服或拿到新协议表）才重开评估，届时按上面四条走。

