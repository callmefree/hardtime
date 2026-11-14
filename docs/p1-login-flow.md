# P1 登录链路：从点开 App 到站进地图

记录 2026-11-14 打通的完整路径，以及每一步为什么这么做（后面接功能时不要再走回头路）。

## 1. 客户端补丁（`tools/repack.py`）

重打包只替换 `assets/assets/script/index.js` 这一个 zip 条目，其余条目原样复制（保留 `compress_type` / `date_time` / `external_attr`）。五处锚点补丁，每处都断言命中次数为 1：

1. **本地测试 + 服务器地址**：`static initNative(){` 后插入
   `v._isLocalTest=!0, v.isMobileGame=!0, v.ip="192.168.1.36:9100", v.cdnUrl="<配置 CDN>"`
   —— `PlatformManager.isLocalTest()` 的原生分支只看 `_isLocalTest`，而官方 `initNative()` 从不设置它。
2. **跳过 SDK 登录**：`C.init()&&this.initView()` → `this.initView(),_.enterScene(p.loginTest)`
   —— HD SDK 登录面板 `HDMainDialogFragmentActivity` 会吞掉所有触摸事件（BACK 都关不掉）。
3. **自动进游戏**：`LoginTest.onLoad` 里追加 `setTimeout(...txtAccount.string||"test1", this.onEnterGame(null) ...)`
   —— 原生包没有可输入的软键盘路径。
4. **异常探针**：把 `SocketManager.onMessage` 的 `l._dealFunCallBack&&...call(...)` 包进 try/catch，打印 `[PAT]dispatch` + `[PAT]stack`。
   —— 锚点必须带 `l.` 前缀，否则替换成 `l.(function(){...})()` 直接语法错误、启动黑屏。
5. **CDN 双基址**：`DownLoadManager.init` 里把 `configDownUrl` 与 `resDownUrl` 拆成两个 host（见第 3 节）。

签名用 `tools/bin/uber-apk-signer.jar` + `build/debug.keystore`（alias `hardtime`，口令 `android`，RSA2048，10000 天）。

## 2. 登录时序（服务端视角）

```
C2S_1  LoginAuthReq{accId:"test1", pid:"xgame", os:"Android", ...}
S2C_1  LoginAuthRes{openTime, serverTime, players:[AuthPlayer...]}     -> 有角色则进「选择角色」，否则「创建角色」
C2S_2  CreatePlayerReq{race:1, vocation:1, sex:1, name:"定心丸千雁"}   (仅首次)
S2C_2  LoginAuthRes{players:[...]}
C2S_3  IdMsg{str:"<roleId>"}
S2C_3  LoginPlayerRes{id,name,lv,attrs[],currencies[],mapId,...}
S2C_4  LoginPlayerExtendRes{...}                                       <- 服务端主动推，客户端收到才 doEnterMap
C2S_8  IntMsg{it}   x8    (it = 0,4,1,2,3,5,6,7，进角色后立刻连发)
S2C_8  ItemsResp{weidu=it, items:[]}
C2S_5  IdMsg{str:"<ms>"}  每 3 s，主连与跨服连各一条
```

进图后客户端立刻发一串无载荷动作消息：`C2S_7`（进图确认）、`23`、`151`、`221`、`223`、`233`、`356`、`377`、`401`、`404`、`424`、`426`、`461`、`494/495`、`621`、`631`、`652`、`682/684`、`696`、`721`、`731`、`734/736`、`743/746`。目前大部分无 handler，客户端容忍（不崩）。

**顺序很关键**：`S2C_4` 必须在 8 条 `S2C_8` 之前或同时到达。若先回背包、后推扩展数据，背包初始化路径会去问外观管理器要数据而崩（见 `protocol.md` 的隐性约定表）。

## 3. CDN：配置与资源在两个不同的 host

这是本项目最费时间的一个坑，结论：

| 内容 | 前缀 | host |
| --- | --- | --- |
| 配置表（`remote_data/`） | `https://cdn.highgame.com.cn/azeroth_res/` | 只有 `remote_data/`，无 `remote_res/` |
| 运行资源（`remote_res/`：地图贴图、spine、音效、图标） | `https://bsy2.highgame.com.cn/azeroth_res/` | 只有 `remote_res/`，`remote_data/` 404 |

`bsy2.highgame.com.cn` 这个地址来自官方版本接口：

```
https://open-bzdl.hardtime.cn:9012/sc-api/gameclient/getGameverisonBypid?pid=bzdlms
  -> result.url = "https://bsy2.highgame.com.cn", result.version = "1.0.482"
```

（`pid=xgame` 在这个接口是查不到的，真 pid 是 `bzdlms`；这个 pid 也是服列表接口 `openServerList?pid=bzdlms&accountid=<acc>` 的有效值。）

配置流程（`DownLoadManager.initRemoteConfig`）：

```
GET <config>/remote_data/config.ver                       -> "031aa"
GET <config>/remote_data/config.031aa.json                -> {"config/config":"294b...","config/config1":"d268..."}
GET <config>/remote_data/config/294b....bin               -> ZIP，519 张表（ItemData.txt / MapConfig.txt / TaskData.txt ...）
GET <config>/remote_data/config/d268....bin               -> 头 "tobenumber1"，XOR 加密（sign "tobenumber1" / key "highgames"）
```

没了 `remote_data/` 的客户端会**永久停在加载页 70%**：`initRemoteConfig` 的失败分支不调用回调，`loadingConfigEnd` 永远不会置位。加载页进度条本身是假动画（`.2~3` 秒循环），不要拿它当诊断依据。

`cdn.hardtime.cn` 是另一个 OSS 桶，只放 `html/` 静态页；`cdn.xcx.rxqu.com/subres/`（小游戏）在国内部分网络 TLS 直接失败，别用。

## 4. 服务端数据（`server/data/world.json`）

```json
{"version":1,"players":[{"accountId":"test1","name":"定心丸千雁","race":1,"vocation":1,"sex":1,
 "id":"pmwfpcy8646b","lv":1,"exp":0,"mapId":"m1001","mapX":50,"mapY":29,"money":0,"gold":0,
 "createdAt":1794618232134,"items":[{"uuid":"it-1","tempId":"I0050001","count":5}]}]}
```

- 写入用 tmp + rename 原子替换。
- `mapId` 用 `MapConfig.txt` 的 key（`m1001` 森林小教堂，`inPoints` 50,29 是出生点）。
- 初始背包：`I0050001` 硬肉干 ×5、`I0060001` 初级治疗药水 ×3、`I0020133` 复苏药剂 ×1（图标 `I0050001_b` / `E3000001` 从 bsy2 拉）。

## 5. 验收（当前状态）

- 启动 → 选角界面显示角色立绘（spine 从 bsy2 拉取成功）→ 点「进入游戏」→ 森林小教堂地图、5 个 NPC、头顶 `定心丸千雁 100/100`、HP 球 100%。
- 客户端全程无 `[PAT]stack`；下载失败计数 0。
- 未完成：任务追踪为空（主线/支线空面板）、NPC 对话、怪物与战斗、背包面板打开、快捷栏物品、MP 球显示 `Infinity%`（缺 MP 上限属性来源）。
