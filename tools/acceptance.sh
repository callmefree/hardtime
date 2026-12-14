#!/usr/bin/env bash
# 全量验收（联机 + 协议 + 覆盖度门禁），一条命令复跑第 75/76 轮以来的全套。
#
# 前置（两个服务都要在跑）：
#   HOT 服：PORT=9100 PROTO_DIR=hot PROTO_DROP_AUDIT=1 WORLD_FILE=server/data/world.json \
#          ALLOW_TICKETLESS_LOGIN=1 SYSOPEN_BYPASS=1 TRAFFIC_LOG=/workspace/.tmp/<dir>/hot-traffic.jsonl
#          （186 个探针直接发 C2S_1、不带票据；隔离实例用测试开关放行。线上 compose 显式 0，
#            见 docker/docker-compose.yml 与 docs/login-account.md §2.3。）
#   OLD 服：PORT=19100（默认表）WORLD_FILE=<独立副本> SYSOPEN_BYPASS=1 TRAFFIC_LOG=/workspace/.tmp/<dir>/old-traffic.jsonl
#   ！TRAFFIC_LOG 必须指到 /workspace/.tmp/ 下：captures/*.jsonl 是覆盖率门禁的抓包夹具，
#    探针流量一旦写进去，CAPTURED_C2S_HANDLED 会因我们自己的探针帧假红（第 220 轮实测）。
#   ！两个服必须**新起**：跑过单点探针的老进程内存态会漂移（活动轮次、新手进度、自选卡），
#    activities/xinshou/fate 会假红（第 224 轮实测，重启后同一 world.json 全绿）。
#   ！WORLD_FILE 指新路径时先 cp server/data/world.json <路径>（186 个探针启动即读它找 test1/test2；
#    服务端 r301 起会在缺文件时落初始世界，但那只有空 players，探针会报 missing test1）：
#    cp server/data/world.json $LOGDIR/world-hot.json && cp server/data/world.json $LOGDIR/world-old.json
# 用法：
#   bash tools/acceptance.sh                 # 默认 HOT=9100 OLD=19100
#   HOT_PORT=9200 OLD_PORT=19200 bash tools/acceptance.sh
# 退出码：0 = 全绿（打印 ACCEPTANCE_ALL_GREEN），1 = 有失败项。
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

HOT_PORT="${HOT_PORT:-9100}"
OLD_PORT="${OLD_PORT:-19100}"
LOG_DIR="${LOG_DIR:-/workspace/.tmp/acceptance-$(date +%Y%m%d-%H%M%S)}"
mkdir -p "$LOG_DIR" || exit 1

# 存档路径必须与服务端实际使用的一致，否则所有「落盘断言」都读旧文件里假红/假绿
# （第 234 轮实测：HOT 服跑 /workspace/.tmp/<dir>/world.json 副本，探针却读 server/data/world.json，
#  bank / wallet_attrs / friend_apply 因此红了三项，而数据其实是对的）。
# 默认按端口反查服务进程的 /proc/<pid>/environ（容器里没有 ss/netstat，ps 的 comm 是 MainThread）。
detect_world_of() {
  local want="$1" pid
  for pid in $(pgrep -f 'server/src/index.ts' 2>/dev/null); do
    [ -r "/proc/$pid/environ" ] || continue
    local envport envworld
    envport=$(tr '\0' '\n' < "/proc/$pid/environ" | sed -n 's/^PORT=//p')
    [ "${envport:-9100}" = "$want" ] || continue
    envworld=$(tr '\0' '\n' < "/proc/$pid/environ" | sed -n 's/^WORLD_FILE=//p')
    [ -n "$envworld" ] && { printf '%s' "$envworld"; return 0; }
  done
  return 1
}
if [ -z "${WORLD_FILE:-}" ]; then
  if WORLD_FILE=$(detect_world_of "$HOT_PORT"); then
    echo "WORLD_FILE 自动取自 :$HOT_PORT 服务进程 -> $WORLD_FILE"
  else
    WORLD_FILE=server/data/world.json
    echo "WARN 未能在 :$HOT_PORT 上反查到服务进程的 WORLD_FILE，回退 $WORLD_FILE（落盘断言可能因读错文件假红）"
  fi
fi
export WORLD_FILE
export WORLD="$WORLD_FILE"

pass=0; fail=0; failed=""
run() {
  local name="$1"; shift
  local t0=$(date +%s)
  if "$@" >"$LOG_DIR/$name.log" 2>&1; then
    echo "OK   $name ($(($(date +%s)-t0))s)"; pass=$((pass+1))
  else
    echo "FAIL $name ($(($(date +%s)-t0))s)  log=$LOG_DIR/$name.log"; fail=$((fail+1)); failed="$failed $name"
  fi
}

# 0) 离线门禁：覆盖度棘轮 / 协议差分合规（不需要服务）
run coverage_gate      node tools/check-coverage-hot.mjs
run proto_compat_full  node tools/check-proto-compat-full.mjs
# r316 Stage 0.5：S2C_721 组队副本状态与官服录包的逐字段对拍（离线，读 captures/official/*/frames.jsonl）。
# 721 是配表投影（四样本载荷逐字节相同）⇒ 配表被改动或驱动源被改回 fubenIds()，真机团本页签会重新抛 TypeError，
# 先把红打在这里，不用等真机。
run teamfuben721      node --experimental-strip-types tools/check-teamfuben721.mjs
# r322 Stage 0：组队副本 intValue2 解锁口径（D1+D8）。单元 17 项（三项判据逐条 / 低号全 0 / 无 MapConfig 行跳过等级项）
# + 隔离服 e2e 7 项（721 与逐行 722 同值覆写、达标号才 1）。止损点：解锁判断被改回「配置存在即报错」会当场红。
run teamfuben_unlock  bash tools/run-teamfuben-unlock-e2e.sh
# r322 Stage 1：铁匠铺养成闭环（53/54/58/59/61/68）。内含 strengthen 42 项 + decompose 25 项离线单元，
# 再跑隔离服 e2e 27 项（连升/满级拦截/16 部位逐级真扣费/equipUse 落库且护甲按页/分解守卫+delList/预览真值）。
# 独立 9353 端口与独立 world 副本 ⇒ 不污染 186 项基线存档。
run forge_unit        bash tools/run-forge-unit-e2e.sh
# r322 Stage 2：技能升级（182→193）与职业天赋（190/191/192 + S2C_4 tag14/15 + 20013）。
# 单元 25 项（点数曲线/六类加点拒绝/重置计费与归零/vTalents 形状/SkillData 计费）+ 隔离服 e2e 16 项
# （含「杀端重登后 tag15 仍在」——发空 vTalents 会让重登丢天赋，这条就是防它回退）。
run talent            bash tools/run-talent-e2e.sh
# r316 Stage 1：野外收益口径（离线部分）。expGain 必须与玩家/怪等级**无关**（旧公式 lv16 打 lv9 怪只发 6，
# 官服恒 13）；drops.json 全表 money 必须恒 1/杀；掉落池与 MonsterData.lootId 的每个 id 必须存在于
# ItemData∪EquipsData（这条同时是 Stage 2 的硬约束）；S2C_406 必须与击杀结算用同一份 gain/roll.money（静态）。
run killreward_unit   node --experimental-strip-types tools/check-killreward.mjs --unit
# r316 Stage 1：配置层漂移门禁。server/data/ 整体在 .gitignore 里（只入工具+基线+报告），所以
# 「只改磁盘、不改基线」的手改会在换机/回滚后消失。这里断言磁盘上的 5 个 json == 由 tracked 基线
# tools/config-fit-baseline.json 跑出来的结果（逐字节）。改值请改基线再跑 tools/fit-config.py。
run configfit         python3 tools/fit-config.py --verify
# r316 Stage 2：掉落池官服标定 + 装备实例 + 藏品卡联动（离线部分）。Mb1003001/Mb1003025 逐 tempId
# 实测池（期望件数 0.28~0.42 / count 恒 1 / ⊆ 官服 20 件族）、monster_* tier 外推池带自己的 lootId
# 卡尾缀、default 收敛 0.35×[1,1]、MC 12 万杀带宽、装备实例掷属性（六槽位官服校准 zhanli 公式）。
run droploot_unit     node --experimental-strip-types tools/check-droploot.mjs --unit
# r317 S0/S1：装备实例属性 → 战斗聚合（防御）。**攻击侧刻意不接**（拍板 D1=B）：基础攻击 55 是本地拟合值，
# 直接叠加官服实例攻击（法杖 53~80）会把 lv16 面板从 66~77 推到 108~135（官服 58~90，+64%），
# 四技能 hurt 中位门禁全破。本门禁把「攻击 66~77 不许动」机械钉死，同时钉住防御接入（实例 defenseVal）、
# 老档零迁移、以及 4088 行 random=1 装备表 mainAttr 全空这一配置事实。
run equipstat_unit    node --experimental-strip-types tools/check-equipstat.mjs --unit
# r317 S1 端到端（隔离端口 9347）：往 world 副本注入「带 random 的实例 + 老档形状装备」，真穿真脱 ——
#   S2C_10 必须带 itemLv/zhanli/mainAttr/specificAttr/appAttr（改前取表值 ⇒ lv9 实例被刷成「Lv.1/战力 0/无属性」），
#   且 S2C_11 的下发护甲必须**恰好 +41 / 精确回落**并与落盘重算值一致。
run equipstat_e2e     bash tools/run-equipstat-e2e.sh
# r292 官服对拍门禁（探针语境）：官服抓包规则（server/data/official-rules.json）离线不变式检查。
# 只校验结构不变式（111 startSing 值域 / actors 比例 / 13 单点帧），缺号仅 WARN；
# 四态分布与 SUCCESS hurt 区间是「回放语境」判据，探针流量（lv1 裸号 hurt=9）不判（r301 红线 10 拆分），
# 只打 OBSERVE 行。
PARITY_IN=$(ls -t /workspace/.tmp/acc-*/hot-traffic.jsonl 2>/dev/null | head -1)
run official_parity    node tools/check-official-parity.mjs --in ${PARITY_IN:-/dev/null}
# r301 官服保真回放门禁（回放语境常驻入口）：隔离端口 9320 起服 → 官服 20261124-s1 行 1..3000 的 C2S
# 时间轴灌入（身份重映射 + 官服起始位/等级/8 件装备实例复原）→ 同号不变式对官服锚点判定。
# 判据：actors ≥0.75（官服 0.892）/ 四态分布 ±8pp / SUCCESS hurt 中位 [100,500] / 13 单点帧 / 111 startSing 值域。
# 与上面 official_parity 是两套语境：探针流量判不了四态/hurt，回放流量才同构。
run official_replay    bash tools/run-official-replay-e2e.sh
# r318 Stage 1：1902 托管窗（行 48163..52000）此前**只能手抄**三条 --hosting* 参数手跑，所以从未进过常驻门禁。
# 现在参数来自 tools/official-replay-profiles.json 单一真源，脚本自己开服务端 GM 钩子（REPLAY_HOSTING_SEED=1）
# 并发 C2S_403 设定 + C2S_402{it:0} 开托管。托管底座（403/402/GM tuoguanSeed/406/407 分母）一旦坏，
# 或有人把文档里的参数抄回旧值（age=158905 之类），先红在这里。隔离端口 9323，自建 world 副本。
run official_replay_1902 env REPLAY_PROFILE=1902 bash tools/run-official-replay-e2e.sh
# r318 Stage 1：四样本「回放行窗口 ↔ 连接段」完整性（纯离线，读 captures/official/*/frames.jsonl）。
# 四个官方样本都是多次录制拼接（1902 有 13 处时间戳整体回退、relogin 同一行窗口横跨 11 条连接），
# 行窗口一旦跨段，回放就是把两条不同连接的帧灌进一个会话 —— 钉位/怪物态/回包顺序全对不上。
# 断言：窗口内每行都能归段；single 样本必须单段；multi 样本（relogin）段数必须等于冻结值。
run official_segment  node tools/check-official-segment.mjs
# r315 托管三态门禁（隔离端口 9331 + 秒级 cap）：`S2C_404` 0/1/2 状态机端到端
#（0→1→2、enterRole+delay 主动推、去重、上限自动停、离线到期、402{it:0} 覆盖回 1）。
# 起自己的服并把 cap 压到 12s，所以不能并进上面那两个共享服。
run tuoguan404_e2e    bash tools/run-tuoguan404-e2e.sh
# r316 Stage 1 端到端（隔离端口 9332）：真杀两只 Mb1003001 —— lv1 得 12（旧公式 18）、lv20 托管态得 12
#（旧公式 3），绑金恒 1，且 S2C_406 文案/407 统计块与 111/18 同源。会改号的等级与装备，
# 共享 HOT 服上还有 35 个探针复用同一个号，所以必须自己起服（理由同 tuoguan404）。
run killreward_e2e    bash tools/run-killreward-e2e.sh
# r316 Stage 2：掉落链路 e2e（隔离端口 9338）：真杀 Mb1003001 → S2C_18 ⊆ 官服 20 件族 → 拾取
# S2C_10 装备实例（itemLv=怪lv / main / specific×2 / app / zhanli / 28 键无缺字段 / 不堆叠）
# → 406 收益串同源；藏品卡拾取 → S2C_90 数量增量。
run droploot_e2e      bash tools/run-droploot-e2e.sh
# r315 收尾门禁（隔离端口 9341）：托管状态切换点「必须真落盘」。用 SIGKILL（不给 SIGTERM 的
# flushSync 机会）打在切换点后 120ms，再重启重登读 404 ⇒ 0→1 / 1→2(手动·上限·离线到期)
# 四个节点都要活下来；同时静态钉住「战报路径不含 save/flush」（每杀不强刷盘）。
run tuoguanpersist    node tools/check-tuoguanpersist.mjs
# 交付链门禁（第 258 轮）：官方热更基线 size/md5、补丁 spec 锚点、bundle 上游锚点、交付脚本齐备、
# 参数化未回退。只读已入库基线，不碰设备也不碰 input/ ⇒ 基线一升级/锚点一漂移，先红在这里，
# 不用等人手动跑到构建腿才发现（此前 build.sh / repack.py / rd-build-bundle.mjs 的锚点断言没有任何门禁覆盖）。
run delivery          node tools/check-delivery.mjs
# 第 269 轮：任务条件解析（TaskData 1005 行的 goalOf 分类 + kill-filter 选怪约束 + state 进度夹取）
run task_conditions   node tools/check-task-conditions.mjs
# r315：托管三态纯逻辑（上限口径 / 脏档归一化 / 离线到期 / 404 载荷 / logtj per-minute）
run tuoguanstate_unit node tools/check-tuoguanstate.mjs
# r317 D6：407 速率的**数值**门禁（compare-official 只比字段路径集合、不比数值，「零差异」证明不了速率对）。
# 官服 1902 首帧锚 moneyRate=39 / expRate=274；旧夹具 age=158905 在 per-minute 下必须塌成 0/4；
# state=2 用 endMs 冻结；0 秒兜底不出 NaN。文档里的托管参数被抄回旧值会先红在这里。
run tuoguan407_unit   node --experimental-strip-types tools/check-tuoguan407.mjs --unit
# r317 D6：r316 Stage 3 的 699/941/主界面三套成果此前**没有任何常驻门禁**（只有一次性脚本 + 真机人工复核）。
# 这三条都是自包含离线 unit，不依赖外部 v115 提取目录（`sync-huanhua-tables.py --verify` 依赖
# /workspace/.tmp/v115-tables，换机/清 tmp 后必红，故不挂）。
run qshuanhua_unit    node --experimental-strip-types tools/check-qshuanhua.mjs --unit
run hjx_unit          node --experimental-strip-types tools/check-hjx.mjs --unit
run mainmanager_unit  node --experimental-strip-types tools/check-mainmanager.mjs --unit
# r319 方案 2：外观 6 主表 + 2 子表 v115 同步与解锁道具存在性（自包含离线 unit，不依赖 .tmp）
run waiguan_unit      node --experimental-strip-types tools/check-waiguan.mjs --unit
# 夹具污染守卫：captures/ 里有 2 小时内被改写的 *.jsonl，说明有服务把 TRAFFIC_LOG 落在夹具目录，
# coverage_gate 的 CAPTURED_C2S_HANDLED 可能因此假红（第 220 轮实测）。只告警，不改变退出码。
if [ -n "$(find captures -maxdepth 1 -name '*.jsonl' -newermt '-2 hours' -print -quit 2>/dev/null)" ]; then
  echo "WARN captures/ 有近期改写的抓包文件——起服请设 TRAFFIC_LOG=/workspace/.tmp/<dir>/traffic.jsonl"
fi

# 1) 联机系统（打 HOT 服）
export TABLE=hot PORT="$HOT_PORT"
run arena_pvp         node tools/check-arena-pvp.mjs
run arena_rank        node tools/check-arena-rank.mjs
# 第 229 轮：967 CombatLogList（跨服 965）与本服 637（635 预推）逐帧载荷
run combatlog_unit    node tools/check-combatlog.mjs --unit
run combatlog_e2e     node tools/check-combatlog.mjs
# addEvent 回显层回归（62 真互换 / 402 只回 1|0 / 498 500 642 748 回显），第 219 轮注册
run s2c_addevent      env S2C_ADDEVENT_STRICT=1 node tools/probe-s2c-addevent.mjs
run friend            node tools/probe-friend.mjs
# 第 224 轮：申请台账落盘（world.json）+ 375 批量语义 + HOT 377 friendShenhelist
run friend_apply      node tools/check-friend-apply.mjs
# code=0 且载荷 0 字节（客户端 body=null）的静态守门，第 222 轮注册：字面量白名单只剩 169/55
run empty_payload     node tools/check-empty-payload.mjs
run negcode_empty     node tools/check-negcode-empty.mjs
run activities        node tools/check-activities.mjs
run herojiyuan        node tools/check-herojiyuan.mjs
run fate              node tools/check-fate.mjs
run tuanben           node tools/check-tuanben.mjs
run tbc               node tools/check-tbc.mjs
run smbz              node tools/check-smbz.mjs
run magicbox          node tools/check-magicbox.mjs
run mt                node tools/check-mt.mjs
run mt_favor          node tools/check-mt-favor.mjs
run labourday         node tools/check-labourday.mjs
run xinshou           node tools/check-xinshou.mjs
run halfyear          node tools/check-halfyear.mjs
run guild_mine        node tools/check-guildmine.mjs
run fuwen             node tools/check-fuwen.mjs
run kaorou            node tools/check-kaorou.mjs
run rank              node tools/check-rank.mjs
run worldboss         node tools/check-worldboss.mjs
# 第 211 轮：933 职业战令开启通知（客户端 SysOpenManager 依赖它才显示 so_zhiyezhanling）
run careerleichong    node tools/check-careerleichong.mjs
run battlefront       node tools/check-battlefront.mjs
run bfscene           node tools/check-bfscene.mjs
run hjzc              node tools/check-hjzc.mjs
run partner           node tools/check-partner.mjs
run auction_sync      node tools/check-auction-sync.mjs
run bank              node tools/check-bank.mjs
run chat_integrated   node tools/check-chat-integrated.mjs
run chat_routing      node tools/check-chat-routing.mjs
run copy_scene        node tools/check-copy-scene.mjs
run fuben_room        node tools/check-fuben-room.mjs
run guild_long        node tools/check-guild-long.mjs
run guild_sync        node tools/check-guild-sync.mjs
run guild_war         node tools/check-guild-war.mjs
run guild_boss        node tools/check-guildboss.mjs
run act_fuben         node tools/check-actfuben.mjs
run tbcgate           node tools/check-tbcgate.mjs
# 第 260 轮：主线剧情战斗（S2C_3.lookPlot + jq1001 剧本 BOSS + 1395 血线对白 + 1392/1393 收尾）
run plot1395          node tools/check-plot1395.mjs
# 第 261 轮：TBC 阵亡复活面板（活动图 1501/1502、世界 Boss 图 1791/1792；两种面板与 953 互斥）
run tbcrelive         node tools/check-tbcrelive.mjs
# 第 262 轮：弹珠 1852/1853（抽奖/累计档；1851 从静态桩换真台账，S2C_44 发奖逐条配对）
run tantan            node tools/check-tantan.mjs
run yuanjing          node tools/check-yuanjing.mjs
run gift3             node tools/check-gift3.mjs
run mota              node tools/check-mota.mjs
run player_menu       node tools/check-player-menu.mjs
run room_sync         node tools/check-room-sync.mjs
run team_fuben        node tools/check-team-fuben.mjs
run scene_instance    node tools/check-scene-instance.mjs
# r320 Stage 3：双 WS 同场景联机战斗（共享怪 / 111 扇出 / 18 掉落可见 / 原子拾取）
run coop_combat       node tools/check-coop-combat.mjs
run coop_drop         node tools/check-coop-drop.mjs
# r321 Stage 1/2：组队准备→统一切图→断线重连/房态生命周期；副本/大秘境/团本共斗→全员独立结算→防重刷/防卡死
run coop_room         node tools/check-coop-room.mjs
run coop_fuben        node tools/check-coop-fuben.mjs
run coop_combat_unit  node tools/check-coop-combat.mjs --unit
run coop_drop_unit    node tools/check-coop-drop.mjs --unit
run coop_room_unit    node tools/check-coop-room.mjs --unit
run coop_fuben_unit   node tools/check-coop-fuben.mjs --unit
run m4_tail           node tools/check-m4-tail-adapter.mjs
run talent_echo       node tools/check-talent-echo.mjs
run team_fuben_unit   node tools/check-team-fuben.mjs --unit
run guild_war_unit    node tools/check-guild-war.mjs --unit
run mota_unit         node tools/check-mota.mjs --unit
run fuben_room_unit   node tools/check-fuben-room.mjs --unit
run copy_scene_unit   node tools/check-copy-scene.mjs --unit
run guild_long_unit   node tools/check-guild-long.mjs --unit
run activities_unit   node tools/check-activities.mjs --unit
run herojiyuan_unit   node tools/check-herojiyuan.mjs --unit
run herojiyuan_e2e    bash tools/run-herojiyuan-e2e.sh
run fate_unit         node tools/check-fate.mjs --unit
run tuanben_unit      node tools/check-tuanben.mjs --unit
run tbc_unit          node tools/check-tbc.mjs --unit
run smbz_unit         node tools/check-smbz.mjs --unit
run magicbox_unit     node tools/check-magicbox.mjs --unit
# 第 226 轮：1304 清腐化（真扣 EquipsStageData.jinghua + 删 ItemRecord.fuhua，拒绝路径零副作用）
run magicbox1304_unit node tools/check-magicbox-1304-unit.mjs
run mt_unit           node tools/check-mt.mjs --unit
run mt_favor_unit     node tools/check-mt-favor.mjs --unit
run labourday_unit    node tools/check-labourday.mjs --unit
run xinshou_unit      node tools/check-xinshou.mjs --unit
run halfyear_unit     node tools/check-halfyear.mjs --unit
run guild_mine_unit   node tools/check-guildmine.mjs --unit
run guildboss_unit    node tools/check-guildboss.mjs --unit
run actfuben_unit     node tools/check-actfuben.mjs --unit
run tbcgate_unit      node tools/check-tbcgate.mjs --unit
run plot1395_unit     node tools/check-plot1395.mjs --unit
run tbcrelive_unit    node tools/check-tbcrelive.mjs --unit
run tantan_unit       node tools/check-tantan.mjs --unit
run yuanjing_unit     node tools/check-yuanjing.mjs --unit
run gift3_unit        node tools/check-gift3.mjs --unit
run fuwen_unit        node tools/check-fuwen.mjs --unit
run kaorou_unit       node tools/check-kaorou.mjs --unit
run rank_unit         node tools/check-rank.mjs --unit
run worldboss_unit    node tools/check-worldboss.mjs --unit
run battlefront_unit  node tools/check-battlefront.mjs --unit
run bfscene_unit      node tools/check-bfscene.mjs --unit
run hjzc_unit         node tools/check-hjzc.mjs --unit
run partner_unit      node tools/check-partner.mjs --unit
# 第 190–204 轮新增模块的离线单测（不占端口，纯逻辑/配置真读）
run adlw_unit         node tools/check-adlw.mjs --unit
run fbfree_unit       node tools/check-fbfree.mjs --unit
run shengwang_unit    node tools/check-shengwang.mjs --unit
run zgzl_unit         node tools/check-zgzl.mjs --unit
run zhanqian_unit     node tools/check-zhanqian.mjs --unit
run zqt_unit          node tools/check-zqt.mjs
run mota_notice_unit  node tools/check-mota-notice.mjs
run mota_promote_unit node tools/check-mota-promote.mjs --unit
run mota_prehurt_unit node tools/check-motaprehurt.mjs --unit
run fubenstat_unit    node tools/check-fubenstat.mjs --unit
run redpoint_unit     node tools/check-redpoint.mjs --unit
run aprilfools_unit   node tools/check-aprilfools.mjs --unit
run m1a_unit          node tools/check-m1a.mjs --unit
run gmisc_unit        node tools/check-gmisc.mjs --unit
# 第 208–209 轮新增模块的离线单测
run hytask_unit        node tools/check-hytask.mjs
run hgact_unit         node tools/check-hgact.mjs
# 第 210 轮：宝石系统 1961–1977 离线单测（60 宝石/43 槽/63 部位/4 多彩 + 成本与拒绝分支）
run baoshi_unit        node tools/check-baoshi.mjs
# 第 211 轮：933 职业战令开启通知单测（intValue!=1 才是开启态、无赛季窗口不出倒计时）
run careerleichong_unit node tools/check-careerleichong.mjs --unit
# 第 214 轮：魔盒随机属性加载器（EquipRandomData 解析/权重抽取/实例优先回落）
run equiprandom_unit    node tools/check-equiprandom.mjs
# 第 216 轮：1054 装备合成（HechengData 解析/上限/校验/原子扣费/多摞顺序扣）
run hecheng_unit        node tools/check-hecheng.mjs
# 第 220 轮：461 自动进食道具选择（ShopData type=4 / needLv 判定，离线单测）
run zidongjinshi_unit  node tools/check-zidongjinshi-unit.mjs
# 第 234 轮：601/602 限时礼包载荷不变量（过期条目 leftTime 必须 >0，否则客户端 onSetGiftData 抛
# TypeError 打断 S2C_4 的 doEnterMap ⇒ 世界层空白）。只跑离线单测；e2e 分支会写 claimed 台账，
# 必须用 WORLD_FILE 副本另起服，故意不进门禁。
run timegift_unit      node tools/check-timegift.mjs --unit
# 第 225 轮：存档一致性自愈离线单测（四类问题识别 / 只动 slot 与指针 / 幂等 / 守恒 / 启动两分支）
run savefix_unit        node tools/check-savefix.mjs
# ！E2E 分支会真用一件道具消耗共享存档，门禁里强制只跑离线部分：env 前置必须是命令的一部分。
# 同上，但 e2e 分支要真连服务 + 真用一件道具：复制存档起独立端口（9110），不碰共享 HOT 存档。
run slot_sync_offline env SLOT_SYNC_E2E=0 node tools/check-slot-sync.mjs
run slot_sync_e2e      bash tools/run-slot-sync-e2e.sh
# 第 225 轮：装备穿/脱（C2S_52/C2S_51）格子号回归 —— 复制存档起独立端口（9111）真穿真脱，不碰共享 HOT 存档。
run equip_slot_e2e     bash tools/run-equip-slot-e2e.sh
# 第 226 轮：36 顶号通知（kickSameRole 只发一帧 it=2，且 36 在 21 之前）
run kick36_unit        node tools/check-kick36-unit.mjs
# 第 226 轮：充值族本地模拟充值纯逻辑（476 真扣真发台账 / 幂等窗口 / 477+1611 槽位 / 2131+2132 签到 / 2137+2138 累计）
run recharge_unit      node tools/check-recharge-unit.mjs
run gift2133_unit      node tools/check-gift2133-unit.mjs
# 第 226 轮：真实扣券/发货币/写单/领槽/签到/累计 的端到端回归。
# 自带独立存档 + 9112 端口，不改共享 HOT 服的 world.json（F13 纪律）。
run recharge_e2e       bash tools/run-recharge-e2e.sh
run gift2133_e2e       bash tools/run-gift2133-e2e.sh
# 第 226 轮：1304 清腐化端到端（独立存档 + 9114 端口，带腐化夹具；成功空 ack / 重复与无腐化一律 -1）
run magicbox1304_e2e  bash tools/run-magicbox1304-e2e.sh

# 第 226 轮：货币推送口径（方案 A 一袋双键镜像）+ 跨服 42 守卫
# WORLD 必须跟着服务端实际存档走（$WORLD_FILE 已在文件头按端口反查得到），否则货币基线永远对不上。
run wallet_attrs      env PORT="$HOT_PORT" PROTO_DIR=hot WORLD="$WORLD_FILE" node tools/check-wallet-attrs.mjs
run cross42_guard     node tools/check-cross42-guard.mjs
run chathist_probe    node tools/check-chathist.mjs
run chathist_e2e      bash tools/run-chathist-e2e.sh
run spring_donate_probe node tools/check-spring-donate.mjs
run spring_donate_e2e bash tools/run-spring-donate-e2e.sh
run springreal_unit   node tools/check-springreal.mjs --unit
run springreal_e2e    bash tools/run-springreal-e2e.sh
run sweep_unit        node tools/check-sweep.mjs --unit
run sweep_e2e         bash tools/run-sweep-e2e.sh
run quickbar_unit     node tools/check-quickbar.mjs --unit
run quickbar_e2e      bash tools/run-quickbar-e2e.sh
# 第 232 轮：真机验收可自动 15 项（独立端口 9119 + 独立存档副本，验证 RD 用例本身没退化成常量断言）。
run rd_items_e2e      bash tools/run-rd-items-e2e.sh
# 第 287 轮（Slice 3）：背包/穿脱/邮件领取/商店购买 —— 独立存档副本 + 9113 端口真穿真领真买。
# 为什么不并进 rd_items：rd-items 是「真机可用项清单」，这条是协议级回归（含官方全零样本的 152/154/222）。
run s3_items_e2e      bash tools/run-s3-items-e2e.sh
# 第 288 轮（Slice 4）：任务接取/进度/提交/发奖/升级 —— 独立存档副本 + 9114 端口。
# r368 Batch 18Q 起口径改为「官服 001」：新手开场首环登录后保持可接态（不自动推 S2C_421），
# 由 C2S_421 接取后再走 422/423；首环之后的主线链仍由服务端自动续接（这条门禁两条都锁）。
run s4_task_e2e       bash tools/run-s4-task-e2e.sh
run daily_task_e2e    bash tools/run-daily-task-e2e.sh
# r318 Stage 2a：帮派捐献（C2S_239）改读 Familydonateitem 后的**纯逻辑**门禁（离线，不起服）。
# 钉住：表值 500/50/100/10 与 50/250/500/8、每日次数上限（第 11 次必拒且不扣钱）、跨日重置、
# 老档缺 donateDay/donate 的向后兼容、FamilyConstData.maxMoney 夹上限、以及 TH008 的 'donate' 事件键映射。
run guilddonate_unit  node --experimental-strip-types tools/check-guilddonate.mjs --unit
# 第 234 轮：rd-check 判据反例夹具集（21 组合成证据，断言每条硬判据都能被反例证伪）。
run rd_revcheck       bash tools/realdevice/rd-revcheck.sh
# 第 235 轮：SPAWN 必须按登录连接标签统计（裸全文件计数会把旧连接的 SPAWN 算进本次登录 ⇒ 假绿）。
run rd_tagtest        bash tools/realdevice/rd-tagtest.sh
# 第 236 轮：世界层判据自检（结构/模板两分支各自独立可证伪 + 真机正负样本 + 模糊/噪声分离实验）。
# 单列一项而不是塞进 rd_revcheck：自检不依赖任何设备证据，坏了要能一眼看出是判据本身失效。
run rd_worldjudge     node tools/realdevice/rd-worldjudge.mjs --selftest
# 第 237 轮：钉机位工具自检。RD-3A.10 的模板判据只对参考图机位成立，存档漂到 (52,27)
# 就会把渲染好的主城判成 EMPTY（实测 corr 0.0885 vs 钉机位后 0.9974）。工具自己改错角色
# 或把坐标写成字符串，真机只会报「世界层空白」，看不出是工具问题 ⇒ 单列一项。
run rd_pinpos         node tools/realdevice/rd-pinpos.mjs --selftest
# 端到端探针 tools/check-zidongjinshi.mjs 依赖 WORLD_FILE 独立副本（落盘断言），按需起服后单独跑，不进全量套件。

# 2) 双表对比（HOT + OLD 都要在）
export HOT_PORT OLD_PORT
# r357 Batch 15A：relay_chain 的默认 URL 是**真机** ws://192.168.1.36:9100（该探针原本只为真机取证写），
# 串行版此前不导出 RELAY_URL ⇒ 全套验收会去连线上机器，线上没 test1/test2 时假红（本批实测 188/189，
# 唯一红项即 relay_chain，且日志里 WS_OPEN 打的是 192.168.1.36）。分片版一直有这行导出，两版口径应一致。
export RELAY_URL="${RELAY_URL:-ws://127.0.0.1:$HOT_PORT}"
run hot_client        node tools/check-hot-client.mjs
run hot_table         node tools/check-hot-table.mjs
run hot_login_extend  node tools/check-hot-login-extend.mjs
run proto_compat      node tools/check-proto-compat.mjs

# 3) 取证自检（读 captures/）
run relay_chain       node tools/check-relay-chain.mjs
run arena_evidence    node tools/check-arena-pvp-evidence.mjs
run chat_evidence     node tools/check-chat-integrated-evidence.mjs
run guild_evidence    node tools/check-guild-evidence.mjs
run versioninfo_ev    node tools/check-versioninfo-evidence.mjs

echo "SUMMARY pass=$pass fail=$fail failed:$failed  logs=$LOG_DIR"
if [ "$fail" -eq 0 ]; then echo ACCEPTANCE_ALL_GREEN; exit 0; fi
echo ACCEPTANCE_RED; exit 1
