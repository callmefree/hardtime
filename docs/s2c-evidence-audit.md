# 第 59 轮：S2C 证据链独立审计（118/303 可取证性复核）

> 自动 goal_round 7/20 产物。第 3 项真机写设备 + 冷启动须人工审批，本轮**零设备写入**；本审计纯只读，加固验收点「第 4 项 S2C 下发数有可取证增长」。复核工具 tools/audit-evidence.py（python3 tools/audit-evidence.py，不依赖 tools/coverage.mjs）。

## 1. 计数口径（为什么 118 成立）

tools/coverage.mjs:22-23 的权威规则（按 kind + msgId，与 payload 长度无关）：

```js
if (o.kind === 'c2s') seen.set(o.msgId, (seen.get(o.msgId) ?? 0) + 1);
if (o.kind === 's2c') responses.set(o.msgId, (responses.get(o.msgId) ?? 0) + 1);
```

:12 handler 正则 /^\s{2}(\d+):\s*\(/gm。0 字节 protobuf payload 是合法空消息帧，故「有 kind=s2c 帧」即计入已下发。

## 2. 独立复算结果（tools/audit-evidence.py）

| 指标 | 值 | 与文档口径 |
|---|---|---|
| distinct kind=s2c msgId | **118** | 符合 118/303 |
| distinct kind=c2s msgId | **114** | 符合 seen=114 |
| s2c 帧总数 / 真实值帧 / 空载荷帧 | 85936 / 85795 / 141 | — |
| distinct 真实值 id（hex 非空） | **115** | — |
| 仅 0 字节帧的 id | **54 / 55 / 169** | 既有基线 |

VERDICT = EVIDENCE_CHAIN_OK。

## 3. 增长对账：107 到 118 恰为 +11

本 goal 的 S2C 净增集合恰为 **11 个 id**：58, 62, 189, 190, 191, 192, 402, 498, 500, 642, 748（天赋三件套 3 + M1 回显 2 + M2 addEvent 回显 6）。107 + 11 = 118 完全对账。审计工具校验 CHECK_GROWTH_REAL（11 个全有真实值帧）与 CHECK_GROWTH_IN_SET（全计入 118）均 True。

> 更正：早期轮次散述的「13 号」为误算；权威增长集合以 tools/audit-evidence.py 的 GROWTH_IDS（11 个）为准，与 107 到 118 对账自洽。

三份专项取证文件（静态、全真实值、empty_hex=0、全 kind=s2c、无合成 c2s 帧）：

| 文件 | 帧 | ids |
|---|---|---|
| captures/traffic-talent-echo-19100.jsonl | 12 | 190 / 191 / 192 |
| captures/traffic-s2c-echo-19100.jsonl | 5 | 58 / 189 |
| captures/traffic-s2c-addevent-19100.jsonl | 6 | 62 / 402 / 498 / 500 / 642 / 748 |

## 4. 诚实边界：3 个仅空帧 id 不是本任务造的假增长

54/55/169 三者全库仅 0 字节 payload 帧（共 20 帧），来自本任务之前的 generic 兜底 era 历史流量（traffic-17946xxxxx），且在原始 107/303 基线内就已存在；三者各有专用 handler（server/src/index.ts）。141 个空帧按 msgId 主要集中在 494/721/221/223（各 19）、55（18）、188（18）等，全是同类既有基线。**不删除、不改动**：删除属破坏性操作，且会伪造一条本不存在的稳定基线。结论：118/303 在项目自身计数口径下成立，本任务 +11 的增长由真实值帧独立支撑，与空帧无关。

## 5. 9100 老服务实时追加不影响口径

traffic-1794652353887.jsonl 由 9100 老服务持续追加（观测 57025 到 59860 行），尾部 200 帧 msgId 全为已记录 id（111/112/11）、empty_hex=0。全库 distinct kind=s2c 多次采样稳定 118，无漂移。行数增长与此前「原子保留前 913 行」的记述不矛盾（后者是 compat 测试污染清理快照，之后 9100 正常追加）；单 server 已由 ps -eo 核实（仅 80443，另两个 pid 是 pgrep -f 匹配自身命令串的假阳性），无并发写污染。

## 6. 复现

```bash
cd /workspace/hardtime
python3 tools/audit-evidence.py          # 独立复算，VERDICT=EVIDENCE_CHAIN_OK
node tools/coverage.mjs                  # docs/p2-coverage.md：118/303、handlers=145、seen=114
```

## 7. 结论与第 3 项状态

- 验收点「第 4 项 S2C 下发数有可取证增长且 38 探针回归通过」：**绿**（118/303、+11 全真实值支撑、38/0）。
- 第 3 项「真机加载结论」此句为第 59 轮快照（当时仍缺、待审批）；**已于 2026-11-15 真机 PASS 并回滚**（`bash tools/hotpatch-verify.sh`、三条人工授权选「恢复原状」），结论见 `docs/hotpatch-verify-result.md`。
- 本审计不改动任何运行期代码 / captures / 设备状态。
