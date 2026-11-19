<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：客服码弹窗无触发源（779）（1 号）
     建议标签：blocked, protocol, family:kefu-code, out-of-scope
     归类：用户明确不做
-->

# 客服码弹窗无触发源（779）（1 号）

## 缺的号（1 = C2S 0 + S2C 1）

```
779
```

## 归类（第 213 轮复审）

**用户明确不做**。本服没有工单系统与客服码生成规则；编造客服码违反口径③。

## 为什么现在做不了

RedPointManager 收到 S2C_779 后 showDlg(LianXiCodeDlg, code)——这是客服联系码/工单码弹窗，码由服务端给。本服没有工单系统、没有客服码生成规则，也没有任何触发该弹窗的运营配置；编一个码只会让玩家看到无效信息。

## 解锁条件

客服码的真实来源（工单系统对接或运营下发的码表）。

## 解锁后要做什么

解锁 779；在此之前保持沉默。

## 验收

- 1 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

本族按用户口径长期不做；只有口径变化（例如接入充值、跨服或拿到新协议表）才重开评估，届时按上面四条走。

