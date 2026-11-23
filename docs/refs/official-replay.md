# 官服真值录制与对拍（方案 A/B/C）

本文件记录 r272 建立的三件事：把客户端表里的官方刷怪点接进服务端（A）、用只读录制包抓官服行为帧（B）、拿官服真值建对拍门禁（C）。

## 0. 数据纪律（用户 m07882 定）

- captures/*.jsonl 里**全部是我们自己服产出的流量**（700 文件 / 4.8GB / 331 万帧），只能用来校验 proto 形状，**禁止当官服参考**。
- 官服真值只放 captures/official/<phase>-<timestamp>/frames.jsonl，由 tools/realdevice/rec-official.mjs 落盘。
- 录制前先备份可玩私服：backups/private-playable-20261123/{yxmxt-clean-aligned-signed.apk, world-rdserve.json}。

## 1. 方案 A：官方点位库

- 数据源（客户端表，反引号分隔、第 3 行起数据）：TuiJianGuaJiData.txt 1066 + TuijianGuajiMonster.txt 60 + TuijianGuajiMonsterBuLuo.txt 60 + TbcTuijianGuajiMonster.txt 19 = **1205 点 / 112 图**。
- 生成：node tools/gen-points.mjs（--check 校验同步）→ server/data/official-points.json，形如 {maps:{m1001:[{tId:'Mb1001001',x:17,y:26,src:'TuiJianGuaJiData:100101'}]}}。
- 接线（server/src/index.ts）：
  - OFFICIAL_POINTS 在 SPAWNS 之后加载（失败降级空对象），重生间隔 OFFICIAL_RESPAWN_SEC（默认 60，录制后按官服实测校准）；
  - aoiEnabledFor(mapId) 首行：有点位库的图直接 return false（退役「围绕玩家凭空刷」的临时补丁）；
  - spawnForMap：野外图（非副本/活动/剧情/公会龙/魔塔）有点位则 pts = op.map(...)，日志 OFFICIAL POINTS <map> n=<n> respawn=<sec>。
- 冒烟实测（m1001）：SPAWN m1001 6 monsters，S2C_17 下发 Mb1001001@17,26 / Mb1001002@14,9 / Mb1001003@27,9 / Mb1001004@40,10 / Mb1001005@52,7 / Mb1001006@82,33，与表值一致；原先是 3 只自拟怪 @(106,17)(102,19)(104,20)。

## 2. 方案 B：只读录制包（不重打包）

- 原则：**用原始官方签名**（input/yxmxt-base.apk，md5 c5f7e7d8f97cd21287634149007aa3bf）安装，靠官方热更落到 1.0.482，然后用 root 把「只加日志」的 index.js 推进 /data/data/com.yxmxt.hardtime.tt/files/update_res/assets/script/index.js，同步改 manifest 的 md5/size 防回滚。逻辑与发包零改动。
- 补丁器 tools/rec-patch.py：四处唯一命中锚点（constructor(){this._socket=null,...}、connect(t,e){if(this._socket){、onMessage(t){this.onMsgCallBack&&this.onMsgCallBack(t.data)}、send(t){this.isConnect()&&this._socket.send(t)}），注入 globalThis.__REC，每帧打 [REC]<S2C|C2S> <seq> <ms> <len> <i/n> <hex>（每块 600 B，避开 logcat 4 KB 上限）。--manifest 改 md5/size，--check 只查状态。
- 设备侧 tools/realdevice/rd-rec-setup.sh：等热更落盘 → dr_pull（tools/deliver/device-rw.sh 的 adbd-root/su/run-as 三级提权）→ 打补丁 → node --check → 改 manifest → dr_push 回写（chown app uid + chmod 600）→ 校验 md5 → REC_SETUP_OK。--verify-only 只查。
- 主机侧 tools/realdevice/rec-official.mjs：adb logcat -v raw -s Cocos:V 流式汇聚，按 seq 重组分块，写 frames.jsonl（{t,ms,dir,seq,len,hex}）+ stats.json（frames/s2c/c2s/bytes/gaps/badLines/conns），2 s 落盘、10 s 打计数，logcat 断开 2 s 自动重连。
- 一键切换 tools/realdevice/rd-mode.sh status|official|rec|private [--serve]：status 查包与设备侧 index.js md5；official 装官方包；rec 再打录制补丁；private 卸包→装私服包→还原试玩存档（可顺带起服）。

## 3. 方案 C：对拍门禁

- tools/analyze-official.mjs --in <frames.jsonl> [--table hot] [--out r.json]：消息直方图 + S2C_111（startSing/castingTime/dir/selfPos/skillId）+ S2C_13（points 长度/moveSpeed）+ S2C_17（怪物种）分布。
- tools/gen-official-rules.mjs --dir captures/official --out server/data/official-rules.json：把官服分布抽成规则（允许值集合、actors 下限、selfPos 比例、怪物种白名单）。
- tools/check-official-replay.mjs --rules <rules> --in <我方 traffic.jsonl> [--table hot] [--strict]：逐条比对，输出 OFFICIAL_REPLAY_GREEN|WARN|FAIL（FAIL 退出码 1，可进门禁）。
- 自测证据：拿旧假流量当「官服」抽规则后，检查当前新服流量 → FAIL s2c111 startSing outside official set: -1（正是 r271 修掉的 startSing 缺省 0 问题，说明门禁能抓住这类回归）。

## 4. 待办（录制后）

1. 用官服真值校准 OFFICIAL_RESPAWN_SEC（当前 60 是设计值，非官服实测）与仇恨/索敌半径。
2. 核对官服战斗动作帧字段（startSing/castingTime/dir/selfPos）与我们 r271 的实现是否一致。
3. 掉落 / 任务 / 副本结算流程逐条对拍。
4. 把 check-official-replay.mjs 接进 tools/acceptance.sh（官服语料存在时才跑）。
