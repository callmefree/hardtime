<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：通用 i18n 弹窗无配置源（1795）（1 号）
     建议标签：blocked, protocol, family:i18n-pop
-->

# 通用 i18n 弹窗无配置源（1795）（1 号）

## 缺的号（1 = C2S 0 + S2C 1）

```
1795
```

## 为什么现在做不了

S2C_1795 在客户端是 showPop(formatStr(getText("SCRIPTFANYI002475"), t.str))——纯文案弹窗，t.str 由服务端给。仓库没有任何「该弹窗何时弹」的配置或状态源（既不是活动窗口，也不是战斗事件），给字符串就等于编造运营动作。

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

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

