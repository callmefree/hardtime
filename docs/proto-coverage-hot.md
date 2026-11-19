# 热更表全协议覆盖度（C2S 727 / S2C 1064）

> 由 `node tools/coverage-hot.mjs --md docs/proto-coverage-hot.md` 生成，勿手改表格数字。
> 机器可读：`node tools/coverage-hot.mjs --json /workspace/.tmp/coverage-hot.json`；门禁：`node tools/check-coverage-hot.mjs`。

## 0. 结论速览

| 维度 | 数值 | 口径 |
|---|---|---|
| 热更表消息号 | req 727 / resp 1064 / 并集 1298 | `proto/hot/msgmap.json` |
| 服务端 handler | **1030** | `server/src/index.ts` handler 表 |
| 服务端字面量下发号 | **976** | `ctx.send(<id>)` / `sendAs(<id>)` |
| C2S 客户端可达 | **1007**（有请求体 696 + 无请求体 311） | client-hot 源码引用 ∩ 热更表 |
| C2S 已实现 / 缺口 | **973 / 34**（96.6%） | 可达 ∩ handler |
| S2C 客户端有消费者 | **846** | client-hot 源码引用 ∩ 热更表 |
| S2C 已下发 / 缺口 | **752 / 94**（88.9%） | 消费者 ∩ 字面量下发 |
| S2C 协议不可下发 / 可下发缺口 | **21 / 73**（可下发口径 91.2%） | 两表均无 resp 类型者单列，不计入待实现 |
| 表外死号 | handler 15 / send 3 | 号不在 req ∪ resp |

## 1. 为什么不是「727 条全写 handler」

- 727 是**热更表里注册了请求类型的 C2S 号**，不等于客户端会发的号：客户端实际可达 1007 个（含 311 个无请求体、客户端发空包的号）。
- 727 个里有 696 个客户端真的会发（另有 311 个无请求体号同样会发）；剩下 31 个在 client-hot 里没有任何发送点，属官方保留/服务端专用；给它们写 handler 只会增加死代码，15 个表外死号已由门禁守住。
- S2C 同理：1064 个号里客户端只有 846 个消费者（`netFun` / `addEvent` / `RECEIVE_MSG` 三机制并集），剩下的是服务端侧或弃用号。

## 2. C2S 缺口按客户端模块归组（前 25）

| 模块 | 缺口号数 | 号列表（前 12） |
|---|---|---|
| `AprilFoolsZhuanPanView.ts` | 3 | 1857, 1858, 1859 |
| `TeamFubenWishDlg.ts` | 2 | 724, 725 |
| `MagicCorruptionView.ts` | 2 | 1303, 1304 |
| `TanTanView.ts` | 2 | 1852, 1853 |
| `BaoShiXiangQianDlg.ts` | 2 | 1962, 1964 |
| `BaoShiXiLianDlg.ts` | 2 | 1965, 1968 |
| `BaoShiChaCaoView.ts` | 2 | 1966, 1972 |
| `BaoShiChaCaoXiLianDlg.ts` | 2 | 1970, 1971 |
| `BaoShiDuoCaiInlayDlg.ts` | 2 | 1974, 1977 |
| `BaoShiGaiZaoDlg.ts` | 2 | 1975, 1976 |
| `ChongZhiManager.ts` | 2 | 2133, 2138 |
| `SelExtendEquipDlg.ts` | 1 | 1291 |
| `MagicZhuanHuaView.ts` | 1 | 1292 |
| `BaoShiGIDlg.ts` | 1 | 1961 |
| `BaoShiShengJiDlg.ts` | 1 | 1963 |
| `ChaCaoItem.ts` | 1 | 1967 |
| `BaoShiDuoCaiView.ts` | 1 | 1973 |
| `RechargeQianDaoView.ts` | 1 | 2132 |
| `RechargeLiBaoView.ts` | 1 | 2134 |
| `RechargeTotalView.ts` | 1 | 2137 |
| `TeamFbPassView.ts` | 1 | 2148 |
| `SpringBuyVitDlg.ts` | 1 | 2149 |

## 3. S2C 缺口按响应类型归组（前 20）

> 只统计**可下发**缺口（73 个）；另有 21 个号在两表都没有 resp 类型（encodeResp 会抛 no response type），协议层不可下发，见 §3.1。

| 响应类型 | 缺口号数 | 号列表（前 10） |
|---|---|---|
| `IdMsg` | 17 | 50, 183, 185, 194, 724, 779, 1291, 1292, 1303, 1395 … |
| `IntStrMsg` | 12 | 116, 119, 122, 475, 933, 1412, 1965, 1968, 1971, 1972 … |
| `Int2StrMsg` | 7 | 117, 478, 1612, 1640, 1781, 1820, 1970 |
| `IntMsg` | 6 | 36, 1504, 1505, 1852, 2135, 2149 |
| `Accepttask` | 6 | 1446, 1703, 1761, 1864, 1889, 2136 |
| `IdsMsg` | 3 | 115, 479, 1961 |
| `CombatLogList` | 2 | 967, 1908 |
| `Str3Msg` | 2 | 1501, 1791 |
| `XunBaoInfo` | 2 | 1857, 1858 |
| `Int2Msg` | 2 | 1859, 2148 |
| `Id2Msg` | 2 | 1962, 1964 |
| `CrossRequest` | 1 | 42 |
| `HaredInfo` | 1 | 45 |
| `Int2Str2Msg` | 1 | 114 |
| `PathReq` | 1 | 118 |
| `Int3Msg` | 1 | 197 |
| `IntStrMsgList` | 1 | 726 |
| `NianShouSettleMsg` | 1 | 751 |
| `GuildCombatLogList` | 1 | 1113 |
| `TaskDataAndSerProgress` | 1 | 1351 |

### 3.1 协议不可下发（21 号）

两表（`proto/hot/msgmap.json` 与 `proto/msgmap.json`）都**没有 resp 类型**：`proto.ts` 的 encodeResp 会抛 `no response type for msgId`，帧发不出去，客户端写了消费者也收不到。这些号只能走 C2S 的 `ack`（14 字节空体），不应算作待实现缺口。

`239 309 332 683 685 1054 1117 1304 1630 1631 1794 1811 1869 1870 1873 1955 1982 2016 2124 2125 2128`

## 4. 复现与门禁

```bash
cd /workspace/hardtime
node tools/coverage-hot.mjs                    # 摘要 + 数字
node tools/check-coverage-hot.mjs              # 门禁（死号=0 / 真机发过的号全有 handler / 棘轮不回退）
node tools/coverage-hot.mjs --md docs/proto-coverage-hot.md   # 重生成本文
```

> 诚实边界：本文只统计「可达面 / 已实现面」，不代表语义正确。已实现 handler 的字段级正确性由 `tools/check-proto-compat-full.mjs`（读键/写键比对）与各系统探针保证；缺口号当前的客户端行为是`GENERIC_RESP` 兜底（回全零合法包或跳过空包），不会让 UI 卡死，但面板是空的。
