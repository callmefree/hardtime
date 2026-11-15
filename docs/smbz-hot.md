# 神秘宝藏（shenmibaozang）—— 9 号热更消息落地

本轮（第 90 轮）落地神秘宝藏活动的签到 / 兑换 / 免费礼包 / 活动版本号，共 9 个消息号。
服务端实现：`server/src/smbz.ts`；handler：`server/src/index.ts`（`1281`–`1289` 段）；探针：`tools/check-smbz.mjs`（`--unit` 78 断言 + e2e 47 断言）。

## 一、消息表

| 号 | 请求类型 | 响应类型 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 1281 | 无 | QDInfo | ShenMiBaoZangManager.initData / SMBZSignedView | 签到面板：`awards[].qdIndex` = SMBZSignedData.day，`state` 1 未到 / 2 可领 / 3 已领；同时补推 1285 |
| 1282 | IntStrMsg{strValue:SMBZSignedData.id} | IntStrs{id:int, strs} | SMBZSignedView 领取 | `strs` 回该档 id 字符串（客户端拿它反查 item 拼奖励面板），`id` 恒 0 |
| 1283 | 无 | NewYearInfo | SMBZExchangeView.getNewData / 红点 | `ydAllcount` = 背包里兑换币（SMBZActData.exChangeItemId）实时数量、`ydcount` = 今日已换、`huodongdata[].strValue` = 兑换 id / `intValue` = 已购次数 |
| 1284 | IntStrMsg{intValue:数量, strValue:兑换 id} | 无（空 ack） | SMBZExchangeView / SMBZBuyView | 按 `currPrice × 数量` 扣兑换币；`buyNum != -1` 时超出部分截断；成功后再推 1283 |
| 1285 | 无 | Int2Msg{it1:活动, it2:兑换} | ShenMiBaoZangManager 监听（只收不主动发） | 按 activityOpenTimeData 的绝对时间算开闭，只回 0/1 |
| 1286 | 无 | Accepttask | SMBZGiftView / ShenMiBaoZangManager 红点 | `list[].it1` = SMBZGiftData.id（int）、`it2` 1 可领/可买 / 2 已领 |
| 1287 | IntMsg{it:SMBZGiftData.id} | IntMsg{it} | SMBZGiftView 免费档领取 | 只结算 `currPrice == 0` 的免费档，付费档回 -1（客户端走 sendRechargeById） |
| 1288 | IdMsg{str:'shenmibaozang_huodong'} | IntMsg{it:verNum} | ShenMiBaoZangManager.initData / ShenMiBaoZangDlg | 内容版本号，决定客户端用 SMBZ*Data 里哪一套（verNum 0/1） |
| 1289 | 无 | HuodongVerNumRes | 客户端无消费者（MessageProto 常量） | 批量版本号，两个活动 key 各回 0 |

## 二、载荷不变量（客户端不判空，破一条就空面板或崩）

1. **`IntStrs.strs` 里必须是 SMBZSignedData.id 字符串**：`SMBZSignedView.getPanelReward` 拿 `strs` 每一项去 `getData(SMBZSignedData, str)` 反查 `item` 拼奖励面板，回别的值面板就是空的。
2. **`QDInfo.awards[].qdIndex` 必须等于表里的 `day`**（1/2/3），客户端按 `qdIndex == day` 精确匹配取状态，缺项按 1（未领）兜底。
3. **`NewYearInfo.ydAllcount` 是背包实时统计的兑换币**，不是存档余额；客户端拿它直接判断「够不够换」与买满数量。
4. **`Accepttask.list[].it1` 是 int**（SMBZGiftData.id），客户端 `getData(SMBZGiftData, e.it1)` 直接取值；`it2` 只能是 1/2，红点判定依赖 `currPrice == 0 && it2 == 1`。
5. **`hdEndTime` 是毫秒字符串**（`String(end * 1000)`），而 `activityOpenTimeData.txt` 里的 opentime/endtime 是秒——两者不能混用。

## 三、时间与内容版本模型

- 活动开闭：`smbzOpenState()` 读 `activityOpenTimeData.txt` 的 `shenmibaozang_huodong`（1776355200–1776614399）与 `shenmibaozang_duihuan`（1776355200–1776700799），与服务器时间比较后回 `{act, ex, end}`，1285 只发 0/1。
- 内容版本：SMBZ*Data 里 `verNum` 0/1 是两套内容，服务端固定回 **0**（`smbzVerNum()`），因此签到 3 档（id 1/2/3）、兑换 16 档、礼包 20 档全部取 ver 0。
- 注意 `activityOpenTimeData.txt` 的第 5 列是 **serverDay** 而不是 verNum（shenmibaozang 两行都是 8），不能拿来当内容版本。

## 四、客户端语义定案

- `ShenMiBaoZangManager.initData()` 进界面连发 1288 / 1281 / 1283 / 1286；四份回包分别喂签到、兑换、礼包与版本号，缺任何一份界面会停在 loading。
- 签到状态语义与 TBSignState 同构：**2 = 可领**（点亮按钮并发 1282）、**3 = 已领**、6 = 看广告再领（服务端不发 6）。
- 兑换的 status 由客户端自算：`buyNum == -1` → 不限购、`intValue < buyNum` → 可买、否则售罄；服务端只需保证 `intValue` 是「已购次数」且不超 `buyNum`。
- 礼包 `it2 == 0` 是客户端自己的「未解锁」占位（服务端不发），付费档点击走充值回调，不会发 1287。
- 1285 只有 S2C 监听、1289 只有 MessageProto 常量：两个号都不由客户端主动请求，1285 靠 1281 的补推、1289 仅保证帧非空。

## 五、诚实边界

- 活动窗口（2026-04）相对本地时间（2026-11）已过期，1285 会诚实回 `it1 = it2 = 0`；服务端仍照常服务各面板，方便联机验证，不像客户端那样把入口藏掉。
- 兑换币数量来自背包实时统计，没有独立钱包；礼包/兑换限购只记在 `PlayerRecord.smbz` 存档里（按内容版本号隔离、跨日清 `today`）。
- 付费礼包不落单：1287 直接拒绝付费档，充值链路不在本轮范围。
- 排行榜 / 累计签到 `leiJiAwards` 恒空数组（SMBZ 表里没有对应配置行）。

## 六、复现

```bash
# 单测（纯逻辑，不需要服务端）
node tools/check-smbz.mjs --unit
# 端到端（隔离服，world 需给 test1 种入兑换币 I0120017:500）
PORT=9110 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=/workspace/.tmp/sm90/world.json \
  node --experimental-strip-types server/src/index.ts
PORT=9110 WORLD_FILE=/workspace/.tmp/sm90/world.json node tools/check-smbz.mjs
```

验收口径见 `tools/acceptance.sh` 的 `smbz` / `smbz_unit` 两项。
