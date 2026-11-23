# 官服流量录制（1.0.486 真机）

> 目的：把官方客户端的真实收发帧录下来，作为服务端「官方行为」的对照基线。
> 客户端 **1.0.486**（versionCode 115，packageUrl `https://bsy2.highgame.com.cn/azeroth/11171834/`）。
> 录制不改 APK、不重签名：只热更 `update_res/assets/script/index.js` 加日志。

## 1. 设备与前置

| 项 | 值 |
| --- | --- |
| 模拟器 | MuMu `192.168.1.223:5555`（Android 15，`wm size` 720x1280，abi x86_64 + houdini，`adb root` 有效 uid=0） |
| 包名 | `com.yxmxt.hardtime.tt`，app uid:gid = **10054:10054**（u0_a54） |
| 官服登录 | 正常（账号「玛丽安德森」Lv.16，曙光森林 `(2,2,72)`，socket 42.192.41.100:9011/9012） |
| logcat 缓冲 | `adb -s 192.168.1.223:5555 logcat -G 64M`（默认 256 KiB 会把千兆级登录帧挤掉） |

## 2. 打点方式（tools/rec-patch.py）

四个锚点在 1.0.486 脚本里**各命中 1 次**，补丁只加日志、不改逻辑：

| 锚点 | 原文 | 作用 |
| --- | --- | --- |
| CTOR | `constructor(){this._socket=null,this._url="",this._callBack=null,this.onMsgCallBack=null}` | 初始化 `globalThis.__REC` 计数器 |
| CONN | `connect(t,e){if(this._socket){` | 记录 `[REC]CONN <url> <ms>` |
| ONMSG | `onMessage(t){this.onMsgCallBack&&this.onMsgCallBack(t.data)}` | 收包打点 `[REC]S2C ...` |
| SEND | `send(t){this.isConnect()&&this._socket.send(t)}` | 发包打点 `[REC]C2S ...` |

```bash
# 1) 打补丁（产物 +676 B，md5 37340a0dd9280f98d388d5fcd56def6b）
python3 tools/rec-patch.py --in backups/official-full-20261123/files/update_res/assets/script/index.js --out /workspace/.tmp/r274/index-rec.js
# 2) 改 manifest 里的 md5/size（json 会重排成 compact：416,139 -> 289,404 B）
python3 tools/rec-patch.py --manifest <orig project.manifest> --md5 37340a0dd9280f98d388d5fcd56def6b --size 9959398 --path assets/script/index.js
# 3) 设备原地替换（cat 重定向保 inode/SELinux，不能 cp）
adb shell "cat /sdcard/tmp/index-rec.js > /data/data/com.yxmxt.hardtime.tt/files/update_res/assets/script/index.js"
adb shell "chown 10054:10054 /data/data/.../index.js; chmod 600 /data/data/.../index.js"
```

回滚：`/sdcard/tmp/recrestore/index.js.orig` + `project.manifest.orig`（打点前原文件）。
日志行格式：`[REC]S2C|C2S <seq> <ms> <len> <chunk>/<total> <hex>`。

## 3. 帧头（client-hot/SocketManager.ts onMessage）

同一条 socket 上存在**两种帧头**，必须都认：

| 形态 | 布局 | 出现场合 |
| --- | --- | --- |
| 14 B | `[int32 s][u16 type][u16 msgId][u16 uuid][int32 code]` + payload，`s = 10 + payload_len` | `sendPbMsg` 主链路（绝大多数） |
| 8 B | `[u16 s][u16 type][u16 msgId][u16 uuid]` + payload，`s = 6 + payload_len` | `sendSocketMsg`（心跳/短控制包） |

`type == 3` 才是 protobuf 业务帧（其它值是心跳/控制）。`msgId` 是 **uint16**，实测取值 1..2193。

## 4. 工具链

| 工具 | 作用 |
| --- | --- |
| `tools/realdevice/rec-official.mjs` | 宿主机侧采集：stream `adb logcat -s Cocos:V`，按 seq 重组 chunk，写 `<out>/frames.jsonl` + `stats.json` |
| `tools/rec-decode.mjs` | 拆帧头 → `{msgId,name,code,hex=payload}`，用 proto 表试解码并统计（`--stats`） |
| `tools/analyze-official.mjs` | 行为分析：S2C_111 的 startSing/dir/skillId、S2C_13 点数、S2C_17 怪物分布；**现在直接吃原始帧**（自带拆头） |
| `tools/compare-traffic.mjs` | 官服 vs 自服 对拍：只在单侧出现的消息号、共享消息号的字段出现差异、字段取值集合差异 |

```bash
# 录制（后台常驻）
node tools/realdevice/rec-official.mjs --out captures/official/<run> --serial 192.168.1.223:5555 --adb /workspace/.tmp-adb/platform-tools/adb
# 解码 + 行为分析
node tools/analyze-official.mjs --in captures/official/<run>/frames.jsonl --out /workspace/.tmp/rep.json
# 与自服对拍
node tools/compare-traffic.mjs --official captures/official/<run>/frames.jsonl --ours /workspace/.tmp/rdserve/hot-traffic.jsonl --out /workspace/.tmp/cmp.json
```

## 5. 无损性证据（`captures/official/20261123-1902`）

- 60 s 采样：`frames +933 / pending +0 / gaps +0` ⇒ **实时流零丢帧**。
- `pending=1388` 是采集启动前（seq 已到 3000+）的历史积压，不是运行期丢包；`gaps=4454` 同理（首次 `lastSeq` 跳号计入）。
- 解码：`frames=8318 hdrBad=0 decodeFail=0`，用现有 `proto/hot` 表可 **100% 解出 1.0.486 官服流量**。
- 已知缺口：**登录大帧没录到**。19:02:11 那条 `len=1,279,834`、2134 chunk 的 S2C（登录/进入世界大包）发生在 `logcat -G 64M` 之前，buffer 只有 256 KiB ⇒ 前半截被冲掉。要补录必须重启一次客户端（自动登录），见 §7。

## 6. 首批行为事实（官方 m1003/m1005，Lv.16 挂机 + 手动打）

| 消息 | 官方实测 | 说明 |
| --- | --- | --- |
| S2C_111 `startSing` | `-1×133 / 0×62 / 1×63` | 官方是**三态**：`-1` 普攻、`1` 吟唱开始、`0` 吟唱结束。我们的服只发 `-1` |
| S2C_111 `dir` | `6×196, 2×48, 3/4×6, 5/7×1` | 八向，左(6)/右(2) 为主 |
| S2C_111 其它字段 | `skillEffectId / targetPixesX / targetPixesY / needChong` | 自服从未发过；自服多发一个官方没有的 `source` |
| S2C_111 `skillId` | `20002001 / 20004001 / 20005001 / 20007001 / 20015001 / 20017001 / 23001001 / 24001018` | 玩家用真实技能表；自服只发 `10000001`（普攻）与 `23001001` |
| S2C_13 `points` | 长度 **2..7**（真实寻路折线），`px=(x+0.5)*60`、`py=(y+0.5)*60` **均为正** | 自服恒定 2 点；客户端 `Thing.addWalkPath` 只读 `points[1]`，故不影响可玩性 |
| S2C_13 字段 | 无 `moveSpeed` | 自服也不发 ✔ |
| S2C_17 怪物 | `curHp/maxHp` 是**字符串**，`moveSpeed=25`，`group`/`monsterName`/`canRelive`/`reliveTime`/`currMp`/`maxMp` 齐备 | 与自服字段集一致 ✔ |
| S2C_11 | 玩家 id 是 19 位数字串（`1170858121729422624`），`attrs[{key,value:string}]` | 自服 id 是短串（`pmwfpcy8646b`），键值口径待逐项对 |
| S2C_612/411/423/1062 | 全是 `Accepttask`：`{id,status,list:[{it1,it2}]}`，id 形如 `MX00065`、`TH002`、`CJ00010` | 官方把任务推送拆在 4 个号上；自服只用 411/423/612 |
| S2C_10 | 官方 `operate=0`、无 `delList` | 自服 `operate=1` 且会发 `delList` |
| S2C_406 `GuaJiLog` | `type=15`，`log="19:04:04@Mb1003025@10010,7;10002,1;F02000009,1"` | 挂机拾取日志格式：`HH:MM:SS@怪@物品,数量;...` |
| S2C_407 `GuJiStatistics` | `{money,moneyRate,exp,expRate,monsterNum,bossNum,expString,expRateString}` | 挂机统计 |
| S2C_22 `ReliveResp` | 怪物复活也走它（`id=M630970, curHp=80, moveSpeed=25`） | 自服同样用于玩家复活 |

## 7. 待补与下一步

1. **补录登录大帧**：需要重启一次客户端（`am force-stop` + 启动 SplashActivity，自动登录）。目标：`S2C_3 / S2C_4 / S2C_8` 全量。
2. 按 §6 的差异逐条对齐自服（优先级：S2C_111 三态 + `skillEffectId/targetPixes*`、S2C_10 `operate`、S2C_1062 任务族）。
3. 录制期间别开 `DBG_ACT` 探针包（日志量翻倍会挤占 buffer）。


## 6. 为什么必须留在 JS 层录（TCP 抓包已排除）

网关 socket 是 **TLS**：把设备 `/system/etc/hosts` 的 `m21-yxmxtwx.hardtime.cn` 指到宿主、
经 `tools/deliver/tcp-relay.py`（宿主 8866 → 容器 18866）+ `tools/realdevice/official-capture.py`
（容器 18866 → 真实网关 122.51.164.117:8866）抓到第一段流量，c2s 1033 B 的首字节是
`16 03 01 02 00 01 00 01 fc 03 03 …` = TLS ClientHello，s2c 6207 B 除开头 8 B 头（msgId=634）外全是密文。
⇒ 想在网络层拿明文只能 MITM + 绕过证书，成本远高于 JS 层打点，此路线放弃（hosts 已回滚）。

## 7. logcat 丢行与大帧双通道（第 276 轮重写 tools/rec-patch.py）

症状：登录那条 `len=1,279,834` 的 S2C 在 logcat 里只剩 `2/2134` 个 chunk（600 B/行、瞬时 2134 行），
logcat 高频写会丢行，大帧永远拼不全。

现在的 HELPER 策略：
1. 帧 >1024 B 先尝试 `jsb.fileUtils.writeStringToFile(<writablePath>/rec/<dir>_<seq>.hex, …)`。
   实测 `jsb.fileUtils` 存在、`getWritablePath()` = `/data/user/0/com.yxmxt.hardtime.tt/files/rec/`、
   `createDirectory` 生效，但 **writeStringToFile 返回 false**（23 B 也写不进）⇒ 保留为 best-effort。
2. 写文件失败时走「去重 + 队列节流」打 logcat：同一帧（长度 + 首 48 hex 相同）只排一次队，
   每 100 ms 最多吐 80 行。实测 1445 B 的帧两段 `1/2`、`2/2` 都完整落进 logcat（`[RECQ]` 标记排队）。

## 8. 抓 1.28 MB 登录突发的前置条件

重连会话（force-stop 后重进）只发小帧；1.28 MB 的整包登录数据只在「重新登录 / 首次进入」时出现。
所以要抓它必须做一次完整登录：游戏内 退出登录 → 或 `pm clear` 后重下资源 → 再进图。

部署循环（每次改探针都要跑）：
```bash
python3 tools/rec-patch.py backups/official-full-20261123/files/update_res/assets/script/index.js /workspace/.tmp/r276/index-recN.js
node --check /workspace/.tmp/r276/index-recN.js
python3 tools/rec-patch.py --manifest /workspace/.tmp/r276/manifestN.json --md5 <md5> --size <size> --path assets/script/index.js
adb -s 192.168.1.223:5555 push /workspace/.tmp/r276/index-recN.js /sdcard/tmp/iN.js
adb -s 192.168.1.223:5555 shell "cat /sdcard/tmp/iN.js > /data/data/com.yxmxt.hardtime.tt/files/update_res/assets/script/index.js"
adb -s 192.168.1.223:5555 shell "chown 10054:10054 /data/data/com.yxmxt.hardtime.tt/files/update_res/assets/script/index.js; chmod 600 …"
adb -s 192.168.1.223:5555 shell "logcat -c; am force-stop com.yxmxt.hardtime.tt"
adb -s 192.168.1.223:5555 shell "am start -n com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity"
sleep 30 && adb -s 192.168.1.223:5555 shell "input tap 360 995"   # 720x1280 下「进入游戏」中心
```

