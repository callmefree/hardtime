# 第 215 轮证据：74 个缺口号的真实流量，以及 ack 空帧口径纠偏

> 2026-11-20 · 只读取证 + 一处产品代码修复 · 结论：21 个「S2C 缺口」里有 20 个其实一直在下发，只是旧统计针不收 `ctx.ack`。

## 1. 结论摘要

| 指标 | 纠偏前 | 纠偏后 | 变化原因 |
| --- | --- | --- | --- |
| S2C 已下发 / 有消费者 | 776 / 846（91.7%） | **797 / 846（94.2%）** | `ctx.ack` 空帧计入下发点 |
| S2C 缺口 | 70 | **49** | 同上 |
| 协议不可下发（两表均无 resp 类型） | 21 | **1（只剩 1304）** | 20 号本就靠空帧工作 |
| 字面量下发点 | 1165（带 body 1001 / 仅 ack 164） | 1168（带 body 1001 / 仅 ack 167） | 683 补 ack；1631/1811 变量形参自校验入账 |
| 未实现唯一号（去重） | 74 | **53** | 上述 21 号离开缺口 |
| 硬阻塞 / B 类 / C 类 | 67 / 0 / 7 | **47 / 0 / 6** | 726（C 类无行为号）handler 就是 `ctx.ack(726, uuid)`，一并归位 |

产品代码改动只有一处：`server/src/index.ts` 的 683 handler 末尾补 `ctx.ack(683, uuid)`（见第 6 节）。

## 2. 抓包集是什么（先纠正一个易错前提）

`captures/traffic-*.jsonl` 共 **677 个文件 / 3,310,652 行 / 4.7 GB**，每行字段 `kind,msgId,uuid,code,name,hex,data`。

`docs/protocol.md:77` 写明：「`index.ts`：每个连接一个 `Ctx`；所有帧写 `captures/traffic-<ts>.jsonl`」。

⇒ **这份抓包是我们自己服务端写的，不是官方服务器样本。** 其中 `kind=s2c` 是本服发出的帧，`kind=c2s` 是连到本服的客户端请求（含探针脚本会话，例如 `payload: "no-such-task"`、`IdMsg{str:"I9999999"}`）。

> ⚠ **r317 纪律（当前 844 个 / 5.3 GB，比本文统计时又长了）**：`captures/traffic-*.jsonl` **只可作「客户端会发什么」的流程参考，
> 严禁作为 parity 锚**。它的 `kind=s2c` 全部是本服 stub 的产物，用它判「像不像官服」是自证循环；
> 唯一保真锚是 `captures/official/` 的 4 个样本（`stats.json` 带 `serial: 192.168.1.223:5555` +
> `conns: m21-yxmxtwx.hardtime.cn:8866`）。

## 3. 全量统计：74 个缺口号中 21 个在真实流量里出现过

扫描脚本 `/workspace/.tmp/scan_gap_captures.mjs`（流式 readline，未入库），结果落 `/workspace/.tmp/gap-capture.json`。

| 号 | 载荷样本 | 方向 | 次数 |
| --- | --- | --- | --- |
| 239 | `IntMsg{it:10002}`（公会捐献） | c2s | 1058 |
| 1117 | `IntMsg`（公会 PK 宝库） | c2s | 116 |
| 309 | `StartGame`（副本入口） | c2s | 214 |
| 683 | `Int2StrMsg`（坐骑展示） | c2s | 100 |
| 1982 | `IntMsg{it:0}`（公会矿场） | c2s | 456 |
| 2016 / 2125 / 2128 / 1870 / 1873 / 1794 / 1631 | `IdMsg` | c2s | 各 111–222 |
| 332 | `IntStrMsg{intValue:1,strValue:"T_Bs5001001"}` | c2s | 24 |
| 1054 | 合成请求 | c2s | 6 |
| 1955 | `IdMsg{str:"JinTie011"}` | c2s | 10 |
| 1811 | `StartGame` | c2s | 118 |
| 1630 | `JoinRoom` | c2s | 11 |
| 685 | `IdMsg{str:"I9999999"}` | c2s | 19 |
| 1304 / 726 | — | 无数据 | 0 |

这些号在抓包里的 `s2c` 行全部形如 `{kind:"s2c",msgId:1982,uuid:707,code:-1,data:null}` —— **只有本服 `ctx.push` 的 `code=-1` 拒绝帧，没有任何成功帧**。

## 4. 根因：成功帧走 `ctx.ack`，而它不写 traffic log，也不在统计针里

`server/src/index.ts:15028-15031`：
```ts
ack(msgId: number, uuid = 0) {
  this.log(`-> ack S2C_${msgId} (empty) uuid=${uuid}`);
  ws.send(buildS2C(msgId, uuid, 0, Buffer.alloc(0)));
}
```

`ackCode(ctx, msgId, code, uuid)` 在 `code===0` 时正是走 `ctx.ack(msgId, uuid)`，失败才走 `ctx.push(msgId, null, -1, uuid)`。

`docs/protocol.md:159` 早有一句「`ctx.ack` 只 `ws.send(...)`、不写 traffic log」，所以：

1. 抓包里**看不到成功帧**，只看到失败帧 —— 本文件第 3 节的观察由此而来；
2. `tools/coverage-hot.mjs` 的下发点针只有 `ctx.send(` / `sendAs(` / `ctx.push(` 加 `x.send(<id>)` / `x.push(<id>)` 两条正则，**没有 `ctx.ack`** —— 于是「成功即空帧」的号被系统性地算成缺口。

这不是新问题的新解法，而是补上既有口径的漏项：`coverage-hot.mjs:58-59`（第 78 轮）已写明「`Ctx.push()` 是只推不收的 S2C 下发口……同样算已下发」，`:72-83`（第 77 轮）补了 `<x>.send(<id>)` 广播，`:84-95`（第 174 轮）补了 `<x>.push(<id>)`。`ctx.ack` 属同一类下发口。

## 5. 修法（`tools/coverage-hot.mjs`）

- 新增 `ackSent`：两条正则匹配 `ackCode(<接收者>, <id>)` 与 `.ack(<id>,`，且要求 id 在 `allIds` 内（`callback(` 之类不会误命中，因为 `\b` 前是词字符）。
- 保留两套口径：`bodySent`（有体下发）与 `sent`（含 ack 空帧）。控制台 `SEND_LITERAL_IDS=<n> (带 body <b> / 仅 ack 空帧 <a>)`，md 表加同名一行，JSON 增 `ackOnly:[{id,name}]`。**带 body 口径仍是 1001**，没有靠空帧虚增有体数。
- 新增自校验的变量形参下发表 `VAR_ACK`：1631/1811 的 handler 是 `(d, ctx, uuid) => glStartReq('long', 1631, d, ctx, uuid)`（`server/src/index.ts:4063` / `:4156`），而 `glStartReq(scene, msgId, ...)`（`:1104`）内 `ackCode(ctx, msgId, ...)` 用的是形参，字面量扫描抓不到。条目要求「调用点字面量仍在源码里」才生效，代码一改自动失效、重新计为缺口。

## 6. 唯一一处产品代码修复：683

`server/src/index.ts:12839` 的 683 handler 本来就完整（校验 `getMount(id)`、写 `p.mountShowId`、`world.save()`、发 11 属性刷新、`pushMountInfo`），但**从不回包**。客户端 `client-hot/MountTipDlg.ts`：`onUpdateMountShow(t,e){if(0!=t)return; … this.onClickCloseBtn()}` —— 只读 code，`e` 完全没用。

⇒ 修法就是在 handler 末尾补 `ctx.ack(683, uuid)`：无 body、不碰任何数据，客户端拿到 `code=0` 才会关面板并同步 `net_mountId`。

## 7. 逐号核对：这 21 个号的客户端消费者统统只读 code

| 号 | 消费者 | 处理器签名/行为 |
| --- | --- | --- |
| 239 | `GuildJuanXianUI` | `(t,n)=>{ … if(0==t){ … weekJXNum+1 }}` |
| 309 | `FubenManager` / `FubenRoomDlg` | `0==t&&(this.fbState=3, showDlg(FubenEnterDlg))` / `0==t&&this.onClickCloseBtn()` |
| 332 | `TeamFubenManager` | `0==t&&(this.ewaiReward=null, emit(TEAMFB_EWAI_REWARD,{type:'end'}))` |
| 683 | `MountTipDlg.onUpdateMountShow(t,e)` | 只用 `t`（`e` 未引用） |
| 685 | `MountTipDlg.onActiveMount(t,e)` | `0==t&&(…)` 只用 `t` |
| 726 | （无客户端行为，C 类） | 服务端 handler 就是 `ctx.ack(726, uuid)`（`index.ts:9234`） |
| 1054 | `HeChengDlg.updateView(e,t)` | `0==e&&(changeInput(1), showMaterialNodes(…))` |
| 1117 | `GuildPKBaokuDlg` | `0==t&&sendMsg(C2S_1116)` |
| 1630 | `GuildLongEnterDlg` | `0==t&&(button_ready 置灰 …)` |
| 1631 | `GuildManager.dealMsg_1631(t,e)` | `if(0!=t)return;` 只读 code |
| 1794 | `TBCWorldBossShopDlg.getNewData()` | 无参，只当触发器 |
| 1811 | `GuildManager.dealMsg_1811(t,e)` | `if(0!=t)return;` 只读 code |
| 1869 | `PeakRankSubView` | `0==t&&showText(SCRIPTFANYI002058)` |
| 1870 / 1873 | `PeakRankManager` | `0==t&&sendMsg(C2S_1867)` / `0==t&&sendMsg(C2S_1872)` |
| 1955 | `GuildShangHuiDlg` | handler 忽略参数，直接 `sendMsg(C2S_1951)` |
| 1982 | `GuildMineContDlg.getNewData(t,e)` | `0==t&&sendMsg(C2S_1981)` |
| 2016 | `GuildMineHofDlg.onUpdateAward(t)` | `0==t&&…onGetSeasonData()` |
| 2124 | `HuoDongRankSubView` | `0==t&&(showText(…), sendMsg(C2S_2121))` |
| 2125 | `HuoDongRankManager` / `HuoDongRankSubView` | `0==t&&sendMsg(C2S_2123,{str:…})` |
| 2128 | `HuoDongRankManager` | `0==t&&sendMsg(C2S_2127)` |

⇒ **空帧对这些号是功能上足够的**，不是「发了也白发」。此前把它们记成「协议不可下发」是按旧统计口径得出的结论，本轮纠正。

## 8. 剩下的 1304：确实要 body

- 服务端对 `1304` 零引用（grep `server/src` 无命中），`proto/msgmap.json` 与 `proto/hot/msgmap.json` 的 resp 侧都没有类型。
- 客户端 `client-hot/MagicCorruptionView.ts` 收 `S2C_1304` 是「清腐化」语义（`fuhuaType=0 / fuhuaAttr=[]`），与 1303 的腐化回包成对；而物品腐化字段（`ItemRecord.fuhua`）本身就是魔盒第二期才写入的。
- 结论：1304 不是统计问题，是**魔盒族数值/属性口径未定**的下游 —— 归入 `magicbox` 族（`deferred-internal`）同步推进，本族只留它作为「无 resp 类型」根因的自动探测器。

## 9. 诚实边界

- 抓包只覆盖 677 个会话文件（单文件约 13 种 msgId），**没有出现不代表线上不发生**；本轮的判断依据是代码级扫描（`coverage-hot.mjs`）而不是抓包缺失。
- `ctx.ack` 空帧不写 traffic log，因此「这 20 号在下发空帧」只能由代码路径（`ackCode`/`ctx.ack` 字面量）证明，抓包无法佐证。
- 空帧足够是**逐号读客户端处理器**得出的，不是推测；但只覆盖当前 client-hot 版本，客户端更新后需重跑同一核对。
- 1304 在 `proto/hot` 侧补 resp 类型属仓库内可做，但必须先有魔盒属性数值口径（见 `docs/magicbox-implementation-proposal.md`），否则补了类型也没有真值可发。
