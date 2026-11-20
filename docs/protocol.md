# 协议层：帧格式、消息号表、编解码

所有结论都来自 `client-js/` 的原文（`SocketManager.ts` / `NetClient.ts` / `MessageProto.ts` / `gamepb`），并与真机抓包互相印证。

## 1. 传输

WebSocket 二进制帧，payload 结构随方向不同。

### C2S（8 字节头）

```ts
// client-js/SocketManager.ts -> _sendPbMsg(msgId, socket, payload, uuid)
const buf = new ArrayBuffer(8 + payload.length);
dv.setInt16(0, payload.length + 6, true); // 长度（含 6 字节头）
dv.setInt16(2, 3, true);                  // 类型：3 = protobuf
dv.setInt16(4, msgId, true);
dv.setInt16(6, uuid, true);
// payload 从 offset 8 开始
```

另有 `sendBinaryMsg`（16 字节头，类型 5）走非 protobuf 通道，目前只在移动/表情一类逻辑里用过。

### S2C（14 字节头）

```ts
// client-js/SocketManager.ts -> onMessage(buf)
const s = dv.getInt32(0, true);   // 仅作「有没有载荷」标志：s>0 才 slice 载荷
const n = dv.getUint16(4, true);  // 类型：3 = protobuf，5 = raw
const c = dv.getUint16(6, true);  // msgId
const i = dv.getUint16(8, true);  // uuid（回显请求的 uuid，否则客户端 ~2.5 s 后断开）
const a = dv.getInt32(10, true);  // code：>=0 正常，<0 错误
const o = buf.slice(14);          // protobuf 载荷
```

`code < 0` 时客户端不按 msgId 解码，而是统一用 `S2C_20 ErrorMsg{errorNum,param}` 解析并 `showErrorByCode`。

**重要**：`s` 不是长度校验，服务端写 `payload.length === 0 ? 0 : payload.length + 12` 即可。

## 2. 消息号表

`proto/msgmap.json`：从 `client-js/MessageProto.ts` 的 `reqProtoMap.set(N, X)` / `respProtoMap.set(N, X)` 抽取。

- C2S 226 条，编号 1..750；S2C 303 条，编号 1..753；142 个编号双向都有。
- 同名不代表同结构：`IntMsg`/`IdMsg` 被大量复用。
- 客户端会发一些在 `msgmap` 里**没有 req 类型**的裸消息（如 `C2S_7/23/221/223/233/377/426/696`，载荷为空），按「动作」处理即可。

> **热更包（1.0.482）消息号表**：官方热更 `client-hot/MessageProto.ts` 已扩到 C2S 727 / S2C 1064，隔离产物见 `proto/hot/msgmap.json`，逐条 diff 与新增清单见 `docs/hot-msgmap-diff.md`。旧表是严格子集（无删除、仅新增与 33 条重命名），但热更 `gamepb.proto` 有 562 消息、其中 75 个同名消息字段定义有变化，且 `proto/msgmap.json` 被 33 个文件依赖，故**不覆盖本节旧表**；本仓运行时与进度口径仍以上面的 226/303 为准，切换到热更表前需整体接入并重跑 38 探针。

常用几条：

| 号 | C2S | S2C |
| --- | --- | --- |
| 1 | `LoginAuthReq` | `LoginAuthRes{openTime, serverTime, players:[AuthPlayer]}` |
| 2 | `CreatePlayerReq{race,vocation,name,sex,yqm}` | `LoginAuthRes`（回新角色列表） |
| 3 | `IdMsg{str: roleId}` | `LoginPlayerRes`（角色主数据） |
| 4 | — | `LoginPlayerExtendRes`（扩展数据，客户端收到才 `doEnterMap`） |
| 5 | `IdMsg{str: 时间戳}` 心跳 | `IdMsg{str}`（必须回显 uuid） |
| 8 | `IntMsg{it: 背包维度}` | `ItemsResp{weidu, items}` |
| 20 | — | `ErrorMsg{errorNum, param}` |

## 3. protobuf 运行时与 schema 反生成

- 业务消息的静态类在 `client-js/gamepb.js`（582 KB）里，是 **protobufjs 的 CJS factory**，没有 `.fields` 元数据，只有 `create/encode/decode/fromObject/toObject`。
- 编解码器（`tools/pb.mjs`）：把 factory 文本整段抠出来，用 `new Function('t', 'return ' + src)((k,v)=>v)` 注入 no-op 导出函数，`require("protobufjs/minimal")` 交给 npm 的 protobufjs 7.6.6 → **237 个消息类型全部可直接 encode/decode**，且与客户端字节一致。
- schema 反生成（`tools/gen_proto.mjs`）：以 **decode 的 switch-case 表**为准（比 encode 更好解析）：
  - `case 3: r.port = t.int32();` → 标量字段
  - `r.players.push(p.AuthPlayer.decode(t, t.uint32()));` → `repeated AuthPlayer`
  - 产出 `proto/gamepb.proto`（`syntax="proto3"; package hardtime;`）与 `proto/schema.json`：237 消息 / 1096 字段 / 0 空消息 / 0 未解析类型。
- 等价性证明（`tools/verify_proto.mjs`）：对每个消息造一份含 repeated 双元素、嵌套深度 2 的样例，客户端静态类与反生成 .proto 各自编码 → **237/237 字节完全一致**。

## 4. 服务端实现要点（`server/src/`）

- `proto.ts`：`loadSync(proto/gamepb.proto)` + `msgmap.json`；`decodeReq` 用 `toObject(..., {longs:Number, enums:Number, defaults:false})`。
  - `coerce()`：按字段类型把 number 收敛成 string（客户端多处 `.split()` / 字符串比较）。**repeated / map 字段必须原样放行**，否则会报 `canAcceptTasks: string expected`。
  - `blank(typeName)` / `blankResp(msgId)`：按反射把每个字段填 `0 / "" / [] / {}`（深度 2）。**发稀疏对象必然踩客户端 undefined 解引用**，一律先 `blankResp` 再覆盖。
- `frame.ts`：`parseC2S` / `buildS2C` / `describeC2S`。
- `index.ts`：每个连接一个 `Ctx`；所有帧写 `captures/traffic-<ts>.jsonl`（`kind,msgId,uuid,code,name,hex,data`）。

## 5. 协议层的隐性约定（踩过的坑）

| 约定 | 后果 |
| --- | --- |
| `S2C_5` 必须回显请求的 uuid | 不回显 → 客户端 2.5 s 后判定超时断开 |
| `LoginPlayerRes.name` 格式是 `前缀.名字`，客户端 `split(".")` 取 `[1]` | 不带点 → 头顶名字显示 `undefined` |
| `LoginPlayerRes.mapId` 必须是 `MapConfig` 里的字符串 key（如 `m1001`） | 用数字 → `doEnterMap` 里 `getData(MapConfig, id).resId` 抛 `reading 'resId'` |
| `LoginPlayerExtendRes.waiGuans` 必须按 type 分桶给齐（0/1/2） | 缺桶 → `getShowCfgByType` 里对 null 取 `length` 崩溃（背包初始化时触发） |
| `LoginPlayerExtendRes.skillTalentSet` 至少一条含 `index` | 空数组 → `updateSkillPreset` 读 `[0].index` 崩溃；`[{}]` 也不行 |
| `ItemsResp.items[].currIndexX` 是背包维度、`currIndexY` 是格子序号 | 反过来 → `initItemInfo` 里 `itemsInfo[x]` undefined 崩溃 |
| 属性 key 见 `client-js/NetAttConst.ts` | 缺 `net_currHp/net_currMp/net_name` → 血条 0/100、名字 undefined |

## 6. 属性 key 速查（`client-js/NetAttConst.ts`）

`net_id=0`、`net_maxHp=18`、`net_maxMp=23`、`net_currHp=24`、`net_currMp=25`、`net_speed=32`、`net_lv=20000`、`net_exp=20006`、`net_maxExp=20007`、`net_money=10001`、`net_gold=10003`、`net_zhanli=20024`、`net_x=5001`、`net_y=5002`、`net_dir=5003`、`net_template_id=5005`、`net_name=5013`、`net_dead=5011`、`net_title=5012`。

服务端目前只发了 `lv / exp / maxExp / maxHp / maxMp / currHp / currMp / speed / name` 与 `money / gold` 货币段。


## 通用兜底应答（P2 铺开阶段）

`server/src/index.ts` 的分发器末尾：若某个 `C2S_x` 没有专属 handler，**但 `msgmap` 里存在同名响应**，就用 `blankResp(x)`（反射生成的全零/空数组合法包）回一帧，uuid 原样回显，日志 `generic resp C2S_x -> S2C_x <Type>`。

理由：客户端大量请求走 `sendMsgCallBack`，等不到回调就一直转圈/不刷新。空包至少让回调走完。

- 开关：环境变量 `GENERIC_RESP=0` 关闭。
- 日志只打每个 id 第一次（`genericLogged`）。
- **黑名单 `GENERIC_SKIP = {356, 377, 401, 621, 696, 734}`**：这些响应体是「嵌套单体」（如 377 联系人 `LianxiRen`、401/621/734 的 `list`），客户端 handler 直接解引用嵌套对象，空包会抛 `Cannot read properties of null`。实测这些必须走静默或等真正实现。
- 进图实测：自动应答 20 个 id（151/188/221/223/233/404/424/426/461/494/495/631/652/682/684/721/731/736/743/746），logcat `[PAT]dispatch` 计数 0。

## 通用兜底的空载荷陷阱（2026-11-14 修）

`blankResp(msgId)` 生成的全零包**编码后可能是 0 字节**（当响应体只有 `repeated` 字段时，空数组不占字节）。
而客户端 `SocketManager.onMessage` 用 `s=getInt32(0)` 判断「有无载荷」，`s<=0` 时把载荷置空，handler 收到的就是 `null`：

```
[PAT]dispatch 326 code 0 Cannot read properties of null (reading 'list')
```

修法：通用兜底发出去之前先试编码，`length === 0` 就**整帧不发**，并打 `generic skip(empty) C2S_x -> S2C_x <Type>`（每个 id 只记一次）。

当前会被跳过的一批（进图即触发）：`494 ZunxiangInfo`、`721 TeamFuBenStatus`、`221/223 SCInfoList`、`188 QuickMoveResp`、`326 QinJiaoInfo`。
加了这个 guard 后，进图 + 打开副本大厅的 `[PAT]dispatch` 计数为 **0**。

## 属性推送的三个通道（S2C_11 / 15 / 24）

`client-js/NetClient.ts` 里三个 id 挂的是同一个处理函数：

```js
this.netFun[cn.S2C_11] = (n, t) => { 0 == n && t && w.setPlayerAttr(t) };
this.netFun[cn.S2C_15] = (n, t) => { 0 == n && t && w.setPlayerAttr(t) };
this.netFun[cn.S2C_24] = (n, t) => { 0 == n && t && w.setPlayerAttr(t) };
```

载荷都是 `{id, repeated Pmap attrs}`。原版语义（按语义拆分，客户端等价）：

| 通道 | 用途 | 本服务端 |
|---|---|---|
| `S2C_11 AttributeChangeResp` | 等级/血量/属性/战力等 | ✅ 一直在用 |
| `S2C_15 CurrencyChangeResp` | 货币（10001 金币 / 10002 绑金 / 10003 钻石 / 10004 绑钻） | ✅ 第 52 轮接入 |
| `S2C_24 ParamChangeResp` | 其它参数变化 | 暂未单独使用（走 11） |

实现是 `server/src/index.ts` 的 `pushAttrs(ctx, id, attrs, uuid)`：按 key 把货币拆到 `S2C_15`、其余拆到 `S2C_11`，两个都为空则什么都不发。**因为客户端两个 handler 完全相同，拆分不会改变表现，只是回到原版通道。**

`tools/probe-attr.mjs` 验证：杀一只怪后 `S2C_15 keys=[10001,10003]`、`S2C_11 keys=[20000,20006,20007,18,23,20024,3016,16,17]`，互不串台。

## Buff 通道（S2C_112）

`S2C_112 BuffResp{id, repeated BuffMsg buffs}`，客户端 `BuffManager.updateBuff` 直接吃：`type 0` 添加、`type 1` 移除，`tId` 必须是 `BuffData.txt` 的主键（`recoveryHpMp` 定时回血回蓝 / `combatState` 战斗状态 …）。

当前实现：吃持续恢复类食物（`ItemRecoveryHpBuff`，如 `I0050001` 硬肉干）→ 挂 `recoveryHpMp` 6 秒（`letfTime=6000`），到时自动推 `type=1` 移除。`tools/probe-buff.mjs` 双向验证通过。

第二条 buff：怪物打玩家时挂 `combatState`（`BuffData.txt` 里「战斗状态」5 秒），`hasBuff()` 去重避免每次挨打都推一帧。`tools/probe-buff.mjs` 现在同时校验 `recoveryHpMp`（吃东西）与 `combatState`（挨打）。

## 天赋三件套：C2S/S2C 同号的坑（2026-11-14）

`190/191/192` 在 `proto/msgmap.json` 里 req 与 resp 都是 `IntMsg{it}` / `IdMsg{str}` / `IntMsg{it}`，即客户端发 C2S 与收 S2C 用同一个号。此前无专属 handler，全靠通用兜底回 `blankResp`：`190/192` 回 `{it:0}`、`191` 回 `{str:''}`，编码后是 2 字节非空帧（`0800` / `0a00`），真会进客户端 `TalentManager.talentUpgrade` → `this.talentGameData[''].lv+=1` TypeError。

修法：`server/src/index.ts` 给 3 个号加专属 handler，`decodeReq` 拿到合法 `it` / 非空 `str` 就原样回显（`ctx.send(191, {str:v}, 0, uuid)`），拿不到（`decodeReq` 返回 `null`，如 `MapManager.enterMap/leaveMap` 发的 `{strValue}/{intValue}` 被 `fromObject` 丢键后载荷 0 字节）只回 `ctx.ack(...)` 空帧，客户端 `t&&` 守卫安全跳过，不误触发天赋逻辑。

`ctx.ack` 只 `ws.send(buildS2C(...,Buffer.alloc(0)))`、不写 traffic log（所以抓包里看不到成功帧）。**第 215 轮口径更正**：`tools/coverage-hot.mjs` 现在把 `ctx.ack` / `ackCode(ctx, <id>)` 计入下发点，并单独区分「带 body / 仅 ack 空帧」两套口径——旧版漏收 ack，曾把 20 个「成功即空帧」的号误算成 S2C 缺口（见 `docs/gap-traffic-evidence.md`）。取证 `tools/probe-talent.mjs` 与 `captures/traffic-talent-echo-19100.jsonl`。
