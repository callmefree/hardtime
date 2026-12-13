# batch34 怪物行为对齐官服实测（攻击间隔 / 同时攻击者 / 脱战）

> 证据：batch31 报告 §4（captures/official/20261213-f1002，实际入图 f1001，7039 帧）。
> 只动 AI 节奏/同攻/脱战三处；未改伤害数值、未改刷怪点位、未改宝箱链；未部署（待 Muse 核过后决定）。

## 三项改动前后对照

| 项 | 改前 | 改后 | 依据 |
|---|---|---|---|
| 普攻间隔 | `max(600, attackSpeed×1000)`，表 1.5 ⇒ 1500ms | 新增 `monsterAttackCdMs`（combat-consts.ts）：attackSpeed=1.5 ⇒ **1600ms**；其余表值无实测样本保持 `max(600, ×1000)` | batch31 §4.3：官服同只怪连续普攻中位 **1602ms**（各怪种 1592-1614，p10≈1594、p90≈1610），Boss/小怪一致（23001001/23000002/23000004 同节拍），与 batch29 §4.3 野外样本同结论。换算理由见函数头注释：只映射有样本的 1.5，不外推无样本表值。Boss 大招读条（castMs/castingTime）不在此列，未动。 |
| 同时攻击者 | `AGGRO_MAX_HOSTILE=2`，非目标 2 + 玩家当前目标 1 = 有效 3；封顶关 `hostile`（仇恨+出手一起关） | `AGGRO_MAX_HOSTILE=4` ⇒ 非目标 4 + 目标 1 = **有效 5**；封顶口径拆分：`chasing`（仇恨/追击）与 `canHit`（出手名额）分离，封顶只关 `canHit`，排队怪照常追人、仇恨不消 | batch31 §4.6：±0.8s 窗口同时出手实测上限 **5 只**（t≈1500.7s，Boss2+周边 4 只；野外旧样本 6）。副本/首领图（wildMap=false）恒不封顶不变。 |
| 脱战 | `MONSTER_LEASH=6` 硬脱战（离家>6 即清仇恨回家）+ 追击预算（净接近≥3 格脱战）+ 追不动脱战三判定；回巢走巡逻 8s 节拍 | 三判定全删：仇恨消退（`hateUntil`/`provokedUntil` 双到期，`HATE_MS=30s` 口径不变）且离家>PATROL_RADIUS → 置回巢标记（`leashUntil` 90s 预算，字段名沿用）；回巢走追击节拍（2s/帧）直奔出生点，到点恢复巡逻；**途中不回血**（回巢段与全文件无怪物回血代码，与 §4.5 一致）、不索敌；途中被打（伤害路径重写 `hateUntil`）自动退出回巢重战。卡死兜底：连续 3 次寻路失败瞬移回出生点 + `RETURN STUCK TELEPORT ... count=` 日志计数。`MONSTER_LEASH` 常量默认 6→0、保留 export/env 仅兼容旧探针与部署脚本，不再接入 sceneStep；`beyondLeash` 纯函数保留兼容。 | batch31 §4.2：Boss4 追出 **14.14 格**后一帧 S2C_13 连续寻路走回出生点（seq31424，归巢点=出生点），普通怪最大位移 11.4 格，无硬 leash 证据；§4.5：S2C_17 curHp 全程单调不增，无脱战回血（满血重推是 AOI 删除/重建假象）。Boss 与普通怪同口径。 |

## 单测（新增 test/unit/batch34-monster-behavior.test.mjs，9 项）
- 间隔断言 1600（旧 1500 必红的反向断言同在）+ 无样本表值保持原口径不误伤；
- cap=4 下 5 只放行、第 6 只等待；无目标时总出手=cap；
- 10 格外不硬脱战不回血：三判定消失 + 仇恨消退触发回巢 + 受击重战 + 卡死兜底 + 回巢段不得改血量（源码锚点）；
- Boss 大招读条路径保留锚点。旧断言同步清单：b18l（CAP 2→4、放行集 [0,1,2]→[0..4]、换人总出手界、坏样本改 8 只防撞值、常量锚点加 cap=4）、b18f（leash 用例改「已废除默认 0」、接线 ④⑤⑦ 改新口径、坏样本标题与文案同步、封顶门控锚点 `hostile`→`canHit`）。循环自指的「同步清单核对」用例已在 batch34 文件内钉死。

## 门禁（隔离：独立 world 副本 + 独立 TRAFFIC_LOG；验收用脚本自带 92x0/192x0 段，未用 9100，未碰线上 world.json，md5 前后一致 867b4847…）
- `gate:static` ✅ EXIT=0
- `check-coverage-hot` ✅ `COVERAGE_GATE_GREEN`（c2s 1002/1007、s2c 827/846）
- `npm test` ✅ **2390/2390**（含新增 9 项与同步后 b18f/b18l）
- `regress` ✅ 基线对照：探针副本（硬编码 9100 改指隔离服 19340）+ 独立 world/TRAFFIC_LOG，基线 17/40 → 改后 17/40；红项集与 batch33 记录的既有失败同源（缺 `proto/gamepb.proto` 等）。`probe-hate` 改后隔离复跑 2 PASS / 1 FAIL（差 1 移动帧，探针自带宽限重试、基线报告亦记时序波动），移动帧与挨打真实发生，定性既有时序抖动非新口径回归；`probe-attr` 基线 FAIL→改后 PASS 为同集对调。
- `acceptance-parallel` ✅ **189/189 `ACCEPTANCE_ALL_GREEN`**（wall 327s，LOG_DIR=/workspace/.tmp/batch34/acc/run1；分片端口已回收核实）

## 残余说明
- 追击预算（chaseGain）与追不动（chaseStuck）字段保留兼容旧夹具，sceneStep 不再写/读；部署脚本仍传的 `MONSTER_LEASH` env 现已无效果（常量保留仅防 probe 读 env 假红），后续部署脚本清理可另开小批。
- 攻击间隔其余表值（0.5~2 中除 1.5 外）仍无官服样本，保持 ×1000；拿到逐值实测再映射，不预先外推。
