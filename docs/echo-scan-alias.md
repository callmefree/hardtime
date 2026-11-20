# 回显层别名感知扫描与 461 自动进食持久化（第 219–220 轮）

> 本轮（第 220 轮）在 goal-7c02e5b2 第 9 轮内完成：把第 218 轮建立的「假完成」判据从「载荷直接由 d 字段拼成」扩展到「局部别名为请求字段」，锁定 461 自动进食道具选择的回显式假完成，并按 62 模式改为真正落库。零新增题材/数值编造，数据源全部来自仓库内 `server/data/config/ShopData.txt`。

## 一、结论摘要

| 号 | 原判定 | 新判定 | 依据 |
|---|---|---|---|
| 62 | 回显（第 218 轮已修） | 真互换 + 扣 500 | `docs/echo-facade-audit.md` |
| 402 | 回显（第 219 轮已修） | 只回 1/0，服务端无会话 | `docs/echo-facade-audit.md` 第八节 |
| 461 | 「IdMsg 回显，查物品 id」 | **假完成 → 本轮真落库** | 客户端 `ZiDongJinShiDlg` 点选即写 `playerData.zidongjinshiId`，服务端原样回显但重登被写死 `I0050001` 打回 |
| 541 | 未在候选表 | **假完成（归档，不修）** | 采集无「唯一实例/已采台账」，`CollectData` 只有静态配置，4 个场景复用 541；按 R5 不编造，记录不实现 |
| 1012 / 714 / 796 / 1824 / 483 | 新候选 | 假阳性 | 均为真实状态操作（房间机器人/入房/领取/升级+落盘） |

## 二、别名感知扫描器（第 220 轮方法）

- 脚本：`/workspace/.tmp/r220/echo_alias.py`。在第 218 轮 `gen_echo2.py` 基础上追加别名识别：
  ```
  alias = re.compile(r'\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)')
  ```
  右侧只由 `d`/请求字段/`Number`/`String` 组成时，把变量名并入 allowlist；handler 内仍排除 `addItemToBag|pushBag0|grantFwItem|grantSignItems|world.save|.money|.gold|delItem|.count -=|hcSpend|save(`。
- 结果：**候选数仍为 45**（`45 → 45`，不是「减少」），但组成变化：
  - removed `[62, 402]`：两者已在前两轮修复，不再是纯回显；
  - added `[541, 1012]`：别名形态让此前漏检的两个号进入候选。
- 与第 218 轮扫描器口径一致：先剥 `//` 与 `/* */` 注释（否则 handler 上方中文示例载荷会制造 121→166 条假命中），按 `\n  <id>: \(` 切块。

## 三、461 自动进食道具选择：证据链

### 客户端契约（已逐条核实）
- `client-hot/ZiDongJinShiDlg.ts`：点选道具后 `c.playerData.zidongjinshiId = n.itemId; f.sendMsg(I.C2S_461, { str: ... })`。
- `client-hot/ZiDongJinShiBtnView.ts` 的 `autoSetFood()`：按 `D.getInstance().getShopDataByType(4)` 与 `buylv` 自动升档；`getIsSetId()` 空串回退第一项。
- `client-hot/NetClient.ts`：`netFun[S2C_461] = function(n,t){ t && (F.playerData.zidongjinshiId = t.str, c.instance.emit(u.ZIDONG_JINSHI_SET)) }`。
  即服务端回什么，客户端就把本地选择改成什么；只在 code==0 时生效的分支由 `t &&` 保证 body 非 null。
- 已核实的客户端消费者：`NetClient`、`ZiDongJinShiBtnView`、`ZiDongJinShiDlg`（39 号另有 `GameUtils`、`NetClient`、`ReturnActivitySelectDlg`、`ZhuXiaoAccountDlg`，两者不可混为一谈）。

### 服务端原状与数据源
- 原 handler（`server/src/index.ts` 旧 10072）：`461: (d, ctx, uuid) => ctx.send(461, { str: String(d?.str ?? '') }, 0, uuid)` —— 纯回显，不碰任何状态。
- 登录载荷原写死 `zidongjinshiId: 'I0050001'`（`server/src/index.ts:14918`，现 14932）⇒ 选择重登必丢，是第 218 轮 62 的同形态假完成。
- `proto/msgmap.json` 与 `proto/hot/msgmap.json` 均为 req=IdMsg / resp=IdMsg；`LoginPlayerExtendRes.zidongjinshiId = 20`（`proto/hot/gamepb.proto`）。
- 合法候选表在仓库内：`server/data/config/ShopData.txt` 共 7 行 `type=4`（第 18 列），`shopId/itemId/buylv` 分别为 `S4_I0050001/I0050001/0,1`、`0,10`、`0,20`、`0,30`、`0,40`、`0,50`、`0,60`，verNum 全 0。
- `server/src/shop.ts` 已有 `loadShop(): Map<string, ShopRow>`、`allShop()`、`getShop()`，`ShopRow` 含 `type`、`needLv`（由 `buylv` 第二段解析）、`raw`（原列数组，buylv 为第 12 列）；`server/src/index.ts:8` 已导入 `allShop`。
- `client-hot/Const.ts` 的 `SHANGCHENG_TYPE.SHANGCHENG_NOMAL = 0` ⇒ 合法候选条件 `type===4 && buylv[0]===0 && needLv<=p.lv && itemId===want`。

### 实现（产品代码）
- `server/src/store.ts`：`PlayerRecord` 新增 `zidongjinshiId?: string`（自动进食选中的道具 id，缺省 I0050001）。
- `server/src/index.ts:461`：按 `allShop()` 校验上述条件；合法则 `p.zidongjinshiId = want` → `world.save()` → `ctx.send(461,{str:want},0,uuid)` + 日志；非法则 `ctx.send(461,{str:''},-1,uuid)`（**零值非空帧**，addEvent 回调直接读 `e.str`，空 ack 会 body=null 抛 TypeError）。
- `server/src/index.ts:14932`：`zidongjinshiId: p.zidongjinshiId || 'I0050001'`（保底仍为默认，避免老存档空串崩客户端 `getCfgById('')`）。

## 四、541 采集：假完成但归档不修

- `server/src/index.ts:3618`：`541: (d, ctx, uuid) => { const menId = String(d?.str ?? ''); ctx.send(541, { intValue: menId ? 1 : 0, strValue: menId }, 0, uuid); ctx.log('COPY COLLECT ' + (menId || '-')); }`。
- 客户端：`FubenBoxMonsterItem.collectResp` 收 code 0 即 `isReqCollect=!1, isCollecting=!0` 并读 `CollectData`；`FubenBossTreasureDlg` 收 code 0 就 `collectFinish({thingId:this.id, mainType:this.monster.mainType})` 关界面；`SkillControl.directDoCollect()` 连发 541/542；`FubenView.collectResp()` 弹 `CollectDlg`。
- `server/data/config/CollectData.txt` 只有 `id/mainType/subType/chantTime/resId/resId2/mapId/referPoints/name/...` 静态配置，没有「唯一实例/已采台账」概念，且四个场景复用 541；服务端也没有逐场景采集实例状态。按 R5（不为覆盖率编造数据）**记录不修**，与 combat-replay / 帮派 BOSS 同类：等场景实例模型或拍板后再评估。

## 五、其余新候选逐号定性

| 号 | 定性 | 证据 |
|---|---|---|
| 1012 | 假阳性 | 走 `addRobotToRoom/removeRobotFromRoom` + `broadcastRoom` |
| 714 / 796 | 假阳性 | 改 `room.join` + `room.autoAgree` + `broadcastRoom` |
| 1824 | 假阳性 | 走 `ultClaim(ctx.player)` |
| 483 | 假阳性 | 走 `dgUpgrade(p, d)` + `world.save()` |
| 341 / 1704 / 1762 / 1793 / 1920 / 1922 / 1513 / 1564 / 326 / 566 / 983 / 552 | 只读查询或恒失败累充礼包 | 不写状态；充值相关按 R3 不投入 |

## 六、验证矩阵

- `node --experimental-strip-types --check server/src/index.ts` / `server/src/store.ts`：SYNTAX_OK。
- `node tools/check-zidongjinshi-unit.mjs` → `ZIDONGJINSHI_UNIT OK pass=10 fail=0`（type=4 候选 7 行、needLv 边界、buylv 第一段、未知/非 type4 id 拒绝）。
- 端到端：`PORT=9131 PROTO_DIR=hot WORLD_FILE=/workspace/.tmp/r220/w.json node server/src/index.ts` 起服后 `TABLE=hot PORT=9131 WORLD_FILE=/workspace/.tmp/r220/w.json node tools/check-zidongjinshi.mjs` → `ZIDONGJINSHI_E2E OK table=hot pass=13 fail=0`。
  覆盖：首次登录 S2C_4 回显 → 461 落库 → 全新连接重登仍回 I0050003 → 三类非法请求回 -1 零值非空帧且不改落盘。
- 三项门禁与全量验收按本轮收尾记录（见 `docs/status.md` 第 220 轮）。

## 七、诚实边界
- 461 的「合法」只指服务端按仓库表校验了类型/等级/归属；不验证玩家是否真的拥有该道具、也不触发自动进食行为本身（那是客户端本地逻辑，服务端无进食会话）。
- 旧表 `proto/msgmap.json` 的 461 亦为 IdMsg，但端到端只在 HOT 表跑过；旧表若 461 请求类型缺失，探针会 SKIP 而非误报通过。
- 541 未做真机验证；归档判断基于静态代码与配置审阅，不排除后续发现场景实例台账后翻案。
- 本轮未触碰三个待拍板问题（question-17 的 q7/q10/q13），magicbox 第二期、combat-replay、帮派 BOSS 真实化均保持挂起。