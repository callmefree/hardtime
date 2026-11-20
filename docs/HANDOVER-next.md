# 下一会话交接（2026-11-21 第 234 轮收尾；下文 2026-11-14/15 与第 222/223 轮段落为历史归档）

## 最新状态（2026-11-21 第 234 轮收尾，接手从这里读）

- **第一站**：`docs/status.md` 顶部的「〇、滚动摘要头」（三行表格给出全量验收/三门禁/缺口归类的当前实测值）→ `docs/ROADMAP.md`（由 `node tools/roadmap.mjs` 从覆盖率实测生成）→ 本文件。数字一律以命令输出为准，不要手改。

- **当前权威数字（第 234 轮实测）**：全量验收 **132 项全绿**（acc r234 = `SUMMARY pass=132 fail=0`、`ACCEPTANCE_ALL_GREEN`，含 `rd_items_e2e`；较 r233 新增 `timegift_unit` 与 `rd_revcheck`）；`c2s=998/1007 gap=9`、`s2c=807/846 gap=39`、`handlers=1056 sends=1181`；`SEND_SITES=1390`、`SEND_NO_HOT_RESP=1`、`blocked_signals=0`；`GAPS union=40 hard=35 b=0 c=5`、`ISSUE_DRAFTS=18`；存档 `SAVEFIX audit issues=1473`（overflow-slot 1461 / dangling-auction 12，前者是容量硬约束下界，不可再删）。**真机**：登录进图已打通；协议层 15 项自动用例（`RD_SUMMARY pass=15 fail=0 skip=0`）已进全量验收；**进图判据 RD-0.0a/0.0b 已在 `FORCE_SHOW=!0` 夹具包（md5=c9186d64…）上连续两轮实测通过**（`RD_SUMMARY pass=7 fail=0 skip=1`、`rd-cycle` rc=0，唯一 SKIP 是需 OCR 的 3A.10），`logcat_markers=1,0` 证明「两标记任一 >0」的口径必要（详见 `docs/real-device-acceptance.md` §5）。

- **第 232 轮交付（真机协议层进全量验收）**：新增 `tools/realdevice/rd-proto.mjs`（WS + protobuf 直连）、`rd-case-lib.mjs`（`configRows`/`readTraffic`/`readServerLog`/`readWorld`/`playerOf`/`walletOf`/`parseItems`）、`rd-items.mjs`（用例驱动，`--only/--list/--json`，末尾 `RD_SUMMARY pass= fail= skip=`）、`rdcases/p1-basic.mjs` + `rdcases/p2-gm.mjs`（15 项：0.4 GM 通道、3.2 战令、3.3 签到、3.4 团本战备/签到/礼包、3.5 加速任务、3.9 成长基金、3.10 世界 Boss、3A.2 年兽捐献、3A.5/3A.6、3B.1-3B.3 本地模拟充值、5.1 三通道重复拒、5.2 畸形参数）。**接进全量验收**：`tools/run-rd-items-e2e.sh`（独立端口 9119 + 独立存档副本，因用例真扣代金券/写充值台账/推进捐献与签到），`tools/acceptance.sh:189` 注册，acc 129→130 全绿。**两条 acc 红定性**：careerleichong 是不可证伪断言（主存档 type=8 的 30 档被历轮领空 ⇒ 932 只回 S2C_20；新增 GM `cfReset` 清 `p.fundClaimed` + 「932 回档 id / 931 该档 it2=2 / count-1 / 重复被拒」四证）；herojiyuan 是固定 `sleep(240)` 在并发负载下读空 ⇒ 改有界轮询（等 id+uuid 匹配 ≤2000ms）。**进图判据重做**（流程审计 16 条）：`rd-build-bundle.mjs` 第三处替换打开 `MyLog.FORCE_SHOW`（否则两标记在发行包永不输出）且三处替换失败即 `exit 1`；`rd-enter-game.sh` 九段退出码（2/3 只证明启动到达、4=C2S_3 缺、5=`RD_EXPECT_FUBEN=1` 且无 C2S_321、6=无 COPY MAP MONSTER 或日志有 `321 skip:`、7=无 logcat 标记、8=缺 RD_SERVERLOG、9=环境/夹具前置不满足）；`rd-check.mjs` 会话切窗锚定 `[#N] <- C2S_3` 到该连接 CLOSE 或下次登录（裸 `lastIndexOf` 会把旧连接刷怪算进本次），RD-0.0 拆 a（进图）/b（副本视图）；`rd-cycle.sh` 加 `pipefail` + 透传退出码。反向验证四例 `/workspace/.tmp/r232/wintest.sh`（SCEN_B 用 naive 版会假 PASS）。
- **第 231 轮交付（GM 通道）**：`server/src/index.ts` 新增 `RD_GM` 开关（登录载荷 `gm`），真机主城打开 GM 面板并发 `C2S_9`（顶栏比 prefab 整体上移约 55px，热区实测 `(135,66)`，输入框 `(450,375)`，应用 `(800,370)`；「直接输入」行 cmd=`hh` ⇒ 输入整条命令原样发）；新增 `tools/realdevice/{rd-frame.mjs,rd-png.mjs,rd-traffic.mjs}`；坐标与 GM 三道闸门落 `docs/real-device-acceptance.md` §9/§10。
- **第 230 轮交付（真机验收自动化）**：定位长期卡加载页根因——`AIManager` 在世界实体未创建时读 `p.player.node` 抛 `TypeError`，`cc.EventTarget.emit` 不 try/catch，`loginTest` 的 ENTER_GAME 回调链被整条打断（异常位置 bundle 反解 = `assets/script/index.js:17:5546`）；用 `VERINFO_DELAY_MS=4000` 对照排除「帧太早」假设。新增 `server/src/index.ts` 的 `VERINFO_DELAY_MS` 诊断开关（默认 700ms 不变）与 `tools/realdevice/`（`rd-build-bundle.mjs` 构建设备夹具包 md5=175dd1c4eb78b3aa7aa8fe33e4808f2e、`rd-common.sh`、`rd-enter-game.sh`、`rd-check.mjs` 三证合一判据、`rd-cycle.sh` 一键跑），新增 `docs/real-device-acceptance.md`。**夹具补丁两处**：cdnUrl→本地 9200、AIManager 加 `p.player&&` 守卫（测试夹具，掩盖的是客户端自身时序假设，必须如实标注）。覆盖边界：双端 9 项 blocked（只有 1 台在用设备）、肉眼 8 项 evidence-only、314 无客户端入口 1 项 blocked。
- **第 228 轮交付（Phase 3 残余假完成真实化）**：264/356 去伪造系统欢迎语（新 `server/src/chathist.ts` 只记本进程真实广播、无历史回 `code=-1`）；748 年兽捐献真扣 `I0120051` 真发 `I0090165` 并写 `p.spring.nianDonate`；英雄纪元 1549-1553 全走真存档 `p.hjy`；回归兑换 1340/1341 真扣真发 + `p.hgAct.dh` 台账；春节巅峰 2042/2044/2046/2047 真进度真领取（`hd_costgold` 无台账恒 0 标 unwired）；314 副本扫荡真结算（**协议补全：`FubenSweepDlg` 在发行包内不可达**）；188 快捷栏改真台账 `p.skillQuick`（旧实现硬编码 `[{index:0,skillId:'10004'}]` 每次都顶掉第 0 格）；642 竞技场战报改诚实拒绝（无战斗日志生产方）。钱包四处资金缺陷修复（732 把 10004 归 gold、grantSignItems/grantDropRows 补推送、杀怪掉钱后补推）。

- **第 229 轮交付（P7/R4 收口：967 本服化）**：按用户 m03113 批准的 R4 补 `server/src/combatlog.ts`（967 CombatLogList：PLAYER 帧注册 + STATE 血线，本地设计值·非官方还原），接入 965（在 968 前推 967）与 968 pending 幂等（`acTakePending`，防二次结算），本服 1v1 635/637 同步接线；探针 `tools/check-combatlog.mjs`（unit 49 + e2e 20）。**复核后修正两条 P1**：965 不再主动推 968（否则结算框盖住战斗界面）、跨队重名 id 改由 `clDedupeTeamIds` 就地改写（首次出现保留原 id，否则客户端 threeGroup 查不到人），并修掉「快速挑战写 pending 却被下一次 968 吞掉」的连带缺陷（`acSettle(..., { markPending: false })`）。42/43 仍 deferred-external（真跨服第二会话架构缺位，不伪造空 address）；探针 F13① 又修 8 例（arena_pvp 637 / kaorou 1910 / partner 945 / smbz 1287 / bfscene 1150+1157，另加 check-bank 四处落盘断言、copy-scene 五处、guild-war 两处）。
- **第 226/227 轮交付**：充值族解禁（`server/src/recharge.ts` 本地模拟充值台账 `sim:1` 机器可读标记、476/477/1611/2131/2132/2137/2138 接线、礼包族 2133/2134/2135）；1304 魔盒清腐化；跨服 42/43 判 deferred-external + `tools/check-cross42-guard.mjs` 守卫；货币四键双推（10001+10002 / 10003+10004）。


- **第 234 轮交付（世界层纯黑收口）**：真机「UI 正常但世界区纯黑」的**真根因**不是资源缺失、不是图层没建（第 238 轮子代理 world-dark2 的地图链路结论只解释了「为什么这块地是黑的」，不是「为什么没渲染」）——是 `server/src/timegift.ts` 对**已过期**限时礼包行下发 `leftTime<=0`，客户端 `onSetGiftData` 的 `t.leftTime||t[0].leftTime` 回落读到 undefined 抛 `TypeError`，而该异常在 `S2C_4` 处理器的函数体内，**把同一处理器后续的 `doEnterMap` / `GlobalData.player` 赋值整条打断** ⇒ 地图层永不创建。兜底已下沉进 `giftOf`（`EXPIRED_LEFT=1` + `status=1`，保留页签可见），RD-0.2 的 `LimitTimeGiftManager` **白名单豁免已删**（豁免它等于让本修复永久失明），`tools/realdevice/rd-revcheck.sh` 加 case4 反例夹具。**同时修掉 acc 夹具的共同根因**：探针默认读仓库 `server/data/world.json`，而服务端读 `WORLD_FILE` 副本 ⇒ 五红（friend_apply/halfyear/bank/wallet_attrs/rd_items_e2e）都是「读旧存档」；`tools/acceptance.sh` 新增 `detect_world_of()` 按 `PORT` 从 `/proc/<pid>/environ` 反查并把 `WORLD_FILE`/`WORLD` 导出给所有探针。新增门禁 `timegift_unit`（31/31）与 `rd_revcheck`（18/18），acc 130→**132**。
- **真机复跑待办（下一轮第一件事）**：世界区纯黑修复后尚未再上真机——需要改 `server/data/world.json:13-15` 的 `mapId` 到有美术的位置（`m1001`/50/29 或副本内 `f1001`/104/17；当前 110/66 在 map 2001 的黑边带），重启 HOT 服，重新登录后**等 ≥60 秒**（进图到瓦片纹理建立约 45 秒）再截图，预期看到地图而非黑屏；同时确认 `d.isRedPoint` 的 `Cannot read properties of undefined (reading 'status')`（ShenQiManager，`updateMaoXianRedPoint ← start`）是独立 UI bug，会让 RD-0.2 继续 FAIL。
- **纪律（每轮必须遵守，都是踩过的坑）**：
  1. 探针一律有界轮询，禁止 `ws.send(); await sleep(320); assert()`（已修 8 例假红：halfyear / magicbox / xinshou / partner / arena_pvp / kaorou / smbz / bfscene）；落盘断言要「等回执 → 有界轮询存档字段」，跨连接断言要「等发送方回执 → 静默窗 → 断言对方帧数」（f13 审计报告 `/workspace/.tmp/r229/f13-audit.md` 列了剩余 81 处 / 22 文件）。
  2. 有成本的写操作先 GM 补给到已知初值（halfyear 翻牌消耗品被历轮吃空）；依赖状态在**起服前**写进存档副本（GM 只改内存不落盘）。
  3. 全量验收前必须新起 HOT 9100 + OLD 19100（旧进程持旧代码/旧内存副本），`TRAFFIC_LOG` 指向 `/workspace/.tmp/` 且是**文件路径**（指目录会让服务端 EISDIR 崩溃）。
  4. `bash tools/acceptance.sh` 运行期间**不要编辑该文件**（bash 按字节偏移增量读）。
  5. `git push origin master`（`github-hardtime` 是 ssh 主机别名，不是 remote 名）。
  6. 改文件用 `tools.edit`；`tools.read` 的 limit 上限 2000 行，整文件重写会截断（第 228 轮曾把 `herojiyuan.ts` 前 224 行写丢）。
  7. 真机由单一驱动者独占（两个代理同时 `adb force-stop` 会打断对方序列）；进图判定用服务端 `COPY MAP MONSTER` 与 logcat 两标记（`enter game call back, load main ui` / `[HexGameManager] : 地图加载实例完成!`），**不要看进度条**（LoadingUI 是 0.2–3s 随机假动画）；`adb logcat > file` 会先吐 64K 旧缓冲 ⇒ 判「出现某标记」必须用计数增量或先 `logcat -c`。
  8. 设备包必须是 `rd-build-bundle.mjs` 生成的夹具包 —— 现在还需第三处替换（`MyLog.FORCE_SHOW=!1`→`!0`），当前产物 md5=**c9186d6400cfa78a1d5a9319d4b98ae9**（bytes=9828044）；旧包 175dd1c4… 的两标记永远为 0，`rd-enter-game.sh` 会用 `rd_bundle_has_force_show` 挡成 exit 9。回滚官方基线 md5=6ade9a4b07f993932999ed00fe6f1d85（备份 `backups/cache-20261114-after/update_res`）。
  9. 真机启动必须 `adb shell am start -n com.yxmxt.hardtime.tt/com.cocos.game.AppActivity`；预填账号要改 `/data/data/com.yxmxt.hardtime.tt/databases/jsb.sqlite` 的 `data(lastAccount)`（adb 点不中账号框）；顶栏比 prefab 整体上移约 55px（GM 热区实测 `(135,66)`）。

- **第 233 轮交付（真机判据上机实测）**：连续两轮 `bash tools/realdevice/rd-cycle.sh c1|c2` → `RD_SUMMARY pass=7 fail=0 skip=1`、`RD_CYCLE_DONE rc=0`；`RD_ENTER_MARKER OK (+0 s) enter=1 hex=0`、`COPY MAP MONSTER 0->1 / 1->2`。**修过时判据 RD-3A.1**：原实现 `ok = s2c356.length>0 && faulty.length===0 && first.code===-1` 要求 356 首帧必须 `code=-1`，把「服务端已积累真实世界频道历史、356 正确回 code=0 + 真历史」误判成伪造（真机 c1 即首次暴露 `FAIL s2c356=1 first_code=0`）。新判据为四段合取：(a) 无真实 `S2C_352(type=1)` 广播时必须 `code=-1`；(b) 有真实广播时必须 `code=0` 且 `pushMessage` 非空；(c) 回给客户端的每一行都要能对上一条真实广播的 `time|msg|senderId` 三元组（伪造欢迎语 `senderId=sys` 在此暴露）；(d) 任何 `code=0` 帧不得 0 字节。反向验证 `/workspace/.tmp/r233/rd3a1-wintest.sh` 七场景 A–G 全部按期望分化。
- **下一步（第 233 轮末更新）**：①`docs/real-device-acceptance.md` §6 里「设备无关自动」的 RD-3A.10 仍是 SKIP，要变自动项得接 OCR（当前截图 `c1-world.png`/`c2-world.png` 是野外场景、不含主城 HUD）；②真机双开 9 项仍因只有 1 台在用设备而 blocked，肉眼 8 项只做截图取证；③宿主 relay 是上一轮遗留进程，宿主重启后需重新拉起 `/tmp/relay9100.py` 与 `/tmp/relay9200.py`。

- **（历史）Phase 4 收尾，第 228 轮末更新**：(a) ✅ 已完成——人工验收清单按 226/228 轮能力重写（`docs/manual-acceptance.md`，127 项口径，3A 真存档十项 + 3B 本地模拟充值四项）；(b) ✅ 已完成——ROADMAP 归类再确认（`pay-callback` → done、36 解禁单列、42/43/45 → deferred-external、**967 第 229 轮已本服化改 done**、1304 移出 magicbox 族，由 `node tools/roadmap.mjs` 重生成）；(c) ✅ 已完成——历史段落下沉到 `docs/HANDOVER-rounds-59-118.md`（本文件 2023 → 58 行）。**唯一剩余**：(d) 真机双开人工验收的执行（清单已就绪，需真人在双端按 3A/3B 逐项判定，离线探针验不了界面刷新）。

- **历史段落**：以下为第 222/223 轮及更早的归档内容，仅供追溯，不代表当前状态。
- **第一站**：`docs/ROADMAP.md`（由 `node tools/roadmap.mjs` 从覆盖率实测生成：现状、A/B/C 审计分类、19 个硬阻塞族；B 类已于第 212 轮清零）。本文件只记交接上下文，数字以 ROADMAP 为准；人工真机/双开验收见 `docs/manual-acceptance.md`。

  - **第 223 轮交付（本轮，产品代码·好友/黑名单去假数据）**：`server/src/social.ts` 从 35 行重写为 89 行，删掉 `DEMO_FRIENDS`（夜风行者 lv12 / 月下独酌 lv23）、`ensureFriends`（首次访问把假档案写进存档）、`makeFriend`（按 id 末 4 位编「玩家xxxx lv1 战力100」）；`server/src/store.ts` 删 `FriendRecord` 快照接口，改 `friends?: string[]` + 新增 `blacklist?: string[]`——好友是关系不是档案，展示时按 id 查 `PlayerRecord`，查不到就不显示（`buildBuilder` 返回 null 被 flatMap 跳过）。
    - 七个 handler 按 request 真写：`377` 三列表全空 → `ctx.send(377, null, -1, uuid)`（空 repeated 编码 0 字节 ⇒ 客户端 `SocialManager.reqFriendList` 读 `t.LianxiRen` 抛 TypeError）；`371` `id=1` 只回 `type:1`（申请已发出）并推 372 给在线被申请人、`id=0` 拉黑（幂等：已在黑名单回 `{id,type:0}` 不带 info，避免客户端 Blacklist 桶重复 push）；`373` `intValue=0` 移黑名单 / `=1` 删好友，`removed` 才 `world.save()` 且只有真删好友才推 354；`375` `id=1` 同意（双向写好友）→ 376；`374/376/380` 只回 `null` + `-1` 保帧。**374/376/380 没有 C2S 请求类型**（两版 msgmap 的 `req` 皆空），移黑名单真实走 373 `intValue=0`。
    - 老存档惰性清洗：`enterRole` 里 `cleanupSocial`（假 id 前缀 `f-npc-` / `f-demo-` / `g-apply-`，changed 才 save）；上线/下线经 `socialBroadcastOnline` 推 380；`360` 私聊判定改 `friendIds(p).includes(peerId)`。
    - 验证：`check-social.mjs` 20/20；`probe-friend.mjs` 双端 15 条在 `TABLE=hot` 与 `TABLE=old` 均 `PASS friend`；`check-a3social.mjs` hot 23/23；已注册 `tools/acceptance.sh`（101 → 102 项）。证据 `docs/p2-social.md` 第二节。
    - 已知缺口：Hot 表申请/审核三列表未下发（申请只存内存，重登看不到自己的申请）、`375` 只读 `strs[0]`（客户端批量同意会丢其余 id）。子代理 `friend-spec-audit` / `friend-e2e-plan` 报告在 `/workspace/.tmp/r223/`。
  - **全量验收（第 223 轮收口）**：98/102（kaorou / bank / chat_integrated / mota 套件内红），套件结束四项逐个单跑全绿（kaorou 64/64、bank 39/39、chat-integrated 22/22、mota 49/49），均为跨轮共享存档状态依赖/固定 sleep 假红；三项门禁全绿。
  - **归类表同步拍板（第 223 轮收尾，零产品代码）**：`docs/ROADMAP.md` 的「复审归类」表一直把 magicbox（1291/1292/1303/1304）与 no-resp-type（1304）写成 `deferred-internal`（条件在仓库内），与第 220 轮 R7 授权自决的 `q7 魔盒 → 归档 deferred-external` 冲突，属文档漂移。已改 `tools/roadmap.mjs` 两族的 `status` 并改写 `basis`/`need`（魔盒：EquipRandomData 只有属性名+权重、random=1 模板 4088 行属性列全空、4.7GB 抓包 0 个随机实例样本 ⇒ 数值规则既不在仓库也不在抓包，自造撞 R5；no-resp-type 随魔盒归档），重生成后分布为 **out-of-scope 7 族 / 21 号、deferred-external 11 族 / 26 号、deferred-internal 1 族 / 2 号（只剩 combat-replay）**、C 类 5 号，19 族 / 48 号总数不变，`roadmap --check` = `ROADMAP_UP_TO_DATE`。

> 第 212–222 轮逐轮交付明细（含各轮探针口径与假红定性）已下沉到 [HANDOVER-rounds-59-118.md](HANDOVER-rounds-59-118.md) 顶部；第 59–211 轮明细在同文件后段。**旧口径不要直接引用**：文件里出现的「96/100/127 项」「gap 49/53」「out-of-scope 7 族 21 号」都是当轮快照，当前权威数字以本文顶部与 `docs/status.md` 滚动摘要头为准。

## 环境


- 仓库 `/workspace/hardtime`（vol2），git 已 83 提交；`backups/` 的资源 blob 走 .gitignore，只入库 MANIFEST/index
- 设备：MuMu 模拟器 `192.168.1.221:5555`，**现已装官方包**（我们的补丁包在同目录 `build/signed/`，重装用 `bash tools/build.sh install`）
- adb：`/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb`，`adb root` 可用（MuMu userdebug）
- 服务端：`bash tools/restart-server.sh <n>`（pidfile `/workspace/.tmp/server.pid`，日志 `/workspace/.tmp/server.log`）；宿主中继 `/tmp/relay9100.py`
- 回归：`bash tools/regress.sh`（40 探针，约 5 分钟；M2 新增 `probe-single-loop.mjs`、M3 新增 `probe-multi.mjs`）；覆盖度：`node tools/coverage.mjs`

## 纪律（踩过的坑）

1. **绝不裸 grep 压缩过的客户端源码**——`client-js/NetClient.ts` 一次就吃掉 20K 字符上下文；用 `grep -o` 或先 `grep -n` 定位再切小段
2. 文档里已写过的字段语义直接引用，不要重读源码验证
3. 改 `server/src/index.ts` 后必须 `node --check`
4. 注入客户端的调试代码用 `;` 分隔，禁用逗号连接（会 SyntaxError 黑屏）
5. 服务端重启会踢客户端；断线模态的确定按钮在 (464,922)

## 关键文档索引


`docs/status.md`（能力矩阵+缺口）· `docs/p2-progress.md`（P2 总览）· `docs/protocol.md`（帧格式+隐性约定+三通道+buff）· `docs/p1-*.md`（登录/战斗/任务/道具）· `docs/p2-*.md`（各系统实现）· `docs/final-acceptance.md`（验收取证） · `docs/hot-module-diff.md`（热更 vs APK 模块级 diff 与结论）· `docs/hot-msgmap-diff.md`（热更 vs APK 消息号表 diff 与新增清单）· `proto/hot/`（热更隔离产物）· `tools/extract_msgmap.py`（消息号表重抽脚本） · `tools/probe-talent.mjs`（天赋三件套探针）· `docs/p2-regress-talent-19100.md`（第 4 项 19100 隔离 36/0 回归取证）· `docs/hotpatch-verify-result.md`（第 3 项真机 PASS 结论/双通道取证/回滚确认，2026-11-15）· `docs/hotpatch-verify-plan.md`（第 3 项热更补丁验证方案/静态证据/回滚/判据）· `tools/hotpatch-verify.sh` + `tools/rebuild-hotpatch.py`（第 3 项一键验证与补丁重建）· `tools/hotpatch-verify-dryrun.sh`（第 3 项离线状态机自检 6/6 分支 + 回滚，不碰真机）· `tools/hotpatch-preflight.sh`（第 3 项真实 adb 只读预检，零写入，审批前可复跑）· `docs/hot-s2c-consumers.md`（热更 S2C 消费者测绘与第 4 项补发清单）· `tools/scan-s2c-consumers.py`（只读可复跑测绘）· `tools/probe-s2c-echo.mjs`（58/189 回显探针）· `tools/probe-s2c-addevent.mjs`（62/402/498/500/642/748 回显探针）· `captures/traffic-s2c-addevent-19100.jsonl`（6 帧取证）· `docs/hot-s2c-consumers.md`（第 57 轮三机制更正） · `docs/next-phase-plan.md`（下一阶段 M1–M4 方案）· `docs/evidence/hotpatch-20261114/`（第 3 项真机取证归档）· `docs/hotpatch-build-m1.md`（M1 七步流水线交付清单/常量/防呆/诚实边界）· `tools/build-hotpatch.py` + `tools/hotpatch-patches.json`（M1 构建流与补丁集）· `docs/config-fit-m2.md`（M2 拟合依据/519 官方表/单人闭环 11-11/硬限制 #2 收窄）· `tools/fit-config.py` + `tools/config-fit-baseline.json`（M2 幂等拟合工具与基线）· `tools/probe-single-loop.mjs`（单人闭环探针）· `docs/multiplayer-m3.md`（M3 AOI 视野广播/状态隔离/人工验收清单）· `server/src/multiplayer.ts` · `tools/probe-multi.mjs`（多并发探针 7/7）· `tools/seed-multiplayer.py`（test2 预置）· `captures/traffic-multi-m3.jsonl`（7 帧取证） · `docs/hotpatch-deploy-m4.md`（M4 重定向补丁集/五补丁/deploy 参数化）· `tools/hotpatch-patches-m4.json` · `tools/deploy-m4.sh` · `tools/deploy-m4-prepare.py`（M4 构建与部署）

> 索引补充（第 228 轮）：`docs/final-delivery.md`（完全体方案五阶段对账与诚实边界）· `docs/ROADMAP.md`（缺口归类，由 `node tools/roadmap.mjs` 生成）· `docs/manual-acceptance.md`（127 项人工验收清单，含 3A 真存档十项与 3B 本地模拟充值四项）· `docs/HANDOVER-rounds-59-118.md`（历史轮次明细）· `tools/acceptance.sh`（127 项全量套件）。
