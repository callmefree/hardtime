# M4 热更协议表切换：PROTO_DIR=hot 与决定性兼容性结论（2026-11-15，第 65 轮）

> 状态：`goal_round` round=2/50 自动轮、无新人工消息。在等待用户人工双开验收期间，离线推进 M4 最核心未动项「服务端由旧表 226/303 整体切到热更 727/1064」。**全程零设备写入、不冷启动、不重部署设备补丁**；9100 验收服务的切换见第 6 节。决定性结论见第 1 节：它修正了第 64 轮「部署 PASS 即等于可验收」的口径。

## 1. 决定性发现：旧表服务对热更客户端进游戏即崩

- 设备 `update_res` 是 1.0.482 热更客户端：脚本用**新表 727/1064** 编解码（M4 五补丁只做直连本地服 / 跳过 SDK / 引导短路 / 双通道标记，**不改协议表**；第 64 轮已实证 `isLocalTest()=!0` 生效、ws 钉死 `192.168.1.36:9100`）。
- 但第 64 轮为验收而起的容器 9100 服务跑**旧表 226/303**（`node server/src/index.ts` 默认加载 `proto/`）。
- `tools/check-hot-table.mjs` 2×2 交叉解码矩阵实证：`S2C_4 LoginPlayerExtendRes`（客户端进游戏依赖此帧，见 `server/src/index.ts:2876` 注释）的旧表服务字节用 HOT 表解码 → `DECODE_ERR index out of range: 9 + 1 > 9`；`tools/check-hot-client.mjs` 全会话复现：热更客户端连旧表服务 `decodeOK=6 decodeERR=1`，连 HOT 表服务 `decodeOK=7 decodeERR=0`。
- **结论**：第 64 轮 `--keep` 部署 PASS 只证明「补丁可加载」，不等于「联机可玩」。按当时《人工验收清单》登录 test1，进游戏必然崩。这是门禁环境的**前置缺陷**，根因是协议表不匹配，不是补丁没加载。

## 2. 两张表的真实差异（逐 id 比对，旧表并非严格子集）

- `tools/extract_msgmap.py` 抽取：req 226→727（同号同名 210 / 同号改类型 16 / 新增 501 / removed 0）；resp 303→1064（286 / 17 / 761 / 0）。`docs/hot-msgmap-diff.md:14` 口径「旧表严格子集」把改类型算作保留，与 `removed=0` 一致，但**有 33 个同号改类型**，字段名多不重叠。
- **`S2C_4 LoginPlayerExtendRes` 字段号整体重排**（`tools/check-proto-compat.mjs` + 字段签名诊断）：OLD 51 字段 / HOT 64 字段；44 个同名字段类型全一致（`TYPE_DIFF=0`）、其中 20 个字段号平移（`smDjCount:30->29` … `isHaveBigHongBao:51->50`）；OLD 独有 6 个（`zbStrengLvs/zbStrengSuits/cards/cardsj/gouHuoInfo/xunLianYingInfo`）在 HOT 表根本不存在；HOT 把 OLD 字段 3/4/5/6 换成了新系统字段（`hgHuoDongTask/hgSerProgress/xingTuInfo/shiKongShaLouInfo`），且 OLD `49:crossStatus:int32` 在 HOT 变 `49:crossInfo:CrossRequest`（varint→length-delimited，正是解码崩因）。
- **33 个改类型**（16 req + 17 resp）逐条见 `docs/hot-msgmap-diff.md` 与 `tools/check-proto-compat.mjs` SECTION1（`RENAMED_TOTAL=33 FIELD_LAYOUT_EQUAL=0 NEED_ADAPTER=33`）。对服务端有 handler 的 15 个中，字段名零重叠的有 8 个：`resp:53 StrengthResp{weidu,buwei,lv}->StrengthResps{list}`、`resp:54 Int2Msg{it1,it2}->StrengSuitInfo`、`resp:266 IntStrMsgList{list}->BattlefrontTeam{partnerIds}`、`resp:191 IdMsg{str}->IntStrMsg`、`resp:192 IntMsg{it}->Int2Msg`、`req:54`、`req:191`、`req:192`。

## 3. 修复方案：PROTO_DIR 开关 + isHot() 双表兼容（默认 OLD 逐字节不变）

- `server/src/proto.ts:9-17` 增加 `PROTO_DIR` 环境变量：`PROTO_DIR=hot` → 加载 `proto/hot/`（727/1064）；空（默认）→ 仍加载 `proto/`（226/303）。**默认路径逐字节不变**，保护既有 40 探针回归与 APK 旧表客户端。
- `server/src/proto.ts:13-14` 导出 `isHot(): boolean`（`PROTO_DIR === 'hot'`）；`server/src/index.ts:6` import 之。
- `server/src/index.ts:2029-2043` 把 191 / 192 两个回显 handler 改成双表兼容：`191` 读 `d.str ?? d.strValue`、`isHot()` 时回 `{ intValue: 0, strValue: v }` 否则回 `{ str: v }`；`192` 读 `d.it ?? d.it1`、`isHot()` 时回 `{ it1: v, it2: 0 }` 否则回 `{ it: v }`。这是 40 探针 hot 预研里**唯一被自动化探针证实的真实不兼容**（`trialhot-probe-talent.mjs` 报 `FAIL 191/192 echo :: empty ack`）。
- **为何不需要双向适配层**：`server/src/proto.ts:69-80` 的 `coerce(t, body)` 按**字段名**匹配（`const f = t.fields[k]; if (!f) continue;` 静默丢未知键）。`PROTO_DIR=hot` 时 `encodeResp` 用 HOT 类型，S2C_4 那 44 个同名字段自动落到 HOT 字段号，客户端能正确解码；真正丢弃的只是 6 个 HOT 表不存在的旧字段（热更客户端也已改用新系统字段，丢弃正确）。实测 HOT 服务 S2C_4 = 479B / fields=36 / `bagNum,storeNum,canAcceptTasks` 齐全，OLD 服务 = 24904B。
- **克制边界**：不重写其余 31 个改类型 handler。`coerce` 静默丢键只会让这些 handler 在 HOT 表下发空包（不会崩），且登录 / 联机主流程未触发它们；避免过度改造，长尾如实留给后续（第 7 节）。

## 4. 四个只读探针（check-*.mjs，故意不叫 probe-* 以免被 regress.sh 收录）

| 工具 | 作用 |
| --- | --- |
| `tools/check-proto-compat.mjs` | 3 节：33 改类型字段布局比对 / 同名类型 blank-encode 差异 / hot-map 自洽（req 727 / resp 1064 全 ok） |
| `tools/check-hot-table.mjs` | 双服务 2×2 交叉解码 S2C_4，输出 `VERDICT=OLD_SVC_BREAKS_HOT_CLIENT` |
| `tools/check-hot-client.mjs` | 模拟热更客户端（HOT 表）完整登录流程，逐帧解码；输出 `VERDICT=HOT_TABLE_SWITCH_FIXES_HOT_CLIENT` |
| `tools/check-talent-echo.mjs` | `TABLE=old|hot` + `PORT`，验证 190/191/192 回显在两张表下都正确、null 请求空 ack |

## 5. 决定性验证（4 探针全绿，node --check 全过）

双隔离服务（各自独立 world/traffic，绝不碰 9100 的 `server/data/world.json`）：`OLD 19100`（默认表）与 `HOT 19101`（`PROTO_DIR=hot`）。重启加载新代码后：

- `TABLE=old PORT=19100 node tools/check-talent-echo.mjs` → 190 `{it:3}` / 191 `{str:'10004'}` / 192 `{it:2}` 原样回显、null 空 ack **5/5 PASS**（默认路径逐字节不变）。
- `TABLE=hot PORT=19101 node tools/check-talent-echo.mjs` → 191 `{intValue:0,strValue:'10004'}` / 192 `{it1:2,it2:0}` **5/5 PASS**（isHot 分支生效）。
- `OLD_PORT=19100 HOT_PORT=19101 node tools/check-hot-client.mjs` → 热更客户端连 old 表服务 `decodeOK=6 decodeERR=1`（S2C_4 崩）；连 hot 表服务 `decodeOK=7 decodeERR=0`；`VERDICT=HOT_TABLE_SWITCH_FIXES_HOT_CLIENT`。
- `OLD_PORT=19100 HOT_PORT=19101 node tools/check-hot-table.mjs` → `old-svc bytes / HOT-table decode : DECODE_ERR index out of range: 9 + 1 > 9`；`hot-svc bytes / HOT-table decode : fields=36`；`VERDICT=OLD_SVC_BREAKS_HOT_CLIENT`。

## 6. 门禁前置修复：9100 验收服务切到 HOT 表

第 1 节的结论要求：**要让已部署的热更客户端能人工双开验收，容器 9100 服务必须用 `PROTO_DIR=hot` 启动**（设备补丁钉死 `192.168.1.36:9100`，宿主 relay 固定转发到容器 9100，无绕开路径；非真机操作、非冷启动、非重新部署）。

- 保留面：`server/data/world.json`（test1/test2 存档，切换前备份）、宿主 relay、设备已 `--keep` 的补丁与进程，全部不动。改动仅 = 服务端启动多一个环境变量 `PROTO_DIR=hot`。
- **两阶段实测执行**（因 40 个 `probe-*.mjs` 用旧表且硬编码 9100，直接切 HOT 会冲突）：先以「新代码·默认旧表」在 9100 跑全量回归证明默认路径逐字节不变，再切 `PROTO_DIR=hot` 供验收。
  1. 备份 `server/data/world.json` → `/workspace/.tmp/m4-hot-switch/world-r65-acceptance-baseline.json`（19878B，BACKUP_OK）；停旧 9100 job `bash-6c90b4bd92f944f3`。
  2. 起新代码默认旧表 9100 job `bash-cf3b14548a094b8c`（`PORT=9100 TRAFFIC_LOG=.../traffic-r65-regress.jsonl WORLD_FILE=server/data/world.json`），跑 `TALENT_STRICT=1 bash tools/regress.sh` → **40/0 通过**。
  3. 从备份恢复干净 `world.json`（回归会改写存档），停 `bash-cf3b14548a094b8c`。
  4. 起最终验收服务：`PORT=9100 PROTO_DIR=hot TRAFFIC_LOG=/workspace/.tmp/m4-hot-switch/traffic-acceptance-hot.jsonl WORLD_FILE=server/data/world.json node server/src/index.ts`（绑 `0.0.0.0`）。
- 端到端复核（切表后）：`curl 127.0.0.1:9100` 与 `curl 192.168.1.36:9100`（经宿主 relay）均 426；`OLD_PORT=19100 HOT_PORT=9100 node tools/check-hot-client.mjs` → 热更客户端 7/7、`VERDICT=HOT_TABLE_SWITCH_FIXES_HOT_CLIENT`；`OLD_PORT=19100 HOT_PORT=9100 HOT_HOST=192.168.1.36 node tools/check-hot-client.mjs`（hot 会话改走宿主 relay、设备同入口）同样 7/7；`TABLE=hot PORT=9100 node tools/check-talent-echo.mjs` 5/5；`node tools/check-relay-chain.mjs` PASS。
- **回退**：停 HOT 服务、以无 `PROTO_DIR` 的旧命令重启 9100 即回到旧表基线；`server/src/proto.ts` 默认路径逐字节不变，回退零风险。

## 7. 长尾风险与诚实边界（不伪造完成）

- **40 探针 hot 预研**（`tools/_hottrial/` 临时副本，已清理）：34/40 通过；6 个失败中 auction / drops / multi / single-loop / stables 是**假失败**（24 个探针硬编码读 `server/data/world.json`，而隔离 hot 服务写独立 world，存档断言读错文件），唯一真实不兼容 = talent 的 191/192（本轮已修）。
- **33 改类型里 17 个字段名零重叠**，其中 8 个有 handler：`resp:53/54/191/192/266`、`req:54/191/192`。`191/192` 第 65 轮已双表兼容；**第 66 轮（本轮）补齐 4 处 `isHot()` 双表适配**（详见第 10 节与 `tools/check-m4-tail-adapter.mjs`）：`resp:53`→`StrengthResps{list:StrengthRespVer[]}`、`resp:54`→`StrengSuitInfo{type,verNum,playerId,level}`、`resp:266`→`BattlefrontTeam{partnerIds:Int2StrMsg[]}`、`resp:621`→`MingRenTangData{list:[{list,verNum}]}`，复用真实 state 不伪造官方数值；`resp:493 GiftList` 与旧表同名字段且服务端恒发空 `list`，无需适配。HOT 表下 53/54/266/621 的空包 / 丢字段问题已在自动化探针层销账（`TABLE=old/hot` 各 4/4、19101 端到端），登录 / 联机主流程仍未逐项真机验证，不宣称官方内容还原。
- **更正第 65 轮误判**：`resp:621 MingRenTangData{list}` 并非「与旧表同名字段、切表后正常」——HOT 表把顶层元素从 `MingRenTangInfo` 升级为 `MingRenTangRes{list,verNum}` 嵌套结构，旧 handler 的扁平 `list[info]` 会被 `coerce` 丢成空壳；第 66 轮已按客户端 `HofManager.ts` 读 `s.list` + `s.verNum` 的语义改为双层嵌套。`resp:4` 字段重排由字段名重映射自动修好；`resp:352`（聊天）字段重排仍无服务端推送，长尾保留。
- 切表只解决「服务端用哪张表编解码」，**不等于**热更官方内容已还原：C2S 727 / S2C 1064 全协议覆盖、多场景实例、实时组队/公会/交易/PvP、拟合配置表真值仍受 `docs/final-acceptance.md` 硬限制约束。
- `--keep` 部署 PASS（第 64 轮）只证明补丁可加载；本轮切表后 9100 才具备让热更客户端进游戏的前提，但**真机双端同屏、多端交互体验仍须用户人工双开验收**，Agent 不代填通过。

## 8. 复现命令

```bash
cd /workspace/hardtime
# 双隔离服务（新代码，独立 world/traffic；world 从 server/data/world.json 各复制一份）
PORT=19100 TRAFFIC_LOG=/workspace/.tmp/m4-hot-switch/traffic-old.jsonl WORLD_FILE=/workspace/.tmp/m4-hot-switch/world-old.json node server/src/index.ts &
PROTO_DIR=hot PORT=19101 TRAFFIC_LOG=/workspace/.tmp/m4-hot-switch/traffic-hot.jsonl WORLD_FILE=/workspace/.tmp/m4-hot-switch/world-hot.json node server/src/index.ts &
TABLE=old PORT=19100 node tools/check-talent-echo.mjs
TABLE=hot PORT=19101 node tools/check-talent-echo.mjs
OLD_PORT=19100 HOT_PORT=19101 node tools/check-hot-client.mjs
OLD_PORT=19100 HOT_PORT=19101 node tools/check-hot-table.mjs
node tools/check-proto-compat.mjs
# 切表后 9100 验收链路（HOT 服务为 PROTO_DIR=hot PORT=9100）
OLD_PORT=19100 HOT_PORT=9100 node tools/check-hot-client.mjs
OLD_PORT=19100 HOT_PORT=9100 HOT_HOST=192.168.1.36 node tools/check-hot-client.mjs  # 经宿主 relay 的设备同入口
TABLE=hot PORT=9100 node tools/check-talent-echo.mjs
node tools/check-relay-chain.mjs
```

## 9. 纪律与不改动面

- 改 `server/src/*.ts` 后 `node --check`（proto.ts / index.ts 均过）；新系统固定动作链（读客户端消费者→定字段语义→实现→探针→回归→补 docs）。
- 默认 `PROTO_DIR` 空 → 旧表路径逐字节不变，护住 APK 旧表客户端与 40 探针历史回归证据；HOT 表路径由 4 个专用 `check-*` 探针验证，两套证据口径分明、互不冒充。
- 临时 / 构建产物一律 `/workspace/.tmp/`；40 个 hot 预研副本 `tools/trialhot-probe-*.mjs` 与 `tools/_hottrial/` 已清理，`git status` 干净后提交。
- 历次覆盖度 / 探针数 / 轮次快照一律保留原文 + 导航注记，不删改旧数据。
## 10. 第 66 轮：带 handler 的改类型双表适配（53/54/266/621）

> 本节承接第 7 节长尾：第 65 轮只修了 191/192，第 66 轮把 `PROTO_DIR=hot` 下会因字段名零重叠被 `coerce` 丢成空包 / 空壳的 4 个带 handler 响应全部改用 `isHot()` 双表兼容，复用真实 state，不伪造官方数值。默认旧表路径逐字节不变。

### 10.1 字段语义（来自 client-hot 消费者，非臆测）

| id | OLD resp | HOT resp | 客户端消费者读法 | 适配后 HOT 下发 |
| --- | --- | --- | --- | --- |
| 53 | `StrengthResp{weidu,buwei,lv}` | `StrengthResps{list:StrengthRespVer[]}` | `RoleQiangHuaView.ts` 遍历 `t.list[].buwei/.lv` | `list:[{weidu,buwei,lv:cur+1,verNum,playerId,type}]` |
| 54 | `Int2Msg{it1,it2}` | `StrengSuitInfo{type,verNum,playerId,level}` | `QiangHuaLianSuoDlg.ts` 读 `t.level/.type/.verNum/.playerId` | `{type,verNum,playerId,level}`，level 取该维度 10 部位最小真实等级 |
| 266 | `IntStrMsgList{list:IntStrMsg[]}` | `BattlefrontTeam{partnerIds:Int2StrMsg[]}` | `GuildSkillsViewUI.ts` / `GuildManager.ts` 读 `partnerIds[].strValue/.intValue/.intValue2` | `partnerIds` 由原 list 映射，`intValue2:0` |
| 621 | `MingRenTangRes{list:MingRenTangInfo[]}`（扁平） | `MingRenTangData{list:MingRenTangRes[]}`（嵌套） | `HofManager.ts` 遍历 `t.list` 取 `s.list` + `s.verNum` | `list:[{list:[info],verNum:0}]` 双层嵌套 |
| 493 | `IntStrList{list,str}` | `GiftList{list,str}` | 读 `t.list[].strValue/.intValue` + `t.str` | 服务端恒发空 `list` 且字段名共享，**无需适配** |

### 10.2 实现位置（`/workspace/hardtime/server/src/index.ts`）

- 4 处 `ctx.send(...)` 改为 `isHot() ? {HOT 形状} : {OLD 形状}`，照第 65 轮 191/192 模板；`node --check` 通过。
- 关键行：`266` `ctx.send(266, isHot() ? { partnerIds: rows.map((r) => ({ strValue: r.strValue, intValue: r.intValue, intValue2: 0 })) } : { list: rows }, 0, uuid);`；`54` `let level = Infinity; for (let i = 0; i < 10; i++) level = Math.min(level, p.strengLvs[`${weidu}:${i}`] ?? 0);` + `ctx.send(54, { type: ..., verNum: ..., playerId: ..., level }, 0, uuid)`；`621` `ctx.send(621, isHot() ? { list: [{ list: [info], verNum: 0 }] } : { list: [info] }, 0, uuid);`；`53` `ctx.send(53, isHot() ? { list: [{ weidu, buwei, lv: cur + 1, verNum: ..., playerId: ..., type: ... }] } : { weidu, buwei, lv: cur + 1 }, 0, uuid);`。
- OLD/默认分支对象与改动前逐字节一致（266/621 仅把字面量抽成 `rows`/`info` 变量），`isHot()=false` 走原对象。

### 10.3 可复跑检测工具与验证结论

- `tools/check-m4-tail-adapter.mjs`（`check-*` 前缀，不被 `regress.sh` 收录）：`--audit` 静态跨表字段矩阵（两份 proto + msgmap + handler `isHot()` 检测）→ 53/54/191/192/266/621 `ADAPTED`、493 `OLD_ONLY`；端到端 `TABLE=old|hot PORT=<port>` 对 4 个 id 发请求断言 HOT 字段名 / OLD 逐字节不变，末行 `PASS|FAIL m4-tail-adapter`。
- 双隔离服务：`PROTO_DIR=hot PORT=19101`（新 HOT 新代码）→ `TABLE=hot PORT=19101 node tools/check-m4-tail-adapter.mjs` **4/4 PASS**（53 list[].weidu/buwei/lv/verNum/playerId/type、54 type/verNum/playerId/level、266 partnerIds[]、621 嵌套 list[].list[].id + verNum=0），`TABLE=hot PORT=19101 node tools/check-talent-echo.mjs` **5/5 PASS**。
- 默认旧表：`TABLE=old PORT=9100 node tools/check-m4-tail-adapter.mjs` **4/4 PASS**（OLD 逐字节不变：53 weidu/buwei/lv、54 it1/it2、266 list[]、621 扁平 list[].id）；全量 `regress.sh` 40/0（见收尾补记）。

### 10.4 复现命令

```bash
cd /workspace/hardtime
node tools/check-m4-tail-adapter.mjs --audit
PROTO_DIR=hot PORT=19101 TRAFFIC_LOG=/workspace/.tmp/m4-r66/traffic-hot.jsonl WORLD_FILE=/workspace/.tmp/m4-r66/world-hot.json node server/src/index.ts &
TABLE=hot PORT=19101 node tools/check-m4-tail-adapter.mjs
TABLE=hot PORT=19101 node tools/check-talent-echo.mjs
TABLE=old PORT=9100 node tools/check-m4-tail-adapter.mjs
TALENT_STRICT=1 bash tools/regress.sh
```

### 10.5 诚实边界

- 适配只解决「HOT 表下这 4 个响应不再丢字段 / 空包」，字段值来自服务端真实 state 与请求回显，不宣称与官方数值一致；登录 / 联机主流程 53/54/266/621 仍未逐项真机验证。
- C2S 727 / S2C 1064 全协议、多场景实例、实时组队/公会/交易/PvP、`resp:352` 聊天推送、`update_res` 前端交互修复仍属 M4 长尾与 `docs/final-acceptance.md` 硬限制；真机双端同屏仍须用户人工双开验收，Agent 不代填通过。
