# 客户端 1.0.482 → 1.0.486 协议差异（官方热更）

> 用途：服务端协议基线目前钉在 **1.0.482**（`proto/hot`）。本文件记录 1.0.486 官方包带来的增量，
> 便于将来切换基线时一眼看清「多了什么、改了什么、有没有删」。
> 生成时间 2026-11-23，源包取自真机 `/data/data/com.yxmxt.hardtime.tt/files/update_res`（已全量备份到 `backups/official-full-20261123/`）。

## 1. 版本事实

| 项 | 1.0.482（旧基线） | 1.0.486（当前官服） |
| --- | --- | --- |
| packageUrl | `https://bsy2.highgame.com.cn/azeroth/11091058/` | `https://bsy2.highgame.com.cn/azeroth/11171834/` |
| `assets/script/index.js` | 9,827,756 B / md5 `6ade9a4b07f993932999ed00fe6f1d85` | 9,958,722 B / md5 `6c83ee6121b435d7813dea5e5e08ed44` |
| `project.manifest` | 416,139 B（assets 2049） | 416,139 B（assets 2084） |
| JS 模块数 | 1423 | 1442（+19 新增模块，0 删除，43 变更） |
| APK | `input/yxmxt-base.apk` md5 `c5f7e7d8f97cd21287634149007aa3bf`（versionCode 115） | 同左（热更不改 APK） |

`project.manifest` 顶层键只有 `version / packageUrl / assets / updating`，**无签名/校验签名字段**；
`assets/script/index.js` 条目 `{md5,size,downloadState:2}` ⇒ 热更替换只要改 md5/size（见 docs/refs/official-recording.md §2）。

## 2. 复现命令

```bash
cd /workspace/hardtime

# (1) 全量提取官方客户端（真机，adb root）
#     -> backups/official-full-20261123/{base.apk,files/,shared_prefs/,databases/} 共 451 MB

# (2) 切模块（1.0.486 vs 1.0.482 基线）
python3 tools/extract_modules.py \
  --input backups/official-full-20261123/files/update_res/assets/script/index.js \
  --outdir /workspace/.tmp/r274/client-486 --diff client-hot/_index.json

# (3) 反生成 schema（decode() 的 case 表是字段号权威）
GAME_BUNDLE=backups/official-full-20261123/files/update_res/assets/script/index.js \
  node tools/gen_proto.mjs /workspace/.tmp/r274/proto486

# (4) 抽 msgmap（注意 --hot-schema 要指向新 schema，否则「引用未定义类型」断言会拦下）
python3 tools/extract_msgmap.py \
  --module /workspace/.tmp/r274/client-486/MessageProto.ts \
  --hot-schema /workspace/.tmp/r274/proto486/gamepb.proto \
  --hot-schema-json /workspace/.tmp/r274/proto486/schema.json \
  --outdir /workspace/.tmp/r274/msgmap-486 --report /workspace/.tmp/r274/msgmap-486.md
```

## 3. schema 差异（`proto/hot/gamepb.proto` 562 条 → 567 条）

**新增 5 条 message**（0 条删除）：

| message | 说明 |
| --- | --- |
| `TbCopyJindu` | 副本进度（被下面两个字段引用） |
| `ChallengeInfo` | 挑战信息 |
| `ChuanChengChallengeInfo` | 传承挑战信息 |
| `ZhanTuanZhuanChang` | 战团转场 |
| `ZhanTuanZhuanChangInfo` | 战团转场信息 |

**字段变更 3 处**（全部是追加字段，无改号/改类型）：

| message | 追加字段 |
| --- | --- |
| `PlayerMsg` | `int32 pifuLv = 43`（皮肤等级） |
| `CopyMapResultResp` | `TbCopyJindu copyJindu = 9` |
| `TbCopyMapStatus` | `TbCopyJindu tbJindu = 10` |

⇒ 1.0.486 对 1.0.482 是**纯增量**：旧表的解码器不会因为新包而解错。

## 4. msgmap 差异（`req 727→748`、`resp 1064→1099`）

- **删除 0 个、同号改类型 0 个**：官方没有回收任何消息号。
- C2S 新增 21 个：`1217 IdMsg / 1218 IdMsg / 1567 IdMsg / 1568 Id2Msg / 1570 IdMsg / 2152 IntStrMsg / 2154 Int2Msg / 2155 IntMsg / 2156 IntMsg / 2157 IntStrMsg / 2159 IntStrMsg / 2163 IntMsg / 2167 IntMsg / 2168 Int2StrMsg / 2169 IntStrMsg / 2170 IntStrMsg / 2178 IdMsg / 2179 IdMsg / 2191 Id2Msg / 2192 IdMsg / 2193 IdMsg`
- S2C 新增 35 个：

| id | 类型 | id | 类型 |
| --- | --- | --- | --- |
| 1217 | PlayerRankInfo | 2160 | IntMsg |
| 1218 | IdMsg | 2161 | NianShouInfo |
| 1566 | ChallengeInfo | 2163 | IntMsg |
| 1567 | ChuanChengChallengeInfo | 2164 | ArenaRankInfo |
| 1568 | Id2Msg | 2165 | NianShouSettleMsg |
| 1569 | TaskDataAndSerProgress | 2166 | NianShouMapMsg |
| 1570 | ZhanTuanZhuanChangInfo | 2167 | MzTeam |
| 2151 | QDInfo | 2168 | MzTeam |
| 2152 | IntStrs | 2169 | MzTeam |
| 2153 | FundInfo | 2171 | Str3Msg |
| 2154 | IntStrs | 2173 | IdMsg |
| 2155 | FundInfo | 2174 | IntMsg |
| 2156 | IntStrMsgList | 2175 | IntMsg |
| 2157 | IntMsg | 2177 | Partners |
| 2158 | NewYearInfo | 2178 | IntStrMsg |
| 2180 | IntMsg | 2181 | IntMsg |
| 2191 | Id2Msg | 2192 | IdMsg |
| 2193 | IdMsg | | |

（表中 2177 `Partners`、2158 `NewYearInfo`、2161 `NianShouInfo` 是**新系统**消息：
伙伴 / 新年 / 年兽。2191–2193 与 2173–2181 多为战团与通用容器复用。）

## 5. 对自服的影响与决策

1. **不整体迁移基线**：`proto/hot` 仍是 1.0.482。1.0.486 的增量集中在「战团/传承挑战/年兽/伙伴」等新系统，
   迁移会一次性抬高 COVERAGE 的 s2c 缺口（+35）与 handler 面，收益不成正比。
2. **录制侧不受影响**：用 1.0.482 的 `proto/hot` 解 1.0.486 官服流量，`decodeFail=0`（8318 帧实测，见
   docs/refs/official-recording.md §5）——因为新增消息号只出现在那几个新系统里，日常打怪/任务/背包链路没变。
3. **真要迁的时候**：把 `/workspace/.tmp/r274/proto486/gamepb.proto` 与 `msgmap-486/msgmap.json` 覆盖到
   `proto/hot/`，再按 `ROADMAP` 流程补 handler；旧表是它的严格子集，不会解错，只会多出未处理号。
