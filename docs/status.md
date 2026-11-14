# 项目状态（2026-11-14）

> 《英雄冒险团》`com.yxmxt.hardtime.tt` 本地单机服务端 + 补丁客户端。这份表是「现在到底能玩到哪」的唯一口径，每次能力变化都要同步更新。

## 一、能跑通的链路（真机验证过）

| 环节 | 状态 | 关键证据 |
|---|---|---|
| 启动/登录（旁路 SDK） | ✅ | 补丁 1–3 + S2C_1 |
| 建角 / 选角 | ✅ | C2S_2 / C2S_3，角色落 `server/data/world.json` |
| 进场景（m1001 森林小教堂） | ✅ | S2C_4 → `doEnterMap` |
| 移动（摇杆） | ✅ | C2S_13/14 只做坐标回写 |
| 战斗（技能→伤害→死亡） | ✅ | C2S_111 → S2C_111，怪物 `MonsterData` 数值 |
| 怪物 AI（索敌/靠近/还手） | ✅ | 3.5 格索敌，`23001001` 近身攻击 |
| 掉落 + 自动拾取 | ✅ | S2C_18 → C2S_55 → S2C_10 |
| 经验/升级 | ✅ | `progress.ts` 自拟公式（配置里没有玩家经验表） |
| 死亡 / 复活 | ✅ | S2C_11(5011) → C2S_22 或 12 秒超时兜底 |
| 任务（接/交/进度/奖励） | ✅ | 421/422/423/428 + S2C_4 三字段；TM1001002 全流程 |
| 装备奖励 / 穿戴 / 脱下 | ✅（数据层） | `F` 前缀走 EquipsData，bag 4 ↔ 2/3 |
| 道具使用（药水/食物） | ✅（协议层） | C2S_6 → S2C_11 + S2C_10 |
| 断线重连 | ✅ | C2S_35 复用登录逻辑 |
| 通用兜底应答 | ✅ | 20 个 msgId 空包应答，黑名单 6 个 |
| 藏品/图鉴（数据+激活） | 🟡 | 1038 张卡全量下发、C2S_81/82/83 → S2C_84 已通（probe 验证）；UI 入口需角色 5 级 |
| 藏品/图鉴（激活+升级） | ✅ | 真机点「激活」→ C2S_81 → S2C_84 卡片变蓝框；升级消耗 `CangPinLvData` |
| 宝库开箱 | 🟡（协议 ✅ / UI 入口 ❌） | C2S_102 → S2C_102 + S2C_10 已通；`BaoKuDlg` 还没在任何可达界面出现 |
| 邮件（列表/详情/领取） | ✅ | 151/155/152/154 全通，真机「一键领取」弹恭喜获得 |
| 商店（限购/购买） | ✅ | 221 限购 + 222 购买，真机买「重生十字勛章」扣 150 弹恭喜获得 |
| 副本（进入/退出/首领信息） | ✅ | C2S_209 → S2C_201 换图、C2S_214 退出回野外、C2S_323 首领列表；f1007 内 4 首领自动生成 |
| 坐骑（列表/展示/升级） | 🟡（协议 ✅ / 骑马外观 ❌） | 682/684/683/681 全通，`S2C_11` 带 `net_mountId`；`probe-mount.mjs` 升级到 lv1，角色骑马渲染未验证（`docs/p2-mount.md`） |
| 装备强化（C2S_53） | ✅ | 消耗表按 `verNum` 分线（1001 那套是废线）；真机强化 +1、扣绑金与黑铁残片 |
| 野外刷怪（全地图） | ✅ | `tools/gen_spawns.mjs` 按 MapConfig 等级 + MonsterData 生成 20 张图，m1003 实测 SPAWN 6 只 |
| 协议覆盖度统计 | 📄 | `docs/p2-coverage.md`：已实现 34 / 226，实测发过 60 条 |

## 二、已知缺口

| 项 | 现象 | 线索 |
|---|---|---|
| ~~已穿装备不显示在槽位~~ | **已澄清：不是 bug**。面板顶部「冒险 / 挑战」是两套装备页：`bodyEquip1(bag 2)` = 冒险、`bodyEquip2(bag 3)` = 挑战。新手套装 `pType 3` 属挑战页，默认停在冒险页所以看不到；把 `F01000001` 放到 `bag 2 slot 0` 后角色手上立刻出现新兵大剑（装等 1、主手格 `Lv.1`） | `RoleZhuangBeiView.onEquipTabEvent(t){this.weidu=t+2}` / `roleComp.showPlayer({equipList: C.getItemsInfo(weidu)})` |
| 藏品图鉴 UI | 数据与协议已通，真机面板尚未逐项点验 | `CangPinView` 需 `so_cangpin`（5 级） |
| 冒险系统 | 只有红点兜底补丁，没有真实数据 | `MaoXianManger`，需要 `maoxianInfo` 全量模型 |
| 排行榜 / 公会 / 拍卖行 / 银行 | 通用兜底空包 | 需要各自的响应体语义 |
| ~~强化无数据~~ | **已修**：`zbStrengLvs` 按 `{weidu, lvs:[{it1,it2}]}` 全量下发，`C2S_53` 真机可强化，加成已并入 `net_attackStren(16)/net_magicStren(17)` | `docs/p2-strengthen.md` 第 8 节 |
| 战斗数值 | 伤害固定 10、怪物伤害取 `minAtk~maxAtk`，没有防御/暴击/闪避 | 走 `ReleaseSkillResp.attackResult` 枚举即可扩 |
| 掉落表 | 固定掉硬肉干 | 官方 `lootId`（如 `monster_1`）指向服务端私有表 |

## 三、日常命令

```bash
# 改客户端（repack + 签名 + 安装 + 启动）
bash tools/build.sh install
# 只重打包不安装
bash tools/build.sh

# 服务端
bash tools/restart-server.sh 27          # 参数只是日志分隔标记
tail -f /workspace/.tmp/server.log

# 假客户端验证（不开游戏）
node tools/probe-equip.mjs
node tools/probe-item.mjs I0060001
node tools/probe-task.mjs TM1001003
node tools/probe-relive.mjs

# 进游戏（装机后）
ADB=/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb
$ADB shell am start -n com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity
sleep 28 && $ADB shell input tap 450 1420   # 进入游戏
```

## 四、客户端补丁一览（`tools/repack.py`）

| # | 目的 | 锚点 |
|---|---|---|
| 1 | 把 `_isLocalTest` 打开并写死 IP/CDN | `static initNative(){` |
| 2 | 跳过 HD SDK init（否则 SDK 面板吞点击） | `C.init()&&this.initView()` |
| 3 | LoginTest 自动填账号并进游戏 | `onLoad(){S.initNative(),f.init(),` |
| 4 | 分发异常探针（唯一能看到真实 `TypeError` 的手段） | `l._dealFunCallBack&&...` |
| 5 | 资源 CDN 与配置 CDN 分离（`bsy2`） | `static init(){let t=o.getCdnUrl();` |
| 6 | 关掉全屏新手引导 | `showGuideView(e,t=!0){...}` |
| 7 | 「新技能」横幅 600ms 自动关（它会吞所有点击） | `showNewSkill()` |
| 8 | 藏品 `sortCardjItem` 缺项兜底 | `Cardsj.get(t.id)` |
| 9 | 冒险红点 `isRedPoint` 缺项兜底 | `t.some((t=>2===t.status))` |

## 对话/模态框坐标速查（MuMu 900×1600，随版本可能漂移）

| 场景 | 坐标 |
|---|---|
| 服务端重启后的「网络连接已断开」确定 | **(464,904)**（点完客户端会重发 `C2S_1` 重新登录，再点「进入游戏」(450,1470) 回图） |
| 「需要退出游戏吗？」取消 | (290,1090) |
| 角色页签 / 二级页签「强化」 | (255,1520) / **(370,1435)** |
| 强化面板「强化」按钮 | (320,1310) |
| 技能 1 / 战斗 / 装备格第一格 | (270,1268) / (450,1490) / (70,1032) |

> `input keyevent 4`（BACK）在主场景会弹出「需要退出游戏吗？」，是自动化里最常见的「点了没反应」来源；
> 触摸会话卡住时按一次 BACK 再取消，往往能恢复。
| 声望商店 | ✅ 限购列表 + 购买（223/224），服务端兼容 SImap 反向字段 | 入口未在 UI 里定位 |
| 神秘商店 | ✅ 列表 + 购买（226/227），货币回落金币 | 主城商店内 tab，未真机点开 |

## 覆盖度（2026-11-14 最后一轮快照）

- handler **72** 条；客户端实测发过 **76** 条，已实现 **67**、未实现 **9**（清单见 `docs/p2-backlog.md`）。
- 未实现的 9 条全部是「响应只有 repeated 字段」的消息：空列表编码 0 字节会被客户端当 `null`，假数据又会让 UI 渲染空行，所以保持「通用兜底 → 空包跳过」，不计入已实现。
- 强化等级已在 `S2C_4.zbStrengLvs` 里按真实存档下发（`{weidu, lvs:[{it1:槽位, it2:等级}]}`，实测 `weidu=2, slot0=7`），所以属性/红点不再依赖空数组。
- 强化加成**已接**（此前的「尚未接」是我误判）：`server/src/strengthen.ts` 的 `strenBonus(strengLvs)` 同时喂给两处——`S2C_111` 的伤害结算（`statsOf(lv).attack + strenBonus(...).atk`）与 `attrsOf` 的 `key 16/17`（攻击强度/法术强度）。本轮补的是「强化后立刻推一帧 `S2C_11`」，否则面板要等下一次属性变更才刷新：实测 `53{weidu:2,buwei:1}` → `S2C_11 attrs` 出现 `{16:"21"},{17:"18"}`。

## 拍卖行（已实现，2026-11-14）

- 8 条消息：163/171 浏览、164 上架、166 我的出售、161 下架、162 购买、169 记录、170 建议价。
- 挂牌表在 `server/data/auction.json`（种子 6 件）与 `world.json` 的 `auction` 字段。
- 探针 `tools/probe-auction.mjs` 全链路通过；真机 UI 未验收（见 `docs/p2-auction.md`）。
- 聊天：世界频道收发 + 广播 + 离线推送（351/352/356）——真机已验收
- 好友：列表/加/删/同意（371–377/380）——探针通过，真机登录自动拉列表

## S2C 覆盖度（第 51 轮新指标）

`tools/coverage.mjs` 现在同时统计「**msgmap 定义了响应类型、但捕获流量里服务端从未下发**」的 S2C：

```
S2C 未下发（198 / 303）
14 15 16 19 21 24 25 26 27 28 31 32 33 34 36 37 39 40 42 44 56 57 58 61 62 64 65 85 86 101 112 113 114 115 116 117 153 156 181 183 …
```

这是 P2「237 条消息全实现」目前最大的缺口——不是「客户端发了我没接」（那部分已 0），而是「原服务端会主动推、我还没推」。

按系统聚类的优先顺序：

| 优先级 | 消息 | 语义 | 缺口表现 |
|---|---|---|---|
| 1 | `15 CurrencyChangeResp` / `24 ParamChangeResp` | 货币与参数变化的统一推送 | 目前靠 `S2C_11` 兜着，UI 能用但非原版通道 |
| 2 | `112 BuffResp` / `113 IdsMsg` | buff 施加/移除 | 药剂 buffer、怪物 debuff 全都不显示 |
| 3 | `16 AroundPlayer` / `27 PlayersRes` | 周围玩家、玩家列表 | 多人世界无其他玩家 |
| 4 | `181 SkillMsg` / `183 TalentMsg` | 技能与天赋面板数据 | 天赋页是空的 |
| 5 | `61 ForgeResp` / `86 AttrStatisticsResp` / `37 MapChangeRes` | 锻造、属性统计、切图 | 对应面板无数据 |
