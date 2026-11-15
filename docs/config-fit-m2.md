# M2 配置表拟合重建与单人玩法闭环（2026-11-15）

> 状态：✅ 已交付。全程零设备写入；单人闭环由虚拟客户端探针 `tools/probe-single-loop.mjs`（11/11）验证，遵循用户 (m02589) 纪律「日常开发与联调全部通过多并发虚拟客户端探针完成，真机仅在联机里程碑全部自动化探针绿灯后、必须 `--keep` 部署供人工双开验收时才申请」。
> 权威依据：`docs/next-phase-plan.md` 第 2 节 M2 契约；硬限制销账见 `docs/final-acceptance.md`。

## 1. 本轮交付清单

| 交付物 | 内容 | 验证 |
|---|---|---|
| `tools/fit-config.py` | 纯标准库、幂等拟合工具，从 519 张官方表字段派生 5 个 json | `--check-only` OK、两连跑逐字节 identical、230 个 tId 全合法 |
| `tools/config-fit-baseline.json` | 5 个原版自拟 json 的基线快照（16085 B） | 工具只读此文件，不读运行时当前值 → 可复现 |
| `tools/fit-report.json` | sources / outputs(sha256+entries) / validation / honest_boundary | 与 --check-only 同值 |
| `tools/probe-single-loop.mjs` | 一条 ws 连接跑完整单人循环，11 项断言 | 11/11 `PASS single-loop` |
| `server/src/index.ts` | 修 `C2S_421` 真 bug + 销账过时 321 注释 | `node --check` OK、回归 39/0 |
| `docs/*.md` | 拟合依据 + 6 份文档口径销账 | 反引号全偶数、原子编辑 |

## 2. 关键发现：硬限制 #2 收窄

M2 盘点发现：**本地已有 519 张官方配置表**（`server/data/config/`，反引号分隔 `.txt`，约 44 MB），多数 `server/src` 模块已在读官方表（MonsterData / EquipsData / ItemData / StrenLvData / FubenConfig 等）。真正「自拟」的仅 5 个 json：drops / spawns / fuben / boxes / auction。

原硬限制「官方掉落/刷怪/经验表在服务端私有、本地无法取得」应**收窄**为 3 类：

1. **掉落池** `lootId → 具体道具/概率`：官方表只有 lootId 名字（`muzhibaoxiang_1` 等），全库无定义表，客户端 `client-hot/` 对 `lootId`/`dropCreateRule`/`DropData` 零消费者 → 私有。
2. **刷怪坐标**：`MonsterPointData.txt`（17 行）是 Boss/UI 点位表，表头无 x/y；含 x/y 列的 8 张表（CreatePlayerData 等）是出生点/UI 坐标，非刷怪 → 私有。
3. **玩家经验/升级曲线**：519 表 + `ConstantData.txt` 均无该表 → 私有（`server/src/progress.ts` 自拟 `maxExpOf(lv)=floor(50*lv^1.35)` 与 `expGain` 保留、如实标注）。

**其余可字段级拟合**：宝箱 grade/quality/name（`baoXiangData`）+ 真实产出道具（`baoXiangLvData` 9 个）、副本 ReqLv/boss/dropsGoods（`FubenConfig` 17 个 f1 图）、Boss 真实掉落 tId（`FubenBossConfig.drops`/`firstDrops`，2753 个 distinct 里 2752 个合法）、怪物 lv/exp/dropCreateRule/lootId 内嵌 92 个真实 tId（`MonsterData` 2413 行）、道具表 `ItemData∪EquipsData` 8428 个合法 tId。

## 3. 拟合工具 `tools/fit-config.py`

- **幂等机制**：`main()` 只读 `tools/config-fit-baseline.json`（`--init-baseline` 从 5 个 json 生成一次），不读运行时 `server/data/` 当前值；`stable_pick()` 用 md5 稳定选，故两连跑 5 json + report 逐字节 identical。
- **数据源**：`table(name)` 把反引号表头 zip 成 dict；`col0(name)` 取首列；`ITEM=8428`；`MONSTER=2413`；`EMB=92`（lootId 正则 `(IE|I|E|F)[0-9]+` 内嵌真实道具）；`GRADE_DROPS` 按 grade 分组；`FC_BY_ID`/`FB_BY_MAP` 来自 FubenConfig/FubenBossConfig。
- **5 个 json 拟合规则**：
  - `boxes`：4 个非法 tId（`IE02000003..06`，不在 8428 union）→ 用该 grade 的 `baoXiangLvData` 真实产出按 md5 替换 + 每箱补 2 条真实产出；name/quality/rolls 保留基线。
  - `fuben`：7 → 17 个 f1 图；rewards 取 `FubenBossConfig.drops` 前 3 个非数字合法 tId，firstClear 取 `firstDrops` 首条；exp/money 保留旧基线或 ReqLv 派生。
  - `drops`：money 由 `MonsterData.exp` 派生 `[exp, exp*3]`、rolls 由 `dropCreateRule` 派生 `min(3,max(1,rule))`、pool 由 EMB 稳定选 2 条；byMonster 覆盖 spawns 全部 69 怪；chance/count 保留自拟（概率私有）。
  - `spawns`：坐标保留自拟基线（官方表无刷怪坐标），仅改 `_comment` 说明 + 校验每个 tId ∈ MonsterData。
  - `auction`：原样（NPC 挂牌成交行情私有）。
- **validate()**：所有 tId ∈ ITEM、drops/spawns 怪物 ∈ MonsterData，任一非法 `sys.exit(2)`。
- **CLI**：`--init-baseline` / `--out` / `--check-only` / `--report`。

## 4. 拟合结果（可复核）

| json | sha256（前 16） | entries |
|---|---|---|
| boxes | `64fcdfae9b898cdd` | 4 顶层键 = 3 箱(`1/4/7`) + `_comment` |
| fuben | `7b19a959e663b5f5` | 17 个 f1 副本图 |
| drops | `848e73230beae51b` | 3 顶层键（`byMonster` 覆盖 69 怪） |
| spawns | `8b207c50084f1da6` | 23 顶层键 = 22 图 + `_comment`（124 刷怪点 / 69 去重怪） |
| auction | `152eb95148993ca3` | 数组 6 条挂单 |

- 独立校验 `FIT_VERIFY_OK`：MapConfig ids=166、230 个 tId 全合法 bad=0、17 副本图全在 MapConfig、69 刷怪怪全在 MonsterData、drops.byMonster=69。
- **git 边界**：`.gitignore:9` 忽略整个 `server/data/` → 拟合表不进 git；工具 + `config-fit-baseline.json` + `fit-report.json` + 依据文档进 git，json 由工具复现（与 M1「工具+基线入库、产物复现」一致）。

## 5. 单人闭环探针 `tools/probe-single-loop.mjs`

一条 ws 连接 11 项断言：fitted config structure / login `S2C_1` / enterRole `S2C_3` / spawn `S2C_17` / combat kill `S2C_111` / drop tIds legal / task accept `S2C_421|423|20` / strength `S2C_53|20` / relive `S2C_22|11` / 321 bossInfo non-empty / enter fuben `S2C_201`。

- 首跑 **10/11**，唯一 FAIL 定位到真 bug：`C2S_421` handler 是 2 参签名 `(d, ctx)`，块内「该任务已完成」分支误用裸 `uuid` → `ReferenceError: uuid is not defined`（index.ts:1157）。服务日志 `handler C2S_421 threw`、探针传的正是 world.json 里 `doneTasks` 已含的 `TM1001003`。
- 修复 3 处：① `index.ts:1157` `uuid` → `0`（0,0）；② `index.ts:936-939` 过时 321 注释（原写「FubenConfig boss 列全空、造不出合法条目、不给 handler 走通用兜底空包跳过」，与 :707 已有 handler 矛盾）改为实测口径；③ 探针动态从 world.json 读 `players[0].acceptable[0]`（默认仍 TM1001003），避免反复接已完成任务致幂等失败。
- **52/51/6 三条 `const uuid = String(d?.uuid ?? '')` 是自检误报**（块内有局部声明），非 bug；421 是唯一真 bug。
- 修复并恢复干净存档后 **11/11 `PASS single-loop`**：登录→刷怪→战斗→掉落→接任务→强化→复活→321 Boss 面板→进副本整条单人链路打通，且 `DROP ... money=7 items=I0110507x2` 证明拟合掉落生效、`COPY MAP MONSTER f1001 n=2` 证明 321 已下发。

## 6. 销账：9 条 repeated + 321（旧「未实现 10 条」是历史快照）

- `docs/final-acceptance.md:51-53`、`docs/status.md:101-102`、`docs/p2-backlog.md:3`、`docs/p2-misc.md:3` 的「未实现 10 条」「9 条空包跳过」是 **71-handler 时代**口径。
- M2 复核：`grep -nE "^  (326|356|377|401|621|696|721|734|321):"` → 9 条 + 321 **全部已有专属 handler**（326@701 / 356@300 / 377@732 / 401@686 / 621@965 / 696@697 / 721@692 / 734@1601 / 321@707），当前 `handlers=145 / S2C 118/303`。
- `GENERIC_SKIP = new Set([321, 401, 621, 696, 734])` 是历史遗留冗余：这些 id 都有 handler 优先执行，不会进通用兜底（generic 分支 `if (!GENERIC_RESP || GENERIC_SKIP.has(f.msgId)) return;` 只在无 handler 时命中）；**保留不动**，不擅自改兜底逻辑。
- 文档处理：历史快照保留原文 + 加导航注记，不伪造基线、不删改旧数据。

## 7. 全量回归与不回退

- `TALENT_STRICT=1 bash tools/regress.sh` → **39 passed, 0 failed**（38 + 新增 `probe-single-loop.mjs`）。
- `node tools/coverage.mjs` → `handlers=145 seen=114 seenTodo=0`、`S2C 未下发 185/303`（即已下发 **118/303**），不回退。
- `node --check server/src/index.ts` + `tools/probe-single-loop.mjs`、`python3 -m py_compile tools/fit-config.py` 全 OK。
- 隔离服务 `PORT=9100`（自起测试服务，非用户 9100 老服务 pid 80443 已随容器重建消失）+ 独立 `TRAFFIC_LOG=/workspace/.tmp/m2/regress-traffic.jsonl`；回归前 `cp /workspace/.tmp/m2/backup-original/world.json` 恢复干净存档；改 `index.ts` 后 kill 并重启该隔离服务加载新代码。

## 8. 诚实边界（不伪称）

- 拟合值只保证**协议合法与客户端不崩**，不宣称与官方数值一致。
- 掉落概率 / 刷怪坐标 / 玩家经验曲线 / 成交行情 4 类仍服务端私有，保留自拟。玩家经验曲线 `progress.ts` 自拟公式未改（无官方表），如实标注。
- 单人闭环**由虚拟客户端探针验证，未单开 ADB**（遵循 m02589 纪律，真机仅在联机里程碑 `--keep` 门禁申请）；M2 契约里「单开 ADB 跑完整单人循环 + logcat 无 `[PAT]dispatch` 异常」一项**留待真机 --keep 时补验**，本轮不伪称已做。（第 64 轮 --keep 已部署、设备停在 loginTest 登录界面；此项单开 ADB 完整单人循环仍留待用户人工双开验收时补验，见 `docs/multiplayer-m3.md` 第 8 节。）
- M2 未做多人 AOI / 社交 / PvP（M3）、未切热更 727/1064（M4）、`16/19/21/27` 与 `181/183` 仍按硬限制如实标注不实现。

## 9. 复现命令

```bash
python3 tools/fit-config.py --check-only                    # 校验拟合，不写文件
python3 tools/fit-config.py                                 # 写 5 个 json + tools/fit-report.json
python3 tools/fit-config.py --out /workspace/.tmp/m2/fit2  # 幂等两连跑对比
python3 -m py_compile tools/fit-config.py
PORT=9100 TRAFFIC_LOG=/workspace/.tmp/m2/regress-traffic.jsonl node server/src/index.ts &
node tools/probe-single-loop.mjs                            # 11/11 PASS single-loop
TALENT_STRICT=1 bash tools/regress.sh                       # 39/0
node tools/coverage.mjs                                     # 145 / 118/303
```
