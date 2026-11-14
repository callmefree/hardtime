# 尊享特权（494）与几条面板类消息（424/426/652）

## 494 ZunxiangInfo：`intValue` 必须是配置 id

```
C2S_494 IntMsg{it}  → S2C_494 ZunxiangInfo{ repeated Int2StrMsg list }
Int2StrMsg{ string strValue=1; int32 intValue2=2; int32 intValue=3 }
```

- 客户端 `NetClient.netFun[S2C_494]`：`for(list) VipManager.updateVipStatus(list[n].intValue, list[n].intValue2)` 然后 `emit(TEQUAN_ZUNXIANG)`。
- `VipManager.getCountByTypeName(t)` 会 `getData(zunXiangData, status|"" )[t]` —— **拿 `intValue` 当 `zunXiangData.txt` 的主键回查**。所以乱发 id 会 `undefined.addDjCount` 崩（第一次实现按等级算档位，发了 1..10，而表里只有 1..4）。
- 正确做法：从 `zunXiangData.txt` 读真实 id 列表（4 行：`1 精灵要塞补给 / 2 失落遗迹秘宝 / 3 星光破晓徽章 / 4 神秘殿堂宝藏`），逐个下发 `intValue2 = 0`（未激活）。
- `VipManager._init()` 自己会发 `C2S_494{it:-1}`；我们忽略 `it`，一律回全量。

配置列（`zunXiangData.txt`）：`id name buff rechargeId gold dayGold addTgTime tgBossCount addDjCount copyMapVouchers freeConvey freemyyj bossRefTime mustLoot expJiaCheng gouhuoSkillLv decomItems equipDecom equipPutOnLv …`，其中 `addDjCount/equipPutOnLv/expJiaCheng` 等就是面板上「每日可领取 300 钻石」「怪物经验 +20%」的来源。

## 424 / 426 / 652：面板类，占位但非空

这三条都没有请求体，且响应**全零时编码成 0 字节**会被客户端当 `null`，所以必须塞一个非零字段保证编码非空：

| 消息 | 响应 | 塞的非零字段 |
|---|---|---|
| 424 | `MeiRiRenWuPanel{dayHyd,weekHyd,dayIndex,weekIndex,listMeiri,time,shareDayReward,shareWeekReward}` | `time = Date.now()` |
| 426 | `ZhanLingPanel{status,time,zlHyd,list}` | `time` |
| 652 | `LunZhiHuoDongInfo{...lzhdEndTime...}` | `lzhdEndTime`（7 天后） |

## 验证

探针 `tools/probe-misc.mjs`：494 60 B（4 条）、424 27 B、426 19 B、652 23 B，全部解码正常。

真机：福利面板 → 尊享 tab（入口 `(815,945)`，tab `(300,1534)`）完整渲染——标题「尊享」、四张特权卡（精灵要塞补给/失落遗迹秘宝/星光破晓徽章/神秘殿堂宝藏）、权益列表（每日可领取 **300 钻石**、怪物经验 **+20%**、托管挂机增强、托管时间增加 12 小时）、底部「领取今日奖励」。`[PAT]dispatch` 计数 **0**。
