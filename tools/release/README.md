# Hardtime v0.1 发布脚手架（S1）

本目录只放发布编排，不改受控游戏代码。S2 才动 server/src。

## D1-D6 拍板（已确认）
- D1 局域网 192.168.1.36:9100；APK 脚本保留 --server / --cdn，公网版一条命令重打。
- D2 ALLOW_GM=0；GM_ACCS 逗号分隔 accId 白名单，命中即允许 GM。
- D3 enterRole 强制归属校验；ALLOW_ACC 留空=自由建号，非空=白名单。
- D4 NEW_ROLE_SKIP_PLOT=1，新号 plotDone=2。
- D5 接受约 150MB（143MiB），走 1B：assets/update_res/ + 改 assets/main.js。
- D6 fn36，数据根 /vol2/hardtime-v01/{data,backups,cdnroot}。

## 文件
- build-apk-1b.py      免 root 自包含 APK（调用 build-private-hotfix.py，再嵌 update_res、改 main.js、签名）
- prewarm-cdnroot.py   复制预热缓存并补齐 config 链 -> /workspace/.tmp/release-v01/cdnroot
- verify-cdnroot.py    校验 config.ver / config.<ver>.json / 每个 hash.bin / remote_res 规模，
  以及表内图标（iconId）、技能特效（spine/effect 三件套）、音效（sound/*.mp3）、
  spine 各子目录、地图资源（config/<resId>.bin、map/<resId>/r*_c*.jpg|.astc、
  images/maps/<resId>.jpg|_m.jpg、map/hexMapConfig/<id>.json）、images/ 全子目录
  （18 个子目录按表列+客户端字面量算期望值）的覆盖率门禁
  （18C 起图标，19I 起特效/音效/spine，19O 起地图，20F 起 images 全目录 100%）
- backup-world.sh      宿主侧 10 分钟轮转 24 份（compose 内另有等价 sidecar）
- deploy-fn36.sh       prewarm + verify + 同步源码/cdnroot + docker compose up -d --build + 健康检查
- ../../docker/Dockerfile、docker-compose.yml

## 1. 生成并校验离线快照
    python3 tools/release/prewarm-cdnroot.py
    python3 tools/release/verify-cdnroot.py --root /workspace/.tmp/release-v01/cdnroot

通过标志：`CDNROOT_OK ... iconId_coverage>=95% effect_coverage>=95% sound_coverage>=95%
map_tile_coverage>=95% images_coverage=100%`
（19I 线上实测：res_files=31395 / 929.6MB / iconId 97.8% / effect 99.4% / sound 100%；
19O 起再加 map_tile_coverage；20F 线上实测：res_files=82871 / 3180.4MB / images 100% 9165/9165）。

覆盖率门禁口径（19I）：硬门禁为 EquipsData+ItemData 的 iconId、SkillData/SkillEffectData/
TrapData/BuffData/HuanhuaData 的特效字段（对应 spine/effect/<名>.json|.atlas|.png 三件套）、
SkillData/SkillEffectData/MapConfig/PoltData 的音效字段（sound/<名>.mp3）；
其余（skillicon/monsterhead/…、spine/monster|pifu|player|mounts|shenqi、spine/other、
spine/mapeffect、imgtranslate/zh）按「<5% 判失败、<95% 只告警」兜底——官方 CDN 本身缺这部分。
可用 `--min-icon-coverage/--min-effect-coverage/--min-sound-coverage/--min-aux-coverage` 调整，
`--no-icon-check/--no-effect-check` 跳过。地图门禁用 `--min-map-coverage`（默认 0.95）、
`--no-map-check` 跳过。

地图门禁口径（19O）：
- **切片期望值不能从表推**——网格藏在 `remote_res/config/<resId>.bin` 的头部
  （int16 ver、int32、u16 imgW/imgH/tileW/tileH，小端），门禁直接读快照里的 bin，
  按 `ceil(imgW/tileW) x ceil(imgH/tileH)` 枚举 `map/<resId>/r<r>_c<c>.{jpg,astc}`；
- bin 缺失 = 地图根本加载不出来 → **判失败**（`config/1033.bin`、`config/a01.bin`、
  `config/b02.bin` 这三个 resId 上游本身 404，记在 `MAP_UPSTREAM_MISSING` 里跳过+告警）；
- 切片 / 小地图（`images/maps/<resId>.jpg`、`_m.jpg`）覆盖率 < 95% → **判失败**；
- **单张地图的切片必须 100% 齐**（`map 单图切片不齐 N 张`）——全局 95% 会被其它地图的
  富余掩盖掉「某张图整片缺格」，而玩家踩到那张图的空格一样黑屏；
- `map/hexMapConfig/<id>.json`（六角地图，当前只有 a01/b02）缺失 → **判失败**。

`mapTextureExt` 由客户端平台决定（微信/支付宝/抖音小游戏用 `.astc`，其余 `.jpg`，
见 `client-hot/DownLoadManager.ts`），所以 `.jpg` 与 `.astc` 两套都计入期望值。
例外：上游整张图就没有 `.astc` 的（19O 实测 1030/1031/1032/11001），按「该图有任意
一张 `.astc` 就要求全套」判定，全图 0 张则只按 `.jpg` 口径校验并告警。

images 门禁口径（20F）：
- 客户端所有图片都走 `DownLoadUtils.getImgUrl(name, '.png', 类型)`，拼成
  `remote_res/images/<子目录>/<name>.png`；门禁按「表列 + 客户端字面量」给 18 个子目录
  建期望值（`IMAGE_DIR_SOURCES`）：xunlianying←XunlianData1/2.iconId、
  itemicon←ItemData/EquipsData.iconId、skillicon←SkillData.skillImg、
  monsterhead←MonsterData.monsteHead、npchead←NpcData.npcHead、bufficon←BuffData.icon、
  talenticon←TBCTalentData/VocationTalentData.iconId、shenqitianfu←ShenqiTalentData.iconId、
  shenqihexin←ShenqiCoreData.icon、xingtu←XingTuData.icon、huanhua←HuanhuaData.baseIcon、
  shilianlingyu←worldBossData.resId、gouhuoicon←gouHuoData2.icon、
  gonghuiimg←GuildFlagData.icon、waiguan←ChengHaoData/TouXiangData.avatarIcon、
  weapon←EquipsData.modelId（只取武器类 equipMainType）、
  StrongerGuid←SystemOpenData.iconForetell + JueSeXinXICfgData.icon +
  ziDongRiChang.avatarIcon + ZhanDouZhiYinData1.icon、pubimg←DaShiGuanOpenData 的
  iconImg/figure/tribefigure/tribeiconImg；bg/huodong/ZhuiGanZhuLi 等
  → 客户端字面量（`IMAGE_STATIC_NAMES`，逐条抄自 client-hot 的 getImgUrl 调用点）。
- **任一子目录缺一张就判失败**（`images/xxx 缺 N 张图`），不做全局 95% 平均——
  一个目录的富余会掩盖另一个目录的整片缺失（同 19O 单图切片 100% 的理由）。
- 官方 CDN 本身 404 的 963 条（HEAD 探测 11492 个候选：itemicon 133 / skillicon 806 /
  monsterhead 7 / bufficon 6 / weapon 7 / npchead 2 / shenqitianfu 1 / bg 1）记在
  `cdnroot-images-official-missing.json` 里跳过并计数（`official_missing=963`）。
- 另设 `IMAGE_DIR_FLOORS`：**每个** images 子目录的文件数下限 = 20F 补齐后的实测值
  （如 itemicon 5837、StrongerGuid 61、xunlianying 18），防止目录里「名字算不出来」的那部分
  被删——坏样本实测：只删 `StrongerGuid/ZY08.png` 时命名口径判绿，靠这条文件数下限判红。
- 出现未登记的新 images 子目录时只告警（名字由客户端动态拼接，不能凭空算期望值）。
- 可用 `--min-image-coverage`（默认 1.0）、`--no-image-check`、`--image-missing-file` 调整。

## 2. 构建 APK
局域网版（默认）：

    python3 tools/release/build-apk-1b.py

公网版 / 多人版：脚本没有 `--tag` 参数（14A 登记的文档 bug），**用 `--out` 指定产物名**，
每人一个包时再用 `--account` 换默认登录号：

    # 单个公网包
    python3 tools/release/build-apk-1b.py \
      --account p1 \
      --server '47.238.240.32:8817&tok&xgame&1' --cdn 'http://47.238.240.32:8817/' \
      --out build/release/hardtime-v0.1-p1.apk

    # 5 个人各一个包（只换 --account 与 --out，其余不变）
    for a in p1 p2 p3 p4 p5; do
      python3 tools/release/build-apk-1b.py --account "$a" \
        --server '47.238.240.32:8817&tok&xgame&1' --cdn 'http://47.238.240.32:8817/' \
        --out "build/release/hardtime-v0.1-$a.apk"
    done

**公网地址必须写成 `IP:端口`**：客户端 `client-hot/MySocket.ts` 只对 IP 形式用 `ws://`，
域名形式会自动走 `wss://`，而本服只监听明文 ws（无 TLS），写域名必连不上。

产物：`--out` 指定的 apk 与同名 .json（server/cdn/md5/size）。
脚本会：校验 1.0.486 index.js 基线 -> 打 A/B/C/D/E/F/G 补丁 -> 追加 H/I/J/K
（公网进 main / 默认号 v01 / 自动登录 / 自动选首个角色，--no-auto-enter 可关）-> 把整棵 update_res
以 assets/update_res/ 嵌入 -> main.js 无条件 setSearchPaths -> 去旧 HDGAME 签名 ->
zipalign + apksigner(debug.keystore) -> 回读校验。

## 3. 部署 fn36
    tools/release/deploy-fn36.sh

首次 npm ci + 镜像构建约 2-5 分钟；完成后健康检查
http://192.168.1.36:9100/remote_data/config.ver 返回 94730。

## 4. 验收要点（S3/S4）
1) adb uninstall com.yxmxt.hardtime.tt（签名不同，必须卸载）
2) adb install -r build/release/hardtime-v0.1-lan.apk（普通安装，无 root、不 push 任何文件）
3) 启动后手点一次原生隐私弹窗（无 root 无法预置 SpCache）
4) 自动填号 v01 -> 自动进首个 1 级角色（角色可用 seed-account.mjs 预置）-> 跳过剧情 -> m1001 主城
5) 野外打怪掉落到背包、穿装备
6) 强杀进程重登，确认等级/背包/坐标持久化
7) logcat 无阻塞报错：
   adb logcat -d | grep -Ei 'FATAL|AndroidRuntime|Unable to start|TypeError'

## 环境变量（compose）
| 变量 | 默认 | 说明 |
| --- | --- | --- |
| HT_HOME | /vol2/hardtime-v01 | 数据根（data/backups/cdnroot） |
| HT_PORT | 9100 | 宿主端口 |
| ALLOW_GM | 0 | GM 总开关 |
| GM_ACCS | 空 | GM accId 白名单（逗号分隔） |
| ALLOW_ACC | 空 | 登录白名单；空=自由建号 |
| NEW_ROLE_SKIP_PLOT | 1 | 新号跳过剧情 |
| TRAFFIC_LOG | off | off 直接跳过帧序列化与写盘 |
| RES_PROXY_NO_UPSTREAM | 1 | 禁止回源官方 CDN，缺资源 404 |

## S2 状态（已实现）
- ALLOW_GM / GM_ACCS / ALLOW_ACC / NEW_ROLE_SKIP_PLOT / TRAFFIC_LOG=off /
  RES_PROXY_NO_UPSTREAM 已在 server 落地。S2 专项门禁：
      bash tools/run-v01-guards-e2e.sh                     # 15/15
      node --experimental-strip-types tools/check-gmisc.mjs # 含 v01 6 条
- 无 root 时隐私弹窗只能手点一次；MuMu 自动化验收按坐标点击。
- APK 未上架、未混淆，仅内测分发；build/release/ 不入库。

## 回滚
    cd /vol2/hardtime-v01/src && docker compose -f docker/docker-compose.yml down
数据在 /vol2/hardtime-v01，容器重建不丢；恢复存档用 backups/world-*.json 覆盖 data/world.json 后重启。
