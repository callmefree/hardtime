# r319 实施计划：N1/N2 与 75% 卡死根治 + v115 外观配表同步 + MuMu 单开六项真机补验

> 基线：`HEAD == 141270f`（r318 封版，177/177 `ACCEPTANCE_ALL_GREEN`）。  
> 拍板确认：客户端对齐选 **方案 1A**（`1.0.486` 热更 `update_res` + `jsb.sqlite` + 更新 `rd-mode.sh private`），配表同步选 **方案 2**（`tools/sync-waiguan-tables.py` + `tools/check-waiguan.mjs`）。

---

## 一、精确根因与因果链（已逐字节实证）

`S2C_4` 解码错配（N1）与 `getShowCfgByType (assets/script/index.js:1143:3967)` 崩溃（N2）是**单源级联因果链**，不是两处独立缺陷：

1. **端边版本错配**：`tools/realdevice/rd-mode.sh private` 安装的 `backups/private-playable-20261123/yxmxt-clean-aligned-signed.apk` 内置 OLD 客户端 `assets/assets/script/index.js`（`3,346,902 B`，md5 `b1003060d4bc232dbeeaf3aa681f5d83`，对应 `proto/gamepb.proto`），且设备端 `update_res/` 为空、`jsb.sqlite` 无 `HotUpdateSearchPaths`；而 `tools/realdevice/rd-serve.sh` 默认 `PROTO_DIR=hot`（对应 `proto/hot/gamepb.proto`）。
2. **N1 实帧断链（`offset 2858`）**：HOT 服务端下发的 `S2C_4`（`LoginPlayerExtendRes`）`tag 6` 为 `repeated Accepttask shiKongShaLouInfo`（首元素 `"f100100"` 位于 `[2845..2864]`：`32 11 0a 04 08 00 10 00 10 01 1a 07 66 31 30 30 31 30 30`）。OLD 客户端按 `repeated CardSj` 解码时在相对偏移 `11`（全局 `2847 + 11 = 2858`）把 `'f'`（`0x66`）当作 wire type `6` 抛出 `invalid wire type 6 at offset 2858`。
3. **70%~75% 永久卡死 + N2 级联空指针**：`S2C_4` 抛错在 `SocketManager` `[PAT]dispatch` 中被捕获，`NetClient` 内的 `doEnterMap`、`addThing(player)` 与 `WaiGuanManager.initWaiGuans` 全部跳过 → 场景卡在 70%~75%，`WaiGuanManager.waiGuans` 保持 `[]`，`getWaiGuanInfoByType(0)` 返回 `null`。紧随其后的 `S2C_8`（`ItemsResp`）触发 `RedPointManager.dealItemChange → dealWaiGuanChange → checkTouXiang → checkWaiguan(0) → WaiGuanManager.getShowCfgByType(0)`，命中缺少 `if(!e||!n)return[];` 空守卫的 `yxmxt-clean-aligned-signed.apk` `index.js:1143:3967`（`if(a.length==n.length)break`），抛出 `Cannot read properties of null (reading 'length')`。
4. **为何不能降回 `PROTO_DIR=""`**：OLD 客户端（`client-js/`）缺少 `TouXiangKuangData`、`ChatQiPaoData`、`SkillEffectData`、`SpecialHuanhuaData`、`HuanjingConst` 等模块，必须对齐客户端到 HOT（`1.0.486`）。
5. **`.proto` 与 `S2C_4/8` 服务端零改动**：`server/src/proto.ts` 与 `server/src/index.ts` 已通过 `isHot()` 双表分支隔离 `S2C_4`（OLD 50 字段 vs HOT 64 字段，`S2C_8` / `WaiGuans` / `WaiGuan` 两表 0 差异）。

---

## 二、方案 1A：客户端 `1.0.486` 热更可复现构建 + `rd-mode.sh` 改造

### 2.1 新增 `tools/realdevice/build-private-hotfix.py`
- **输入基线**：`backups/official-full-20261123/files/update_res/assets/script/index.js`（`9,958,722 B`，md5 `6c83ee6121b435d7813dea5e5e08ed44`）与 `project.manifest`；**绝不触碰** `backups/cache-20261114-after/` 与 `tools/hotpatch-patches-m4.json`。
- **7 处精确单锚点补丁**（每处严格校验 `count == 1` 后替换，不满足即非零退出）：
  1. **Patch A（NativeLogin → LoginTest）**：`N.isLocalTest()?A.enterScene(V.loginTest):` → `!0             ?A.enterScene(V.loginTest):`
  2. **Patch B（跳过 HD SDK init）**：`T.init()&&this.initView(),` → `this.nativeInited(),    `
  3. **Patch C（自服 CDN 根）**：`O.cdnUrl="http://192.168.5.77/Azeroth/Game/subres/"` → `O.cdnUrl="<--cdn>"`（默认 `http://192.168.1.36:9100/`）
  4. **Patch D（MyLog 进图标记）**：`MyLog.ts` 段内 `FORCE_SHOW=!1` → `FORCE_SHOW=!0`
  5. **Patch E（引导遮罩短路）**：`showGuideView(e,t=!0,i=null){const s=c.getData(v.GuideData2,e);` → `showGuideView(e,t=!0,i=null){if(!globalThis.__HT_GUIDE)return;const s=c.getData(v.GuideData2,e);`
  6. **Patch F（`isLocalTest` 恒真）**：`static isLocalTest(){return o.isNative||O.isMiniGame()?O._isLocalTest:O._isLocalTest||s}` → `static isLocalTest(){return!0}`（使 GM 面板可见、切服/重登回 `LoginTest`）
  7. **Patch G（`LoginTest` 默认预填私服参数）**：在 `LoginTest.onLoad` 读完 `lastAccount` 后、当 `this.txtPar&&!this.txtPar.string` 时预填 `--server`（默认 `192.168.1.36:9100&tok&xgame&1`），既支持直接点击进入自服，也保留界面手改能力。
- **不引入 M4 的 `AIManager` 守卫**：实测 `1.0.486` 已重构 `AIManager._init()`（改用 `EventProxy` 挂载新节点，不再有 `p.player.node.on(` 锚点）。
- **不卡热更检测确认**：`LoginTest.onEnterGame` 在 `e.includes("192.168")` 时直接 `enterScene(SceneName.main)`（`LoadingUI`），完全跳过 `HotUpdateView`；`LoadingUI` 通过 `DownLoadManager.initRemoteConfig` 请求 `<cdnUrl>remote_data/config.ver`（`resproxy.ts` 应答 `94730`）与 `config.94730.json`（`config.bin`，601 表）。
- **语法与清单校验**：写出 `assets/script/index.js` 后跑 `node --check`，并同步更新输出副本的 `project.manifest` 中 `assets/script/index.js` 的 `md5` 与 `size`。

### 2.2 更新 `tools/realdevice/rd-mode.sh`
- `official` / `rec` 分支**保持原逻辑不变**：`uninstall $PKG`（连带清空设备 `update_res/` 与 `jsb.sqlite`）→ `install input/yxmxt-base.apk` → 启动官服包（`rec` 接 `rd-rec-setup.sh`），确保官服恢复链路不受影响。
- `private` 分支升级为：
  1. 生成 `1.0.486` 私服热更产物（调 `build-private-hotfix.py`）；
  2. `uninstall $PKG` → `install $PRIV_APK`；
  3. 短暂启动一次 `$ACT` 等待 `/data/data/$PKG/databases/jsb.sqlite` 创建后 `am force-stop $PKG`；
  4. 通过 `device-rw.sh`（`dr_detect` / `dr_shell`）把完整的 `backups/official-full-20261123/files/update_res/` + 补丁后的 `assets/script/index.js` 与 `project.manifest` 打包推入 `/data/data/$PKG/files/update_res/`（`tar` 解包并 `chown -R $ids`，校验设备侧 `index.js` md5 一致）；
  5. 拉取并更新 `jsb.sqlite` 的 `HotUpdateSearchPaths`（`["/data/user/0/com.yxmxt.hardtime.tt/files/update_res/","@assets/assets/resources/native/cd/","@assets/data/","@assets/Resources/","@assets/"]`）、`lastupdatever='1.0.486'`（以及缺省 `lastAccount='test1'`），推回并修属主；
  6. 恢复 `PLAY_WORLD`，按 `--serve` 参数可选起服后启动 `$ACT`。

---

## 三、方案 2：v115 外观配表可复现同步与门禁更新

### 3.1 新增 `tools/sync-waiguan-tables.py`
参照 [tools/sync-fuben-tables.py](file:///workspace/hardtime/tools/sync-fuben-tables.py) 与 [tools/sync-huanhua-tables.py](file:///workspace/hardtime/tools/sync-huanhua-tables.py) 模式（支持 `--src` / `--dst` / `--dry-run` / `--verify`）：
- **按列名投影追加缺失行（存量行零改动、表头与行尾 `\r\n` 原样保留）**，不破坏 `server/src/waiguan.ts` `SPECS` 固定列下标：
  - 6 张主表：`TouXiangData`（90→104）、`ChengHaoData`（122→157）、`PiFuData`（81→99）、`TouXiangKuangData`（6→11）、`ChatQiPaoData`（5→10）、`SkillEffectData`（11→18）；
  - 2 张子表：`ChengHaoUplvData`（49→53）、`PiFuAdvenData`（341→434）；
- **关联 `ItemData.txt` 补齐**：仅提取上述新增行 `itemid` / `ConsMate` 列实际引用的缺失 `I*` 道具（76 行，3651→3727，存量 3651 行零改动）。
- **拟合配置重算**：同步运行 `python3 tools/fit-config.py` 更新 `tools/fit-report.json`（`ItemData_EquipsData_union_ids: 8430 → 8506`，5 个 JSON sha256 不变），确保 `python3 tools/fit-config.py --verify` 绿灯。

### 3.2 门禁同步
- [tools/check-waiguan.mjs](file:///workspace/hardtime/tools/check-waiguan.mjs)：更新六表行数断言（`104,157,99,11,10,18`）及 `S2C_4` 头像桶/称号桶断言（`104` / `157`），新增新行检索与解锁道具存在于 `ItemData.txt` 的 `--unit` 断言。
- [tools/check-fubenpush.mjs](file:///workspace/hardtime/tools/check-fubenpush.mjs#L33)：同步 `ItemData` 行数断言 `3651 → 3727`。
- [tools/acceptance.sh](file:///workspace/hardtime/tools/acceptance.sh)：补挂自包含的 `waiguan_unit`（`node --experimental-strip-types tools/check-waiguan.mjs --unit`），不挂依赖 `/workspace/.tmp` 的 `--verify`。

---

## 四、执行与验收节奏

1. **Milestone 1（代码与离线/对拍门禁）**：落地 `sync-waiguan-tables.py` + 同步 `server/data/config/` + 更新 `fit-report.json` / `check-waiguan.mjs` / `check-fubenpush.mjs` / `acceptance.sh` + 落地 `build-private-hotfix.py` / `rd-mode.sh` → 跑 `check-delivery`、`fit-config --verify`、`check-waiguan --unit`、`check-fubenpush --unit`、`rd-revcheck` 与双表 `check-hot-login-extend` / `check-waiguan` e2e。
2. **Milestone 2（MuMu 单开六项真机补验）**：部署 1A 到 `192.168.1.223:5555`（`720×1280`），起 `PORT=9100 PROTO_DIR=hot` 隔离服（注入 `mumu-rnd-1` + 425/公会/fbp001 夹具世界副本），一次性完成六项真机验收并留证到 `/workspace/.tmp/r319/`：
   1. 正常进世界（无 75% 卡死、0 条 `invalid wire type 6` / `getShowCfgByType` 报错、`m1001` 主城正常渲染）；
   2. 外观 / 头像框界面切换零报错（头像 104 / 头像框 11）；
   3. r317 `mumu-rnd-1`（`F02000010` / `Lv.9` / `defenseVal:41`）详情、穿戴护甲 `+41`、脱下回落；
   4. r318 活跃度 `C2S_425` 领取与重登持久化；
   5. r318 公会捐献（扣绑金 500、个人贡献 +50、公会资金 +100、次数递减）；
   6. r318 `fbp001` 进图刷 `G_bp001001`（`maxHp=1,050,000`）与技能命中掉血 / `S2C_274` 累计。
3. **封版**：跑全量 `bash tools/acceptance.sh` 确认全绿、清理临时隔离服进程、刷新交接文档（`docs/HANDOVER-20261202.md`）并提交推送 `origin/master`。

---

## 五、实测结果与真机证据（2026-12-02）

### 5.1 全量门禁与单测
- `bash tools/acceptance.sh`（HOT `:9100` + OLD `:19100` 全新起服）：**`178/178 ACCEPTANCE_ALL_GREEN`**（`SUMMARY pass=178 fail=0`，含新增 `waiguan_unit` 36/36；`fit-config --verify`、`check-delivery` 42/42、`check-fubenpush --unit` 50/50、`check-waiguan` e2e 24/24、`rd_revcheck` 24/24 全绿）。
- `python3 tools/sync-waiguan-tables.py --src /workspace/.tmp/r319/v115-tables --verify`：`VERIFY_WAIGUAN_OK tables=8 refs=290`。

### 5.2 MuMu 单开六项真机实测（`192.168.1.223:5555` / `720×1280` / `PORT=9100 PROTO_DIR=hot`）

| 项 | 实测现象与服务端/设备证据 | 结果 |
| --- | --- | --- |
| 1. 正常进世界（解 N1/N2） | `rd-mode.sh private` 推入 `1.0.486` 热更（`9,958,833 B`，md5 `20c193457a92d01c0c8905e60a4d473c`）+ `jsb.sqlite` `HotUpdateSearchPaths`。登录后 `S2C_4`（`bytes=22326`）一次过、`SPAWN m1001 5 monsters`、logcat 命中 `enter game call back, load main ui`，**0 条** `invalid wire type 6` / `getShowCfgByType` / `[PAT]dispatch` 报错；`m1001` 主城（`森林小教堂 (50,29)`）与中文译文渲染正常（`01b-logintest.png` / `06-player-menu.png`） | ✅ |
| 2. 外观 / 头像框零报错 | 进角色头像面板依次切换 `头像` / `称号` / `皮肤` / `头像框`（`初始头像框` 等）/ `气泡框` / `技能特效`，logcat 加载 `TouXiangViewUI`、`TouXiangKuangViewUI`、`ChatQiPaoViewUI`、`ChengHaoViewUI` 正常，0 条 `getShowCfgByType` 报错（`07-avatar-tap.png` / `08f-frame.png`）。*注：快切关闭 `ChengHaoViewUI` 时异步图片回调有 1 处客户端原生缺失 `isValid` 守卫日志（`ChengHao.ts` / `index.js:359:2038`），不阻断面板也不涉 `waiGuans`* | ✅ |
| 3. r317 装备穿脱与护甲 `+41` | `mumu-rnd-1`（`F02000023` 新兵链甲披风，`bag=4 slot=0`）详情显示 `物品等级: 9`、`战力: 37`、`+41 护甲`、`+18 耐力`、`+13 智力`、`+9 招架`、`+8 韧性`（`18b-equip-detail.png`）。穿戴 `C2S_52` → `S2C_10(operate=1, itemLv=9, zhanli=37, currIndexX=3, currIndexY=6)`，面板护甲 **`126 → 167`（精确 `+41`）**（`18a` vs `18c`）。重开角色面板 `Lv.9` 披风在身（`18h`）；卸下 `C2S_51` → `S2C_10` 回 `bag=4 slot=0`，护甲 **`167 → 126`（精确回落）**（`18j`） | ✅ |
| 4. r318 活跃度 `425` 领取与持久化 | `每日任务` 面板点「全部领取」→ `C2S_425{it:1}` → `S2C_425` + `S2C_424(227B)`，`SPRING DAILY 425 it=1 granted=[1,2,3] rewards=3`，20/40/60 档转绿勾、活跃度稳在 60（`11d`/`11e`/`11f`）；`am force-stop` 重启重登后 `S2C_424` 仍为 `227B`，`world.json` 留存 `claimedDay:["1","2","3"]` | ✅ |
| 5. r318 公会捐献（`Familydonateitem`） | 公会详情点「公会捐献」→「绑金捐献」→ `C2S_239{it:10002}` → `GUILD DONATE 10002 cost=500 contribute=50 money=326912 gold=193130 guildMoney=200100 used=1/10`，界面显示绑金 `32.7万→32.6万`、个人贡献 `0→50`、今日绑金捐献次数 `10→9`（`13` vs `13b`） | ✅ |
| 6. r318 `fbp001` 刷 Boss 掉血 | 「公会活动 → 公会BOSS → 资金开启」→ `C2S_271(fbp001, pay=1, cost=10000)` → `guildMoney 200100→190100`；点「挑战」→ `C2S_209(fbp001)` → `GUILD BOSS SPAWN fbp001 tid=G_bp001001 hp=1050000 dmg=0/1050000 scale=1`，真刷出 `呼唤者拉格玛`，技能命中掉血（血条降至 `15%`、飘字 `-722`/`-719`），`S2C_274` 连续递增推送（`122→123→124B`），落盘 `dmg=46802` / `weekDmg=46802`（`15b` / `16`） | ✅ |

证据归档目录（本地临时）：`/workspace/.tmp/r319/mumu/`、`/workspace/.tmp/r319/acc/logs/`。

