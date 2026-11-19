# 自动推进计划（第 190 轮起 · 审计后按 B/C 分类执行）

> 本文件是 **goal 自动续轮**的执行契约：每轮开始时按「当前批次」继续，收尾时按本文件的判定规则决定下一步。
> 数字全部来自 `tools/coverage-hot.mjs` 实测（2026-11-19：C2S 967/1007、S2C 738/846、handlers 1024、sends 960）。
>
> **状态更新（第 191 轮后，2026-11-19）**：逐号审计推翻了「64 号可直接做」的前提。实际 **A 类 8 个**已在 B1 全部完成（85 480 532 733 953 989 1079 1511）；剩余 **56 个 = B 类 45 个（需先补数据模型）+ C 类 11 个（客户端无行为，只能 ack）**。下方 B1–B6 号段与 982/791 目标均为审计前草案，**已作废，仅供留档**；下一步按 `docs/ROADMAP.md` 的 M1–M4 模型批次执行，路线待确认（question-21）。

## 1. 目标与终点

| 项 | 现在 | 计划完成后 |
| --- | --- | --- |
| C2S 已实现 | 967 / 1007（96.0%） | **982 / 1007（97.5%）** |
| S2C 已下发 | 730 / 846（86.3%） | **791 / 846（93.5%）** |
| 未实现唯一号 | 124 | **60（全部为硬阻塞，已建 issue #1–#10）** |

- 审计前草案写「可做 64 号，分 6 批」；该前提已被推翻：A 类 8 个已完成，剩余 B 类 45 个需补模型、C 类 11 个无客户端行为。剩余 60 个硬阻塞号本轮周期一律不碰（`docs/ROADMAP.md` 与 `docs/github-issues/` 已完整记录解锁条件）。
- 终点判定：M1–M4 全部处理完（落地，或经调研明确移入 blocked/C 类）+ 最后一批的完整八步全绿 → goal 标记完成并输出《人工验收清单》。

## 2. 六批构成（审计前草案，已作废，仅供留档）

| 批 | 号数 | 主族 | 号 |
| --- | --- | --- | --- |
| B1 | 11 | NetClient.ts | 31 85 114 115 116 117 118 119 120 122 183 |
| B2 | 11 | NetClient.ts | 185 194 197 225 315 429 480 532 733 933 953 |
| B3 | 11 | NetClient / TeamFubenManager / FubenView | 967 989 1079 1501 1791 1795 2061 50 726 1511 340 |
| B4 | 11 | FubenView / GuildMoTa / AprilFoolsZhuanPan / RedPoint / TeamFubenWish | 1503 1697 1412 1416 1421 1857 1858 1859 531 779 724 |
| B5 | 11 | TeamFubenWish / TBCEve / TanTan / ZhuLiZhuiGan / Guild / ReturnActivity / Plot / ElevenAct | 725 1504 1505 1852 1853 2063 2064 1113 1351 1395 1446 |
| B6 | 9 | Act / AprilFools / HalfYear / ZGZL / TeamFb 系列 / SpringBuyVit | 1781 1864 1889 2062 2142 2144 2146 2148 2149 |

批次可随调研结果微调（某族被证明是硬阻塞就移入 blocked 并同步 ROADMAP/issue），但**总号数只减不增**。

## 3. 每批的固定作业流程（4 步，约 3–4 轮）

1. **调研（1 轮，可并行子智能体）**：对每个号确认 ①客户端真实触发点（`client-hot/` 里的 sendMsg 位置）②双表 req/resp 类型 ③服务端该推什么、数据从哪来 ④是否有存储缺口。
2. **实现（1–2 轮）**：按族建模块（如 `server/src/netclient.ts`），`index.ts` 只做字面量 `ctx.send(<id>, ...)` 接线；改 `store.ts` 必须带向后兼容默认值。
3. **探针（与实现同轮）**：`tools/check-<batch>.mjs`，unit + e2e 双表，40ms 步进有界轮询，PASS/SKIP/FAIL 三态，SKIP 必带理由。
4. **门禁与提交（1 轮）**：轻量门禁全绿 → commit（含数字）；每满 2 批（M2 后、M4 后）走**完整八步**。

### 轻量门禁（每批必过）
- `node --experimental-strip-types --check` 全部改动文件
- 新探针 unit 全绿 + 隔离服 e2e（9106 HOT / 9107 OLD）各 ×2 全绿、服务端日志错误行 0
- `node tools/check-coverage-hot.mjs` → `COVERAGE_GATE_GREEN`（C2S/S2C 只升不降）
- `node tools/check-proto-compat-full.mjs` → `PROTO_COMPAT_FULL_OK`
- `bash tools/regress.sh` 默认表 40/0
- `node tools/roadmap.mjs` 再生 ROADMAP（`--check` 必须 UP_TO_DATE）

### 完整八步（M2 后、M4 后）
轻量门禁 + `HOT_PORT=9100 OLD_PORT=19100 bash tools/acceptance.sh`（77 项）+ 四份文档同步（final-acceptance / HANDOVER-next / p2-progress / status）+ 重生成 `docs/proto-coverage-hot.md` + 在 final-acceptance 追加「第 N 轮」小节。

## 4. 自动续轮判定（每轮收尾执行）

1. 有未完成批次 → 继续下一批（或当前批下一步），**不停下等指示**。
2. 某批连续 2 轮无进展，或调研确认某号属硬阻塞 → 该号移入 blocked 清单（同步 ROADMAP + 对应 issue），继续批次剩余号；批次耗尽即进入下一批。
3. M1–M4 全部处理完且完整八步全绿 → 输出《人工验收清单》（真机双开项见 issue #10），goal 标记完成。
4. 唯一暂停条件：需要真机/冷启动写入，或需要用户提供本服无法获得的凭据/数据。

## 5. 诚实边界（写进每批 commit 与文档）

- **ack-only 不算实现**：若某号经调研确认只需空 ack（旧表无 resp、或客户端仅判 code），必须在批次明细写清理由，且不得声称「功能已实现」。
- **不造假数据**：缺台账就明说缺（如 1640/1820 伤害、1908 回放），禁止用战力/随机数合成协议内容。
- **不碰 60 个阻塞号**：即使顺手也不做，避免污染批次边界。
- **数字只认工具**：覆盖率、handlers、sends 一律取自 `check-coverage-hot.mjs`，不手写估算。

## 6. 关联文档

- `docs/ROADMAP.md`（现状与缺口，生成物）
- `docs/github-issues/`（10 个阻塞族 issue 草稿，GitHub #1–#10 已建）
- `docs/final-acceptance.md`（逐轮决定性数字）
- `docs/HANDOVER-next.md`（交接）
