# 协议硬伤处置裁决（verify-proto §8，第 252 轮）

> 本文对 `docs/refs/verify-proto.md` §八列出的四类协议硬伤逐项给出**做/不做**裁决与依据。
> 背景：第 243–251 轮（F91–F98）已完成第 ③ 类 `code-neg-resp-body` 的发送点空帧化，本轮收官并对剩余三类拍板。
> 判据：R5 不编造数据、R7 产品决策自决且优先保守路线、改表牵动 `check-proto-compat-full` 与 1056 个 handler 发送点属高风险。
> R9 取证：本轮并行派 r252-sites / r252-proto-shape 只读取证（只写 `/workspace/.tmp/`，仓库零改动）；r252-proto-shape 报告 `/workspace/.tmp/r252-proto-shape.md`。

## 一、第 ③ 类 `code-neg-resp-body`（9,327 帧）——已完成，本轮收官

**裁决：已完成，不再有可安全修改的站点。**

- 第 243–251 轮共 9 轮（F91–F98）把 `ctx.send(id, {空壳}, -1)` 改为 `ctx.send(id, null, -1)`，累计约 51 个 msgId、60+ 处发送点。
- 静态守门 `tools/check-negcode-empty.mjs` 从 26 条断言扩到 **159 条**，全量验收 **136/136** 全绿，三门禁（coverage / proto / roadmap）全绿。
- 第 252 轮复扫：`r252-scan.mjs` → `TOTAL_REMAINING=130 / SHELL=1 / NONZERO=106 / IDS=30`；剩余约 100 处是 `msgId 20`（S2C_20 ErrorMsg 自身，客户端合法消费，禁改），其余全是带真实变量值的回显帧（gid / logId / r.strs / r.it 等），改 `null` 会丢业务数据。唯一字面量候选 `1114 {myIntVlRank:"0"}` 是已知陷阱（非零值占位、字节不等价）。
- `r252-multiline-scan.mjs`（跨行 body tokenizer）→ `TOTAL=79 / MULTILINE=68 / MULTILINE_SHELL=0`，确认无遗漏的可改站点。
- **判据**：探针 `-1` 路径只读 code = 安全；解引用 `.d` 或要求 `.d` 真值 = 陷阱；静态正则钉死（F81）= 禁改。

## 二、第 ① 类 msgId 4 / 682 hot 形状不符——不改表

**裁决：本轮不动 `proto/hot`，归档为「双形并存是设计，不是缺陷」。**

- 表差异（两版 `gamepb.proto` 实测）：
  - msgId 4 `LoginPlayerExtendRes`：HOT field 3/4/5 = `hgHuoDongTask / hgSerProgress / xingTuInfo`，OLD = `zbStrengLvs / zbStrengSuits / cards`，field 30 也由 `smDjCount` 变为 `shengWangLv` 等——形状完全不同。
  - msgId 682 `StablesInfoResp`：HOT field 2 = `repeated IntStrMsg mountIds` + field 4/5 = `canjihuoMountIds / timeMount`，OLD field 2 = `IdsMsg mountIds` 且无 4/5。
- **推翻文档 §四①「字节匹配旧表」的以偏概全**（r252-proto-shape 全量 677 jsonl 严格 roundtrip）：msgId 4 共 **13,973 帧**，OLD 等价 **4,862** / HOT 等价 **9,111** / both=0 / neither=0——两形各占一部分，没有单一真实形状可重建；msgId 682 共 564 帧（OLD-only 303 / HOT-only 33 / IntMsg 228 两表不匹配）。§四只统计 4862/303 是取样偏差。任何「按真实字节重建 hot 表」必打掉另一半 cohort。
- **双表分裂是验证过的设计，不是 bug**：`proto.ts:16 isHot()=PROTO_DIR==='hot'` 启动二选一；`tools/check-hot-login-extend.mjs`（第 75 轮）断言 HOT 侧 S2C_49 带强化数据在、OLD 侧 S2C_4 仍带 `zbStrengLvs/zbStrengSuits/cards/cardsj`，改表直接推翻该门禁前提。
- 服务端当前代码已与 HOT 表对齐：HOT 发送点 `server/src/mountride.ts:174 mountInfoPayload()` 构造的正是 HOT 形状（`mountIds: mountRows(p)` + `canjihuoMountIds` + `timeMount`），`index.ts:758` 与 `:13628` 两处 `ctx.send(682, mountInfoPayload(p), 0)`；msgId 4 无直接 `send(4)`，登录载荷 `index.ts:15732` 按 isHot 双分支（注释 :15749「热更表删四字段改由 S2C_49 下发」）。
- 放弃选项：以真实字节重建 HOT 表（§八 item1）——无两全解、风险高、门禁反弹，放弃。

## 三、第 ② 类 9 组同号异义——不改表

**裁决：本轮不动 `proto/hot`，归档为「服务端已用 isHot 分支适配」。**

- 9 组：683 / 191 / 718 / 41 / 476 / s2c 53 / 266 / 621 / 622。文档逐字节坐实 683（0 通过/6 冲突）、s2c 53（0 通过/18 冲突）、c2s 191（单帧 wire=2 反证）；r252-proto-shape 确认 9 组**全是真异义**（无改名同义），s2c 53/683 两形并存（HOT StrengthResps hex `0a19...` 嵌套 / OLD StrengthResp hex `08021000189801` 扁平）。
- 服务端 9 组 handler：**7/9 有显式 isHot 分支适配**（`index.ts` 行号 191:13491、266:2128、621:10967、718:2932、41:14507、476:14529、s2c53:12341）；如 191 `ctx.send(191, isHot() ? {intValue:0,strValue:v} : {str:v}, 0)`、621 `hofPayload(ctx.player, isHot())`。另 **622（L10972-89）与 683（L13645-60）两版 msgmap 均无响应类型 = 纯 ack，天然无回包分支**，但已落实双形兼容读取（L10975、L13648-49），属正确适配而非缺失。逐行实读据 r253-protocol-final 报告 `/workspace/.tmp/r253-protocol-final.md`。
- 结论：改表必须**同步改 proto + msgmap + 全部 isHot handler 双分支 + mountride.ts:174 + 两个探针**，否则 `check-proto-compat-full` 的 SECTION 3/4 从「0 未适配」翻非 0 → 真 RED。
- 放弃选项：逐组改名或改字段类型（§八 item2）——当前无实际错读症状、改表必然牵分支与门禁，放弃；8 组安全改名保持不动。

## 四、第 ④ 类 404 零样本 id + 52,202 未声明方向——deferred-external

**裁决：不补抓、不删表，归档为「仓库外条件，需真机触发」。**

- 404 零样本指 hot msgmap 中 146 req + 258 resp 在现有抓包里零覆盖，**不是协议号 404**；`coverage.tsv` 1777 行无 `frames=0` 行。
- 52,202 未声明方向帧中约 46,442 是 `wrong-direction`、5,760 `unknown-id`，其中约 4.69 万帧 body 为 0 字节，wire 层无类型证据。
- 补抓需真机触发对应行为 + 新抓包 + 全量重扫，属仓库外条件（R1 deferred-external）；零样本不代表不存在，不能删。
- 放弃选项：本轮补抓——无真机侧配合、ROI 低，放弃。

## 五、本轮净变更与后续

- 产品代码：**零改动**（4/682 与 9 组异义判不改表、负码线已挖净、404 deferred-external）。
- 文档：本文 + `docs/status.md` 第 252 轮记录完整裁决与依据（R7 要求）；`docs/refs/README.md` 增索引条。
- 门禁复验（回归确认，因零改动）：`check-proto-compat-full` → PROTO_COMPAT_FULL_OK blocked=0；`check-coverage-hot` → COVERAGE_GATE_GREEN（c2s 998/1007、s2c 807/846）——proto-shape 子代理已实跑全绿。
- **未来动表解锁条件**（同时满足才做，独立一轮）：①先定优先兼容 OLD 还是 HOT，接受另一 cohort 失配（无两全重建）；②同步改 proto + msgmap + 全部 isHot handler 双分支 + mountride.ts:174 + 两个探针；③compat/coverage/check-hot-login-extend/全量 acceptance 全绿并加双表 roundtrip 钉死；④不与其它高风险混批。
- **objective 状态**：优先队列 ①负码空帧化 ②guild_mine 复位（seed 每轮自动清 W46）均已了结；③404 零样本 deferred-external；4/682 与 9 组异义判不改表。可安全推进的产品代码项已基本穷尽，后续若无新证据按 objective「连续多轮无新可修项即 complete」收束。
