# 协议层核验：真实帧 vs `proto/hot` 声明（P4，第 244 轮）

> 目的：回答「`proto/hot/gamepb.proto` 对 1.0.482 客户端到底够不够用」，用**真实抓包字节**而不是客户端代码自证。
> 输入：`captures/` 677 个 `traffic-*.jsonl`（3,310,651 帧）；表：`proto/hot/gamepb.proto` + `msgmap`（2,428 条）与旧表 `proto/gamepb.proto`。
> 方法：只用帧记录里的 `hex`（**纯 body，不含 8/14 字节帧头**，见 `server/src/frame.ts` 与 `index.ts` 的 `record()`），自写最小 wire 解析器逐字段走查，**不读 `data` 字段**（避免用服务端自己的解码结果循环论证）。
> 产物：`/workspace/.tmp/hardtime-re/p4/report.md`、`findings.tsv`（524 行）、`coverage.tsv`、`samples.jsonl`（7,077 帧样本）；脚本 `wire.mjs`/`schema.mjs`/`validate.mjs`/`selftest.mjs`/`scan.mjs`。

## 一、结论

1. **大体够用**：3,310,651 帧中 3,233,909 帧（**97.7%**）按声明表解析通过，`topErr=0`，即没有一帧在顶层就解不动；声明帧里 **零未声明扩展字段、零未知字段号**。
2. **但有三处硬伤**（详见 §四）：
   - ① `msgId 4 LoginPlayerExtendRes`（4,862 帧）与 `msgId 682 StablesInfoResp`（303 帧）的 **hot 定义与真实字节不符**，字节匹配的是旧表 —— hot 里这两条是另一个版本的形状；
   - ② 19 组「同号改名」里 **9 组是同号不同义**（683/191/718/41/476/53-s2c/266/621/622），照今日表实现会错读；
   - ③ **1.577%（52,202 帧）** 在该方向根本没有声明类型（其中约 4.69 万帧是 0 字节空体，wire 层无类型证据）。
3. **负 code 帧的写法问题被量化**：16,150 个负 code 帧里 **9,327（57.8%）** 携带了「该号自己的合法响应体」而不是 `ErrorMsg`，客户端按 `S2C_20` 解、`errorNum` 缺省 0、`showErrorByCode(0)` 立即 return ⇒ **载荷被静默丢弃**。这正是 F91 定下的「拒绝帧发空体」规则的量化依据。

## 二、判据可信性（证伪「比对逻辑根本没生效」）

只看 `drift=0` 容易被误读成「表全对」，实际口径是**逐帧在 {hot, old} 两版快照间择优**，所以必须先证明判据会开火：

| 检查 | 做法 | 结果 |
| --- | --- | --- |
| 判据自检 | `selftest.mjs` 12 个手工载荷覆盖 drift/type/nested/topErr/packed 合法与非法/非 UTF-8 | 12/12 PASS |
| 判据会开火（正面） | 40 文件子集（98,606 帧）逐字段走查 | **15,046,767** 个字段实例，其中 **13,628,805（90.58%）** 命中声明字段并做了 wire 类型比对，覆盖 **1,676** 个 `(message, fieldNo)` / **321** 个消息 |
| 判据会开火（反面） | 同一代码路径**限定只用 hot 表**跑同一子集 | 立刻报 **1,417,962** 处 drift（集中在 `msgId 4` 的 field 5 子树）⇒ 不是死代码，是被择优吸收 |

`fieldNo` 不在消息里时记 `drift`（不是跳过）；4 类判据（drift / type / nested / topErr）独立计数。

## 三、帧覆盖与空体

- 677 个文件全覆盖，平均每文件 ~77 帧，不存在「个别文件异常拉低成功率」。
- **63,539 帧 body 长度为 0**（合法：心跳/空 ack）；这些帧在 wire 层不含类型证据。
- `hot` msgmap 中 **404 个 id 零样本**（req 146 / resp 258）—— 不是表错，是这批抓包没覆盖到；实现时不能因为「没样本」就删。

## 四、三类硬伤

### ① 两条消息的 hot 定义与字节不符

| msgId | 名称 | 帧数 | 现象 | 判断 |
| --- | --- | --- | --- | --- |
| 4 | `LoginPlayerExtendRes` | 4,862 | hot 定义下大面积 drift（field 5 子树），旧表 `proto/gamepb.proto` 匹配 | hot 里这条是**另一个版本**的形状，登录扩展载荷应以旧表为准或重新取证 |
| 682 | `StablesInfoResp` | 303 | 同上 | 同上 |

> 注意：这两条在「择优」口径下被旧表吸收，所以 §一的 97.7% 里已包含它们。**如果只看 hot 单表，登录族会直接崩**。

### ② 同号不同义（照今日表实现会错读）

19 组改名里 8 组安全（新名是旧名超集、字段号与类型未变）：`c2s 53 StrengthReq→StrengthReqVer`、`471/192/581/582 IntMsg→Int2Msg`、`81/82 IdMsg→IdMsgVer`、`472 IntStrMsg→IntStr2Msg`。

**9 组危险**（用今日表复验真实字节，通过/冲突）：

| 方向 | msgId | 旧 → 新（`proto/` → `proto/hot/`） | 复验 |
| --- | --- | --- | --- |
| c2s | 683 | `IntStrMsg{1:int32 intValue,2:string strValue}` → `Int2StrMsg{1:string strValue,2:int32 intValue2,3:int32 intValue}` | **0 通过 / 6 冲突**，字段 1 类型反转（int32↔string） |
| s2c | 53 | `StrengthResp{1,2,3:int32 weidu/buwei/lv}` → `StrengthResps{1:repeated StrengthRespVer list}`（`StrengthRespVer{weidu,buwei,lv,verNum,playerId,type}` 是超集） | **0 通过 / 18 冲突**，扁平 3 字段 vs 嵌套 list |
| s2c | 266 | `IntStrMsgList` 元素 `IntStrMsg` → `Int2Msg` | 元素类型变了 |
| c2s | 41 | 字段 4/5 `int32` → `string` | 类型反转 |
| c2s | 476 | 字段 3/4 错位 | 字段位移 |
| c2s | 191 / 718、s2c | 191、s2c 621、c2s 622 | 同号异义 |

**已单独坐实的一例**：`c2s 191` 的 `IntStrMsg.intValue` 声明 `int32`，但真实帧 wire=2（length-delimited），解出 `str(5)="10004"`（`captures/traffic-1795022035118.jsonl:568`）——**单帧即可判定今日 191 的映射不可用**（191 = 整数+字符串的通用对，这里整数位被当成了字符串）。

### ③ 未声明方向（52,202 帧 / 1.577%）

拆分：`wrong-direction` **46,442**（该号在**反方向**有声明）+ `unknown-id` **5,760**（两表两方向全无）。

Top：`c2s 233` 3,496（233 在 resp 里是 `ShowBangPaiInfoResp`）、`s2c 1841` 1,221（只有 req 是 `IdMsg`）、`c2s 248` 1,215、`c2s 1981` 912、`s2c/c2s 1154` 各 900、`s2c/c2s 1161` 各 789。

其中 **约 4.69 万帧 body 为 0 字节**，wire 层无类型证据 —— 这类只能靠 id 语义或代码侧 `ctx.send(id,null)` 反推，不能当作「表缺字段」的证据。

## 五、负 code 帧的三种写法（对齐 `client-hot/NetClient.ts onDealMessage`）

客户端逻辑：`code<0` 时**只**按 `S2C_20 ErrorMsg` 解码，且 `a.length>0` 才解。

| 类别 | 帧数 | 客户端行为 | 判定 |
| --- | --- | --- | --- |
| `code-neg-empty`（负 code + 空体） | 4,094 | 跳过解码 | **合法**（F91 的 `index.ts:16340 ackCode` 样板） |
| `code-neg-errmsg`（负 code + 合法 ErrorMsg） | 2,733 | 正常提示 | **合法** |
| `code-neg-resp-body`（负 code + 该号自己的响应体） | **9,327** | 按 ErrorMsg 解、`errorNum` 缺省 0、`showErrorByCode(0)` 立即 return ⇒ **载荷静默丢弃，不崩不提示** | **应改 `null`** |

`index.ts` 里的典型站点：`2387/2399/2410/2607/2663/2721/2898/2905/2956/2999-3004/3016-3019`、`8733/8790` —— 都是 `ctx.send(id,{空壳对象},-1,uuid)`，**算了白算**。

## 六、复现命令

```bash
cd /workspace/.tmp/hardtime-re/p4
node selftest.mjs                       # 12/12 判据自检
node schema.mjs                         # proto/hot + proto → schema.json
node validate.mjs --limit-files 40 --only-hot   # 反面验证：应立即报 ~1.4M drift
node scan.mjs                           # 全量 677 文件 → summary.json / coverage.tsv / findings.tsv
node scan.mjs --samples 7077            # → samples.jsonl
```

## 七、诚实边界

- 成功率 97.7% 是**择优口径**（每帧在 hot/old 间取能解析的那个）；单看 hot 表会低于此，且登录族（msgId 4）会大面积失败。
- `hex` 不含帧头已核实（`frame.ts` + `index.ts` 的 `record()` 写 `payload.toString('hex')`）；但 `msgId` 来自 capture 记录本身，**未独立复核记录侧 id 的正确性**。
- 「9 组同号不同义」中，683 与 s2c 53 做了**逐字节复验**（0 通过/6 冲突、0 通过/18 冲突），其余 7 组按字段号/类型差异判定，**未逐组做字节复验**。
- `unknown-id` 5,760 帧里有 0 字节体，不能据此断定「客户端发了未声明的号」——也可能是服务端 `send(id,null)` 的诊断帧。
- 本文档**只记录结论与证据，不改 `proto/`**（改表会牵动 `check-proto-compat-full` 与 1,056 个 handler 的发送点，属独立一轮工作，见 §八）。

## 八、后续动作（本轮不做，留给下一轮决策）

1. `msgId 4 / 682`：以真实字节重建 hot 定义（当前 hot 版本形状不对，登录族全靠旧表兜底）。
2. 9 组同号异义：优先修 683（6/6 冲突）、s2c 53（18/18 冲突）、c2s 191（单帧反证）、41/476/718/622/621/266；改表后必须重跑 `node tools/check-proto-compat-full.mjs` 与 `node tools/check-coverage-hot.mjs`。
3. `code-neg-resp-body` 9,327 帧：把对应发送点从「空壳对象 + -1」改成 `null + -1`（F91 已立样板），改完用 `captures` 复扫确认该类归零。
4. 404 个零样本 id：按实现优先级补抓或用 GM 触发，别当「不存在」删掉。
