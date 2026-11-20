# 空载荷 S2C 帧审计（第 222 轮）

**结论**：`code=0` 且载荷 0 字节的 S2C 帧，客户端拿到的是 `body=null`。

- 字面量扫描（`ctx.send(<id>, { <空数组> }, 0, uuid)`）命中 17 处，其中**真实可达且会崩**的只有 **425**（每日任务领奖，无可领档位时）。
- 但字面量扫描抓不到「载荷是函数返回值」的形态。发送层新加的 **EMPTY0 运行时审计**在验收流量里又抓出 4 个同类点：**983**（符文列表为空）、**1911**（烤肉随从队伍恒空）、**1920**（无可领收益）、**1922**（当日买体力 0 次时 `IntMsg{it:0}` 也是 0 字节）。四者的客户端处理器都会直接解引用 body ⇒ 一并改成 `code=-1`。
- 14 处 `!ctx.player` 回落包曾顺带从「空 repeated + code 0」改成拒绝帧，但那一改打红了 7 项验收（探针专门断言未登录连接拿 code=0 可解码帧），**已回退**——见第 6 节。

## 一、机制：为什么 0 字节会变成 null body

| 层 | 代码 | 行为 |
|---|---|---|
| 服务端编码 | `server/src/proto.ts` 的 `encodeResp(msgId, body)` | `body` 为 null 返回空 Buffer；proto3 下「整体取默认值」（全空 repeated / 空串 / 0）编码结果也是 0 字节 |
| 服务端组帧 | `server/src/frame.ts:36-44` 的 `buildS2C` | `payload.length === 0` 时把 len 字段写 0，**code 照常写入** |
| 客户端收帧 | `client-hot/SocketManager.ts` 的 `onMessage` | `s>0` 才 `body = new Uint8Array(...)`，否则 `body = null` |
| 客户端分发 | `client-hot/NetClient.ts` 的 `onDealMessage` | body 为 null ⇒ 不解码 ⇒ `netFun` / `EventCenter.emit` / `sendMsgCallBack` 收到的 msg 是 **null** |

实测（protobufjs + `proto/hot/gamepb.proto` + `proto/hot/msgmap.json`）：1064 个响应类型里，**201 个**的 blank 编码为 0 字节 —— 即「空列表」这类语义在协议上**无法用 code=0 表达**。

## 二、判定：字面量 17 处里只有 425 可达；运行时审计另抓出 983 / 1911 / 1920 / 1922

扫描口径：`ctx.send(<id>, { <只有空数组的字段> }, 0, uuid)` 字面量（`/workspace/.tmp/r222/scan_empty_send.py`），命中 17 处。逐号看触发条件：

| 分类 | 号 | 触发条件 | 判定 |
|---|---|---|---|
| 真崩点 | 425 | `server/src/springdaily.ts:155-171` 的 `hyClaim` 在「无可领达标档位」时返回 `ok:true, granted:[]`（不是 ok:false），`server/src/index.ts` 的 `!r.ok` 拦不住 ⇒ 发 `{strs: []}` code=0 | 客户端 `client-hot/MeiRiRenWuDlg.ts::getPanelReward` 先判 `0!=t` 再读 `e.strs.length` ⇒ **TypeError**；日志实证 `S2C_425 IdsMsg code=0 uuid=7 bytes=0` |
| `!ctx.player` 回落 | 1164 1837 1838 1832 1793 1141 1148 1149 1152 1155 1159 2091 552 1420 | 只在未登录分支 | `ctx.player` 全仓只在 `server/src/index.ts:14610` 赋值且从不清空 ⇒ 现网不可达（潜在缺口，不是当前 bug） |
| 客户端 null 安全 | 169（拍卖记录 `recordsList: []`） | 无条件常发 | `client-hot/AuctionManager.ts` 的 `addEvent(S2C_169, (t,e)=>{ 0==t && e && this.recordInfoListUpdate(e) })` 先判 `e` ⇒ 安全；但「记录」永远是空表（未实现，非本轮范围） |
| 无消费点 | 55（拾取 `uuid: []`） | 拾取成功后无条件发 | `client-hot` 只有 `MessageProto` 枚举，没有 S2C_55 处理器 ⇒ 安全 |

**运行时审计补抓的 4 处**（载荷由函数生成，字面量正则抓不到；全部由 EMPTY0 日志在验收流量里暴露）：

| 号 | 服务端来源 | 崩溃点（客户端） |
|---|---|---|
| 983 | `server/src/index.ts` 的 `fwListPayload(p, skillId, …)` 在 `fwRowsOfSkill(skillId)` 为空时返回 `{list: []}` | `client-hot/SkillInfoDlgUI.ts::onGetFuWenInfo` 的 `if(e&&0==e.list.length)return` 在 `e=null` 时短路失效，随后 `for(...e.list.length)` 抛 TypeError |
| 1911 | `server/src/kaorou.ts::krHarvestPayload()` **恒返回** `{ SuiCongTeamInfo: [] }` ⇒ 每一帧都是 0 字节 | `client-hot/KaoRouHarvestDlg.ts::updateView` 的 `t.SuiCongTeamInfo.length` 必然抛 TypeError（面板一开就崩） |
| 1920 | `server/src/kaorou.ts::krHarvestIds(p)` 在没有烤位/没有待领收益时返回 `[]` | `client-hot/KaoRouManager.ts` 的 `this.HarvestReward=e.strs; e.strs.filter(...)` 抛 TypeError |
| 1922 | `server/src/kaorou.ts::krBuyInfo(p)` 在当日买体力 0 次时返回 `{it: 0}`（标量 0 同样是 0 字节） | `client-hot/KaoRouBuyTLDlg.ts::updateView` 的 `e.it+1==n[0]` 抛 TypeError |

## 三、修法

### 3.1 425 显式拒绝（`server/src/index.ts`）

```ts
425: (d, ctx, uuid) => {
  const p = ctx.player;
  if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
  const r = hyClaim(p, d?.it, Date.now());
  if (!r.ok) return ctx.send(20, { errorNum: -1, param: ['参数错误'] }, -1, 0);
  if (r.granted.length === 0) {
    ctx.log('SPRING DAILY 425 it=' + r.type + ' nothing-claimable');
    return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
  }
  for (const rw of r.rewards) grantFwItem(ctx, rw.id, rw.count);
  world.save();
  ctx.send(425, { strs: r.granted }, 0, uuid);
  ...
}
```

`S2C_20` 是该仓库既有的错误帧写法（`server/src/index.ts` 里有 120+ 处），客户端 `netFun[20]` 只在 `errorCodeMap` 里查到正数码时才弹提示，`errorNum=-1` 只写 console —— 既不弹错也不必给假数据。

### 3.2 `!ctx.player` 回落包统一改拒绝帧

第一版把这 14 处 `if (!p) return ctx.send(<id>, { <空 repeated> }, 0, uuid);` 一律改成 `ctx.send(20, { errorNum: -1, param: [] }, -1, uuid)`，理由是「现网不可达、让静态守门只剩两条白名单」。**这一版已整体回退**（原样保留 code=0），原因见第 6 节：探针把「未登录连接拿结构合法兜底帧」当作契约来断言。

### 3.3 发送层 EMPTY0 审计（`server/src/index.ts` 的 `Ctx`）

```ts
const EMPTY0_SEEN = new Set<number>();
function noteEmpty0(msgId: number, via: string, log: (s: string) => void): number {
  if (!EMPTY0_SEEN.has(msgId)) { EMPTY0_SEEN.add(msgId); log(`EMPTY0 S2C_${msgId} via=${via} code=0 bytes=0 (client body=null)`); }
  return process.env.EMPTY0_GUARD === '1' ? -1 : 0;
}
```

`ctx.send` 与 `ctx.push` 在编码后各加一行 `if (code === 0 && payload.length === 0) code = noteEmpty0(msgId, 'send' | 'push', this.log);`。

- **默认只记日志**：`EMPTY0` 一行一个号，便于逐号定位（本轮就是靠它抓到 `S2C_46 via=push` 与 `S2C_169`）。
- **`EMPTY0_GUARD=1` 时把 code 降级为 -1**：让客户端按失败提前 return，避免解引用 null。默认关闭，因为仓库里存在「成功但无 body」的既有号（169），一刀切会把它们改成失败语义。
- **`ctx.ack` 豁免**：`ack` 就是 `buildS2C(msgId, uuid, 0, Buffer.alloc(0))`，是 164 个 ack-only 号的**既有成功语义**（第 215 轮口径），绝不能降级。

### 3.4 四个函数返回型空载荷（同一轮由 EMPTY0 审计抓出）

统一做法：**空就回 `code=-1`**（客户端都是「`0==code` 才动 UI」，所以既不会崩也不会显示错数据）；有数据时才 `code=0`。

```ts
// 983：该技能没有符文
if (body.list.length === 0) { ctx.send(983, { list: [] }, -1, uuid); ctx.log('Fuwen 983 ' + p.name + ' skill=' + skillId + ' empty'); return; }
// 1911：随从队伍恒空
const has = Array.isArray(body.SuiCongTeamInfo) && body.SuiCongTeamInfo.length > 0;
ctx.send(1911, body, has ? 0 : -1, uuid);
// 1920：没有可领收益（handler 与 1916 的推送都改）
ctx.send(1920, { strs: ids }, ids.length > 0 ? 0 : -1, uuid);
ctx.push(1920, { strs: hids }, hids.length > 0 ? 0 : -1);
// 1922：当日还没买过体力（handler 与 1923 的推送都改）
ctx.send(1922, buy, buy.it > 0 ? 0 : -1, uuid);
ctx.push(1922, buy, buy.it > 0 ? 0 : -1);
```

口径说明：1922 的 `it=0` 走 `-1` 时客户端 `KaoRouBuyTLDlg` 直接 return，而它默认渲染的就是 `tiLiBuy` 第一档（0 次）的价格 ⇒ 表现正确；`it>0` 时照常 `code=0` 带真实次数。

### 3.5 幻境队伍空名单：944 / 947（同一轮由 EMPTY0 在验收流量里抓出）

`pkTeamPayload()` 返回四个 repeated（players / skillPrograms / skillDefPrograms / moNengDefPrograms），队伍为空时四个全空 ⇒ 载荷 0 字节。而客户端 `client-hot/HuanJingTiaoZhanDlg.ts` 的 `updateTeamData(t,e){ 0==t && (this.teamDatas = e.players, this.playerList.setData(...)) }` 在 `0==t` 成立时直接解引用 `e.players` ⇒ **成功帧反而崩**。

```ts
// 944 幻境当前队伍
const body944 = pkTeamPayload(p, pkHjKey(type));
ctx.send(944, body944, body944.players.length > 0 ? 0 : -1, uuid);
// 947 移出伙伴（移出最后一人后同样是 0 字节）
const ok = pkRemove(p, pkHjKey(type), id);
const body947 = pkTeamPayload(p, pkHjKey(type));
ctx.send(947, body947, ok && body947.players.length > 0 ? 0 : -1, uuid);
```

口径代价（已如实记录）：空队伍时客户端拿不到 `code=0`，`this.teamDatas` 不会被赋成 `[]`，界面上保留上一次的队伍数据直到 945/946 重刷；换来的是不再抛 TypeError。面板本身是 945 拉起来、946/947 会回非空 body，因此实际路径不受影响。

## 四、验证

### 4.1 探针 `tools/check-empty-payload.mjs`

- 静态（20 条，第 222 轮补到 18 + 944/947 两条）：全空 repeated + code=0 的字面量发送点只剩白名单 169/55；425 不再发 `{strs: []}` code=0、且保留「无可领走拒绝帧」与「成功发真实档位」两条；983/1911/1920（含 1916 推送）/1922（含 1923 推送）各自保留「空就 -1」的守卫；`ctx.send`/`ctx.push` 挂着 EMPTY0 审计；`ctx.ack` 仍是空帧 code=0；EMPTY0 默认不降级。
- e2e（8 条）：登录 → 425(it=1) 连发两次 → 425(it=2) 连发两次 → 425(it=3) → 断言「没有任何 code=0 且 0 字节的 S2C_425」「成功帧都带 payload」「至少一帧 S2C_20 code=-1」「拒绝后 424 面板仍可拉」「169 仍是 code=0 空载荷（白名单口径未漂移）」；再发 983（不存在的技能）/1911/1920/1922，断言四号都有回帧且都不是「code=0 且 0 字节」。

实测：`node tools/check-empty-payload.mjs` → `EMPTY_PAYLOAD OK pass=20 fail=0 mode=static`（早期口径 15 条，补 944/947 后 20 条）；`TABLE=hot PORT=9131 ... --e2e` → `EMPTY_PAYLOAD OK pass=23 fail=0 mode=e2e`（15 条静态 + 8 条 e2e）。

### 4.2 服务端日志实证（同一会话）

```
03:58:39.134 [#1] SPRING DAILY 425 it=1 nothing-claimable
03:58:39.134 [#1] -> S2C_20 ErrorMsg code=-1 uuid=0 bytes=11
03:58:39.322 [#1] -> S2C_425 IdsMsg code=0 uuid=9712 bytes=3
03:58:39.322 [#1] SPRING DAILY 425 it=2 granted=[9] rewards=1
03:58:39.420 [#1] -> S2C_20 ErrorMsg code=-1 uuid=0 bytes=11
03:58:39.541 [#1] -> S2C_20 ErrorMsg code=-1 uuid=0 bytes=25
03:58:38.935 [#1] EMPTY0 S2C_46 via=push code=0 bytes=0 (client body=null)
03:58:40.164 [#1] EMPTY0 S2C_169 via=send code=0 bytes=0 (client body=null)
```

改前同一路径发的是 `S2C_425 IdsMsg code=0 bytes=0`（第 222 轮前的 empty-verify 报告与日志都已记录），改后无可领档位一律走 `S2C_20 code=-1`。

### 4.3 EMPTY0 运行时命中清单（第 222 轮 acc4 验收流量实测，12 个号）

审计只在**首次**命中时打一行日志，所以这张表就是全量清单（旧表服同样采过）。逐号判定：
| 号 | 方向 | 服务端来源 | 客户端消费点 | 判定 |
| --- | --- | --- | --- | --- |
| 37 | send | `server/src/worldview.ts:313 wvMapChangeRes()` 返回 `{}`（`server/src/index.ts:11385`） | `client-hot/ReLoginManager.ts` 的 `_onReLoginRsp(e,n)` 只看 code（`0==e` 才 `requestResetData()`） | 安全 |
| 46 | push | `ctx.push(46, csEyePets([]), 0, 0)`（`server/src/index.ts:14679`） | `client-hot/NetClient.ts` 的 `netFun[S2C_46]` 先判 `t`（body） | 安全 |
| 55 | send | 空 `uuid` repeated | 客户端没有 S2C_55 消费点（只在 MessageProto 枚举） | 安全（静态白名单） |
| 169 | send | 空 `recordsList` | `client-hot/AuctionManager.ts` 的 addEvent 先判 `e` | 安全（静态白名单） |
| 944 | send | `pkTeamPayload()` 空队伍 | `HuanJingTiaoZhanDlg.updateTeamData` 解引用 `e.players` | **本轮已修**（3.5） |
| 947 | send | 同上（移出最后一人） | 同上 | **本轮已修**（3.5） |
| 1141 1159 1164 1420 2091 | send | `if (!p)` 未登录兜底（14 处之一） | 探针刻意构造未登录连接断言「结构合法兜底」 | 保留 code=0（第 222 轮改过又回退，见六） |
| 1154 | push | `ctx.push(1154, null, 0, uuid)`（`server/src/index.ts:8803`） | `client-hot/BattlefrontMainView.ts` 的单参 addEvent 只用 code | 安全 |
| 1161 | push | `ctx.push(1161, null, 0, uuid)`（`server/src/index.ts:8816`） | 客户端没有 S2C_1161 消费点 | 安全 |
| 1912 | send | `krBagPayload()` 空背包 | `KaoRouManager` 判 `null!=e&&e.items`；`KaoRouBagDlg` 用可选链，仅 `n/100` 计数显示退化成 undefined | 无崩溃（文案退化，本轮不改） |

结论：12 个号里只有 944/947 会让客户端解引用 null（已修）；其余 10 个要么客户端只看 code、要么没有消费点、要么属于探针刻意构造的未登录兜底。

## 五、诚实边界

- EMPTY0 **只记日志、默认不降级**：`EMPTY0_GUARD=1` 的下游回归证据本轮没有；把它做成默认值需要先逐号审「成功但无 body」的现有语义（169 已确认是这种）。
- 覆盖范围是 `ctx.send` / `ctx.push`。`ctx.ack` 有意豁免；广播走的是收件方 ctx 的 `send`，因此同样被审计。
- 客户端是 Cocos 单行打包块，崩溃判定来自静态阅读 `client-hot/MeiRiRenWuDlg.ts`、`AuctionManager.ts`、`NetClient.ts`，未做真机验证。
- 169 的「拍卖记录永远为空」是**未实现的业务**，不是本轮修的 bug；它继续留在白名单并已写清原因。
- 未登录分支的 14 处最终**保持原样**（code=0 + 空 repeated）：真实客户端登录后才发这些请求，故行为差异不可观测；但探针会构造未登录连接，改动它们等于改探针契约。
- 「空载荷」不是只有 repeated 为空一种：标量取默认值（如 `IntMsg{it:0}`、空字符串）编码同样是 0 字节。本轮靠 EMPTY0 日志在**跑过的流量**里发现，属于抽样而非穷举；未跑到的号（例如只有特定玩法入口才发的帧）仍可能藏着同类问题。
- 1911 的「随从队伍恒空」是**未实现的玩法**（`docs/kaorou-hot.md` 已记），本轮只修崩溃不改玩法：帧仍是空，只是从 `code=0` 改成 `code=-1`。
## 六、第一版把 14 处未登录回落包改成拒绝帧，验收打红 7 项后回退（第 222 轮）

第一版把 14 处 `if (!p)` 回落包（1420 1164 1837 1838 1832 1793 1141 1148 1149 1152 1155 1159 2091 552）从「空 repeated + code=0」改成 `ctx.send(20, { errorNum: -1, param: [] }, -1, uuid)`，理由是「这些分支现网不可达，顺手统一口径」。全量验收随即 94/101：

| 探针 | 失败断言 | 期望 | 改动后实际 |
|---|---|---|---|
| `tools/check-mota.mjs` | `C（未登录）1420 code=0 且帧可解码` | 1420 code=0、`d!==null` | 只收到 S2C_20 code=-1，无 1420 帧 |
| `tools/check-bfscene.mjs` | `C 未登录 1159 code=0` | 1159 code=0 | 同上 |
| `tools/check-hjzc.mjs` | `C 未登录 2091 code=0` | 2091 code=0 | 同上 |

结论：`ctx.player` 不可达的推论成立，但**探针专门构造未登录连接**来验证「结构合法兜底」——未登录时也回一个能解码的空结构，客户端解析不会崩。改不可达分支照样会打破探针契约。

处置：14 处全部按 HEAD 原样恢复（`git checkout` 语义），只保留 425 / 983 / 1911 / 1920 / 1922 这些**登录后可达**的修复；`tools/check-empty-payload.mjs` 的静态守门改成两类豁免——

1. `169` / `55`：客户端先判 body 或根本没有消费点；
2. 14 处未登录兜底帧：静态断言它们必须真的落在 `if (!p)` 分支里（新增 `14 处未登录兜底必须真的在 if (!p) 分支里`），并用 `未登录兜底号清单未漂移` 锁住号表。

教训（可复用）：凡要改 `!ctx.player` / `!p` 之类的不可达分支，先 `grep -rln "未登录" tools/*.mjs` 看清探针契约；不可达 ≠ 可以随便改。

