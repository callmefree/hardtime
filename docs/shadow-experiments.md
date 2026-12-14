# 影子模式实验台账（四栏）

> 分工：本册 = 假设→改动→门禁→回查全生命周期；`docs/STATUS.md` = 现状快照（只加指针）；`docs/parity-matrix/` = 缺陷生命周期。依据 `/workspace/.tmp/shadow1a/report.md`（§4.2 + §9，冲突 §9 优先）。

## EXP-001 | 2026-12-14 | 版本标记 df0c43e（批次基线）→ S1 commit（提交后回填③） | 假设：只读解析现有 stdout/验收日志即可按会话出卡且无泄漏、无假 P1 刷屏 | 状态=静默观测中 | 口径版本 v1

### ① 信号快照
- 诊断基线：shadow1a 报告 §1/§2/§9（`ctx.log` 串号 bug index.ts:4155、无 uncaughtException 处理器、TRAFFIC_LOG=off 不影响 ctx.log 进 stdout）。
- 本轮验证窗：真实 v01 `docker logs --since 24h --timestamps` 导出 10 行（仅启动窗：SAVEFIX audit issues=57、[ACC] registered=11、listening/modules 行）→ 解析器输出 `shadow-inspect: no anomalies (sessions=1, lines=11, 口径=v1)`；启动行识别正确，花名册剥离只留计数，SAVEFIX 只进启动快照不进异常统计。
- 最近 acceptance LOG_DIR：`/workspace/.tmp/acceptance-r271`（154 探针日志、7024 行）→ 解析器 `no anomalies (sessions=1, lines=7024, 口径=v1)`，与 probe 输出中 `REV_ALL_GREEN` 互证一致（无 P0/P1 刷屏）。视图：全视图（acc 来源）。

### ② 诊断结论与施工指令（S1 范围）
- 结论：第一批零改服务端、零部署即可巡检（报告 §4.2/§8）。
- 施工：新增 `tools/shadow-inspect.mjs`（只读解析器）+ `tools/shadow-allowlist.json`（空表）+ `test/behavior/shadow-inspect.test.mjs`（9 项）+ `test/fixtures/shadow/*`；不改 `server/src`、docker、compose。

### ③ 实际修改与门禁
- commit：4767603（feat(shadow): S1 只读巡检解析器 + EXP-001 台账）
- 文件清单：`tools/shadow-inspect.mjs`、`tools/shadow-allowlist.json`、`test/behavior/shadow-inspect.test.mjs`、`test/fixtures/shadow/{happy,anomalies,scrub,polluted,empty}.log`、`test/fixtures/shadow/acc-sample/*.log`、`docs/shadow-experiments.md`、`docs/STATUS.md`（一句指针）。
- 门禁实跑：`node --test test/behavior/shadow-inspect.test.mjs` 9/9；`npm run gate:static` exit=0（SUMMON_GATE_OK）。
- 回滚：删上述工具/台账/fixture 文件即可，零线上影响（解析器纯只读，输出只进 /workspace/.tmp）。

### ④ 验证目标（下一观测窗）
- 观测窗：下一次完整实测会话 或 下一次完整 bot/acceptance 跑测（任一），窗内不再叠加其他行为改动。
- 通过条件：巡检能按会话出卡且无泄漏（ticket/IP/payload/花名册）、无假 P1 刷屏（裸 neg_code 以外的 INFO 降级正确）；分子/分母口径=v1。
- 回查：窗满后回填「达成/未达成 + 本窗分子/分母」，未满前状态恒「静默观测中」。
