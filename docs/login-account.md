# 账号与密码登录（Batch 16A）

> 面向：想理解「为什么这么改」的技术同学。玩家向的操作指南见 `docs/playtest-5p.md`。
> 基线：HEAD `e915e28`（r358 / Batch 15D 收尾）。

## 0. 一句话

原来每个包写死一个内测号（p1–p5 / v01），5 个人必须 5 个包；现在**一个通用包**，
启动出现「账号 + 密码 + 登录 / 注册」界面，各自注册、各自建角，
登录后走**官方选角页**（不再自动选第一个角色）。

## 1. 界面：复用官方 loginTest 场景，不新拼窗口

### 1.1 复用什么

`loginTest` 场景（`backups/official-full-20261123/files/update_res/assets/resources/import/05/050a687e4.json`）
本来就是一整套登录控件，实测解出来的节点：

| 节点 | 类型 | 尺寸 | 位置（父节点局部坐标） | 用途 |
|---|---|---|---|---|
| `txtAccount` | cc.EditBox | 240×40 | (12.807, -447.89) | 账号输入框，placeholder「输入账号」 |
| `txtPar` | cc.EditBox | 240×40 | (13.661, -399.224) | 服务器参数（`IP&token&PID&ServerID`） |
| `btnLogin` | cc.Button + Label | 100×40 | (0, -505.88) | 「登录」，ClickEvent → `LogInTest.onEnterGame` |
| `lbError` | cc.Label（红） | 87.78×50.4 | (-0.752, -173.756) | 错误提示行 |
| `svrList` / `svrNode` | ScrollView + Toggle | 750×644 | (0.823, 562.741) | 服务器列表（本服不用） |

### 1.2 怎么改（Patch L，`tools/realdevice/patch-login-ui.py`）

**改 JS，不改场景资源。** 理由：场景 import JSON 里节点/组件/依赖是索引互指的（`_children` 是负数对象 id、
`_components` 是实例下标），手工插一个节点要同步改 `cc.config.json` 的 uuid 表与 `project.manifest`；
错一处就是黑屏，而 189 探针全是协议级、抓不到客户端黑屏。运行期克隆既有节点则只依赖引擎公开 API。

最终形态（Batch 16C 真机验收版，从上到下）：

```
┌ 账号 3-16 位字母数字 ┐   ← txtAccount（保留原位，加宽到 420）
└──────────────────────────┘
┌ 密码 6-32 位        ┐   ← txtPassword（克隆 txtAccount，inputFlag=PASSWORD ⇒ ●）
└──────────────────────────┘
      [ 登录 ]  [ 注册 ]                ← btnLogin + 克隆的 btnRegister，±56 并排
          红字错误提示                    ← lbError（加宽 700，按钮下方）
```

服务器列表 `svrList` 整块隐藏（地址由 Patch G 写死在包里），`txtPar` 隐藏但仍作登录票据载体。

#### 1.2.1 16A 在真机上为什么「只看到一个框 + 一个注册按钮」（16C 实测根因）

16A 的坐标是从场景文件推算的，没在真实画面上验过。16C 在真机（192.168.1.223:5555，720×1280）上复现并定位到三条：

| # | 现象 | 根因（引擎源码 + logcat 实测） | 修法 |
|---|---|---|---|
| ① | 两个按钮重叠成「注册」、密码框压在账号框上 | `cc.js` `Widget.onEnable(){...r._widgetManager.add(this)...}`：节点一激活就登记进 widget 管理器，管理器在**下一帧**按 `_left/_bottom/_horizontalCenter` 重新对齐，把 `onLoad` 里 `setPosition` 设的坐标整块覆盖。logcat 实测：onLoad 设 `acc=(0,-448.7) btn=(-56,-562.7)`，下一帧 `after1f` 变 `acc=(12.8,-447.6) btn=(0,-505.5)`——全部弹回场景设计位，克隆节点与原节点完全重合 | 克隆/移动前先 `removeComponent(cc.Widget)`（连 `cc.Layout`），再设坐标；再加一遍幂等的 `__htLayout(1)`（`scheduleOnce(...,0)`）兜底 |
| ② | 占位文字显示成 i18n 键 `UIFANYI000005` | `cc.js` `_updatePlaceholderLabel(){let t=this._placeholderLabel; if(!t){...getChildByName("PLACEHOLDER_LABEL")...}}`——只有「场景没给 EditBox 指定占位 Label」时引擎才建 `PLACEHOLDER_LABEL`；loginTest 已显式赋值，16A 的 `getChildByName` 恒为 null ⇒ 既没摘 i18n 组件也没写文案，`LabelCustomComp.__preload` 用 `_textKey` 调 `I18nMgr.getText()` 覆盖 Label.string，该键在表里缺 ⇒ 直接把键名当文案 | 一律走 `editBox.placeholderLabel`（引擎公开 getter），先摘 `LabelCustomComp`（认 `textKey` 属性）再写文案 |
| ③ | 引擎 API 假设错 | 这个内核是 `cocos-js`（3.x 内核 + 2.x 风格 API），`globalThis.cc` 上**没有** `EditBox` / `UITransform`（真机 logcat：`EditBox=undefined,UITransform=undefined`，而 `Widget/Label/Button/Component/instantiate` 有） | 不查 cc 类名：EditBox 用 `this.txtAccount.constructor`、尺寸用 `node._uiProps.uiTransformComp`、Label/Widget 按能力或 `cc.Widget` 认 |

另外：`「账号：」` 不是场景根的兄弟节点，而是 `txtAccount` **内部**的子 Label（克隆后密码框里也多出一份）；
框加宽到 420 后会压在占位文字上，故按文案认出来隐藏（排除占位 Label 本身）。

#### 1.2.2 代码结构

`LogInTest.onLoad` 里插一句 `this.__htBuildLogin()`，一次做完：

1. **隐藏** `svrList`（开发服列表）与 `txtPar`（票据载体，不给人看）。
2. **克隆 `txtAccount` → `txtPassword`**：同输入行为，`inputFlag = EditBox.InputFlag.PASSWORD`（引擎
   `_updateLabelStringStyle` 里 PASSWORD 走「●●●」掩码），放在账号框下方 56px。
3. **克隆 `btnLogin` → `btnRegister`**：两按钮 ±56 并排；注册按钮 `clickEvents` 清空（克隆来的指向
   `onEnterGame`），改挂 `TOUCH_END → __htRegister`。
4. **`lbError` 复用**：服务端把中文提示直接放进 `msg`，客户端原样显示（8 秒后自动消失），并强制红色。
5. **`__htLayout(pass)`** 幂等布局：onLoad 一次 + 下一帧一次。
6. **「记住密码」勾选 + 回填**（Batch 20K）：见 §1.2.3。

`onEnterGame` 被改名成 `__htEnterOriginal`（原逻辑一字未动），新的 `onEnterGame` 只有一句
`return this.__htLogin()`——所以**任何**走到「登录」的路径（点按钮、回车、旧代码调用）都先过服务端校验。

#### 1.2.3 记住账号密码（Batch 20K）

需求：登录成功后把账号和密码存本地，下次打开自动填好，点「登录」即可；
「记住密码」勾选**默认勾上**。

| 项 | 实现（`tools/realdevice/patch-login-ui.py` 的 `__ht*`） |
|---|---|
| 存储 | `cc.sys.localStorage`——官服 `LogInTest.onLoad` 本来就是 `h.localStorage.getItem("lastAccount")`（`h` = `cc.sys`），本批沿用同一个存储；`__htStore()` 取不到就退化成「不记」，**不影响登录** |
| 键 | `ht20kRem`=`1`/`0`（**缺省=勾上**，老包升级上来也是勾上）；`ht20kPw.<accId>`=明文密码；`ht20kLast`=上次成功的账号 |
| 写盘时机 | 只在本批 HTTP `/api/account/login`、`/api/account/register` 返回 `ok:true` 之后（`__htSavePw`）；失败不写；取消勾选立刻删掉当前账号那一条 |
| 回填时机 | `__htBuildLogin()` 里 `scheduleOnce(…,0)` 那一趟（`__htRestorePw`）——官服 `onLoad` 末尾才把 `lastAccount` 写进 `txtAccount`，早于它回填会被覆盖 |
| 账号框 | 仍由官服那条 `lastAccount` 负责；`ht20kLast` 只是兜底（`lastAccount` 丢了也能填回去），填完**不自动登录** |
| 勾选控件 | 克隆 `btnLogin`（清 `clickEvents`）⇒ 300×44 的「[x] 记住密码」，点一下切 `[ ]`；方框刻意用 ASCII，避免字体缺字形 |
| 布局 | 勾选行在按钮下方 46px（`ay-160`）；**错误行挪到账号框上方（`ay+60`）**——720×1280 上原来的 `ay-162` 会被挤出屏幕 |
| 安全 | 明文密码只落**设备本地**；服务端票据模型一字未改（32B 随机 / 5 分钟 / 一次性 / 绑 accId） |

> 换账号登录：存的密码按账号分开存，只有「这个账号存过」才回填；
> 没存过的账号不会拿别人的密码去试（避免一次无谓的错密计数）。

### 1.3 中文错误提示

客户端不做文案映射，直接用服务端回的 `msg`：

| code | 提示 |
|---|---|
| `BAD_ACC` | 账号格式不对：3-16 位字母或数字 |
| `BAD_PW` | 密码格式不对：6-32 位 / 两次输入的密码不一致 |
| `ACC_EXISTS` | 账号已存在 |
| `NO_ACCOUNT` | 账号不存在 |
| `WRONG_PW` | 密码错误（附 `triesLeft`） |
| `LOCKED` | 密码错误次数过多，账号已临时锁定（附 `lockLeftSec`） |

## 2. 接口：HTTP，不新开 C2S 号

### 2.1 为什么选 HTTP

| 方案 | 客户端改动 | 代价 |
|---|---|---|
| **新开 C2S 号（如 C2S_2001）** | 要在 `NetClient` 里加发送点 + 在 msgmap/proto 里加类型 | 协议表是官方 1.0.486 冻结数据（`proto/hot` 由官方包反解），加号要动覆盖率门禁基线（handlers 1065 / sends 1201），且 `check-proto-compat-full` 会红 |
| **复用 C2S_1 的 `token` 字段放密码**（16B 改放**票据**，见 §2.3） | 服务端 C2S_1 里判密码 | C2S_1 失败只能回 code，客户端 `LoginManager._onLoginRsp` 只认 -4/-8/-13/-15 几个固定文案；且注册是新语义，塞进登录帧很别扭 |
| **HTTP（本批选的）** | 客户端本来就带 `HttpUtils.requestByPost`（`client-hot/HttpUtils.ts:102`），native 下 `XMLHttpRequest` 由 `jsb.XMLHttpRequest` 提供（`assets/jsb-adapter/web-adapter.js`） | 无 —— 与游戏/资源共用 9100 端口 |

另一个决定性理由：**登录界面在 WS 建连之前**。`LoadingUI.onLoad` 才 `connect(ip)` 并 `loginPreCheck()`，
而那时玩家已经在 loginTest 里输完账号和密码了；HTTP 天然就在这个位置。

### 2.2 路由

挂在 `wss._server` 的 `request` 事件最前面（`server/src/core/resproxy.ts` 的 `setApiHandler`），
与 `/remote_data`、`/remote_res` 同一个端口：

```
POST /api/account/register  {accId, pw, pw2?}   -> {ok, code, msg, accId, legacyAdopted, ticket?}
POST /api/account/login     {accId, pw}         -> {ok, code, msg, accId, legacyAdopted, ticket?, triesLeft?, lockLeftSec?}
GET  /api/account/ping                          -> {ok, code:'OK', msg:'pong'}
```

业务失败一律 **HTTP 200**（客户端 `HttpUtils` 对非 200 走 `onerror` 分支，拿不到 body），
成功与否只看 body 的 `ok` / `code`。body 上限 1KB。

### 2.3 登录票据（Batch 16B，WS 登录必须验票）

HTTP 成功（注册/登录）的 body 多一个 `ticket`：

```json
{ "ok": true, "code": "OK", "accId": "alice", "ticket": "<64 位 hex>" }
```

| 规则 | 实现 |
|---|---|
| 随机性 | `randomBytes(32).toString('hex')`（32 字节 → 64 位 hex） |
| 存放 | **只在服务端进程内存**（`core/accounts.ts` 的 Map）；不落 `world.json`、不进日志/`traffic.jsonl` |
| 绑定 | accId（他人票据 → `WRONG_ACC`） |
| 时效 | 5 分钟（`TICKET_TTL_MS`） |
| 一次性 | C2S_1 消费后置 `usedAt`，第二次 → `USED`；同一条连接重发 C2S_1 幂等放行 |
| 客户端携带 | Patch L 把票据写回隐藏 `txtPar` 第 2 段；官方 `onEnterGame` 解析后写 `PlatformManager.token`，`NetClient.loginCheckReq` 原样带进 `C2S_1` 的 `LoginAuthReq.token`（field 2）。**NetClient 零改动** |
| 服务端校验 | `modules/auth/index.ts` C2S_1：`accounts[accId]` 存在（已设密）→ `consumeLoginTicket`；失败回现有 `-4` 并 `ws.close(4001)`。未设密的老号不拦（首登设密） |
| 重连 | C2S_35 也验票（否则可跳过 C2S_1）；登录成功后同一张票给 24h 重连窗口、滑动续期；未登录过的票仍 5 分钟 |
| 测试开关 | `ALLOW_TICKETLESS_LOGIN=1` 仅隔离实例；线上 compose 显式 `"0"` |

**为什么复用 C2S_1 现有字段而不是新开协议号**：`LoginAuthReq` 本来就有 field 2（客户端 `loginCheckReq` 一直在发
`PlatformManager.token`，只是打包补丁里预填的是 `tok`）。复用它不动 proto/msgmap/覆盖率基线，
客户端只需在 HTTP 成功后改写这个值。

## 3. 存档：world.json 顶层 `accounts`，不上 SQLite

```jsonc
"accounts": {
  "alice": {
    "accId": "alice", "algo": "scrypt",
    "salt": "<16 字节 hex>", "hash": "<32 字节 scrypt hex>",
    "keylen": 32, "N": 16384, "r": 8, "p": 1,
    "createdAt": 1796513772125, "updatedAt": 1796513772258,
    "lastLoginAt": 1796513772199, "failCount": 0, "lockUntil": 0
  }
}
```

**为什么不上 SQLite**：本服是单进程单文件存档（`core/store.ts` 的 `World` 已是原子写 + 1s debounce +
rename 换名），再加一个数据库只增加部署面（备份/回滚/容器卷/迁移脚本），而全服账号量级是「几十个」。
`accounts` 与 `players` 在同一个文件里，天然满足「备份一个文件 = 备份全部」。

**密码只存哈希**：`node:crypto` 的 `scryptSync(pw, salt, 32, {N:16384, r:8, p:1})`，16 字节随机盐，
比对用 `timingSafeEqual`。明文密码只在 `accountapi.ts` 的一次函数调用栈里存在，**不进日志、不进存档、
不进 traffic.jsonl**（单测 `test/unit/accounts.test.mjs` 与 `test/unit/account-api.test.mjs` 都断言了这一点）。

## 4. 规则

| 项 | 规则 |
|---|---|
| 新注册账号 | 3–16 位字母数字（`^[A-Za-z0-9]{3,16}$`） |
| 密码 | 6–32 位、不含空白 |
| 登录用账号 | 放宽到「非空、≤32、不含 `&`」——老账号 `p1` 只有 2 位 |
| 防爆破 | 同一账号连续 5 次错密 → 锁 5 分钟；锁定期内**正确密码也拒绝**；成功登录清零计数 |
| 锁定粒度 | 按账号，不连坐（锁了 alice 不影响 bob） |
| 顶号 | 照旧：同角色新连接进来时旧连接收 `S2C_36 it=2` 自己断（`core/multiplayer.ts` 的 `kickSameRole`，本批未改） |

## 5. 老账号迁移

**规则：没有密码的老账号，第一次用该账号名登录时，输入的密码即设为它的密码。**

判定「老账号」的唯一依据是 `world.json` 里 `players[].accountId` 有角色、且 `accounts` 表里没有该账号。
设密后写 `migratedFrom: "legacy"`，此后再登录必须用同一密码。

注册通道对老账号同样放行（`p1` 只有 2 位，不满足新号 3 位下限），效果与首登设密相同。

### 5.1 当前线上（hardtime-v01）的老账号清单

部署前实测 `/vol2/hardtime-v01/data/world.json`（5 个角色、4 个账号）：

| 账号 | 角色 | 等级 | 地图 |
|---|---|---|---|
| `v01` | v01hero | 2 | m1003 |
| `v09` | 闫天寿 | 1 | m1001 |
| `p1` | 天使宜年 | 4 | m1001 |
| `b15bchecknij4g` | b15bnij4g / b15darnmum | 1 / 1 | m1001 |

> `b15bchecknij4g` 是 Batch 15B 验收脚本造的号，不是真人；它的两个角色保留，
> 真要登录就用该名字 + 自定密码首登设密。
> 仓库里的 `server/data/world.json` 夹具是 `test1`（2 角色）/ `test2`（1 角色），同样适用本规则。

## 6. 测试

| 层 | 文件 | 覆盖 |
|---|---|---|
| 纯单测 | `test/unit/accounts.test.mjs`（17 项） | 格式、加盐哈希、注册、登录、锁定、按账号隔离、老号迁移、枚举 |
| 票据纯单测 | `test/unit/login-ticket.test.mjs`（10 项） | 无票/错票/过期/复用/他人票据、32 字节随机、5 分钟票期、C2S_35 的 24h 重连窗口 |
| 接口 e2e | `test/unit/account-api.test.mjs`（12 项） | 真起服 + 真 HTTP：注册/重复/不一致/格式/登录/不存在/老号首登/锁定/404/405/坏 JSON/资源代理不受影响/日志无明文 |
| 客户端补丁 | `test/unit/login-ui.test.mjs`（**16 项** = 16C 11 + 20K 5） | 从真 bundle 切出 `__ht*` 方法体，用假 `cc`（含 `cc.sys.localStorage`）跑真逻辑：建 UI、拦非法输入、发对接口、显示服务端 msg、不自动选角、**记住/回填/取消勾选**。Batch 20K 还做了「坏样本必红」反证（抽掉 `__htSavePw` ⇒ 4 红、抽掉下一帧 `__htRestorePw` ⇒ 3 红，见 `/workspace/.tmp/20k/negative/`） |
| 主循环 | `tools/loops/scenarios/l13-register-login.mjs` | 注册→重复拒→错密拒→登录→C2S_1 空列表→建角→进 m1001→S2C_4→刷怪→存档对账→哈希落盘 |
| 隔离端到端 | `tools/check-account-e2e.mjs` + `tools/run-account-e2e.sh`（39 项） | 上述全部 + 真 WS 验票（无票/错票/他人票/复用/老号设密后无票）+ 老号迁移角色不丢 + 顶号 S2C_36 + 票据不进日志/抓包/存档 |

跑法：

```bash
node --test test/unit/accounts.test.mjs test/unit/login-ticket.test.mjs test/unit/account-api.test.mjs test/unit/login-ui.test.mjs
LOOPS_TMP=/workspace/.tmp/b16b/loops node tools/loops/run.mjs --only L13
bash tools/run-account-e2e.sh          # 隔离端口 9357，产物在 /workspace/.tmp/b16b/acc-e2e/（脚本内 ALLOW_TICKETLESS_LOGIN=0，验真票）
```

## 7. 打包

```bash
# 通用包（不自动登录、不自动选角）
python3 tools/release/build-apk-1b.py --no-auto-enter --account '' \
  --server '<IP:PORT>&tok&xgame&1' --cdn 'http://<IP:PORT>/' \
  --out <产物路径>
```

`--no-auto-enter` 同时做两件事：不打 Patch J（自动点登录）、不打 Patch K（自动选第一个角色），
Patch L 再把 `enterRoleDlg` 保持官方形态 —— 所以**登录后看到的是官方选角页**。

Batch 16B 起 Patch L 还会在 HTTP 成功后把票据写回隐藏 `txtPar` 第 2 段（见 §2.3），
所以**必须用本版重打的包**：16A 的包没有这段逻辑，连线上会收到 `S2C_1 -4`。
本批产物在 `/workspace/.tmp/b16b/apk/hardtime-generic-{lan,public}.apk`，md5 见同目录 `MD5.txt`。

`--no-login-ui` 可退回官方 loginTest 原样（排查用）。

Batch 20K 起 Patch L 还会读写 `cc.sys.localStorage`（见 §1.2.3），所以 20K 的包在 16C 包基础上多一段
「记住密码」逻辑；产物与 md5 见 `/workspace/.tmp/20k/apk/MD5.txt`。**服务端零改动**（票据模型不变），
所以只发包、不重新部署。

## 8. 客户端依据（文件 + 行号）

| 结论 | 依据 |
|---|---|
| 登录界面是 `loginTest` 场景 | `client-hot/PreLoading.ts`：`h.isLocalTest()?p.enterScene(d.loginTest)`；`client-hot/NativeLogin.ts` `nativeInited()` 同款分支 |
| 点登录后进 main 场景 | `client-hot/LoginTest.ts` `onEnterGame` 末尾 `h.isNative&&I.isLocalTest()?e.includes("192.168")?L.enterScene(v.main):L.enterScene(v.hot):L.enterScene(v.main)` |
| 选角页由 `enterRoleDlg` 决定 | `client-hot/LoginManager.ts:102-106`：`l.selectedRoleList.length>0?showDlg(HomeEnterDlg):showDlg(CreateRolesDlg)` |
| C2S_1 带 accId + 票据 | `client-hot/NetClient.ts` `loginCheckReq()`：`t.accId=j.accountId`、`t.token=j.token`（field 2；Patch L 写回 `txtPar` 第 2 段后由官方 `onEnterGame` 填进 `PlatformManager`） |
| 顶号是客户端自己断 | `client-hot/NetClient.ts` `netFun[S2C_36]`（it=2 时 `disconnect()`） |
| HTTP 客户端能力 | `client-hot/HttpUtils.ts:102` `requestByPost`；native 的 `XMLHttpRequest` 来自 `assets/jsb-adapter/web-adapter.js`（`jsbWindow.XMLHttpRequest = jsb.XMLHttpRequest`） |
| 引擎类都在 `cc` 上 | `assets/src/cocos-js/cc.js`：`t({Node:Cg,BaseNode:Cg})`、`t({EditBox:d0,EditBoxComponent:d0})`、`t({Sprite:Ux,SpriteComponent:Ux})`，并 `n.cc=r` |
| EditBox 自动建 label | `cc.js` `_updateTextLabel`/`_updatePlaceholderLabel`：缺 `TEXT_LABEL`/`PLACEHOLDER_LABEL` 子节点时自动 `new Cg(...)` 并 `addComponent(FO)` |

## 9. 已知边界

1. **没有「确认密码」第二个输入框**：任务书说「注册可再要求确认密码」，
   客户端目前把同一个值同时当 `pw` 与 `pw2` 发（服务端 `pw2` 校验是有的，接口层已支持），
   界面上没有第二个框。加第三个 EditBox 需要再挪一次按钮/输入框布局，本批按「风格简单即可」先不加。
2. **`svrList` 服务器列表没动**：本服单服，列表在 `loginTest` 里默认收起（`svrNode.active=false`），保持原样。
3. **改密码/找回密码没做**：没有邮箱/手机绑定，忘了密码只能由管理员改 `world.json`。
4. **WS 的 C2S_1 已补票据校验（Batch 16B）**：HTTP 注册/登录成功发一次性票据（32 字节随机、5 分钟、绑 accId），
   客户端 Patch L 写回隐藏 `txtPar` 第 2 段，官方 `onEnterGame` 把它填进 `PlatformManager.token`，
   `C2S_1` 原样带上；服务端对**已设密**的账号强制校验，失败回 `-4` 并关连接。C2S_35 重连同样验票
   （登录后 24h 重连窗口）。未设密的老号仍可首登设密，这是有意的迁移口子。
   **仍挡不住的**：票据本身是 bearer 凭证——能读到 HTTP 响应/链路的人可在 5 分钟内抢用一次；
   彻底解决要上 TLS（下一条），本批不做。
5. **HTTP 是明文**：与游戏 WS 一致（本服本来就是明文 ws），公网部署时密码在链路上是明文传输。
   要上 TLS 需要给 9100 加证书并改客户端 `wss://` 分支（`client-hot/MySocket.ts` 对域名形式才用 wss），本批不做。

## 10. 公网入口 8817（Batch 16B 更正 16A 的误判）

16A 的 `docs/playtest-5p.md` 写过「8817 没有服务在监听」，**这是错的**：

- 8817 不是 fn36 本机监听的端口，而是**阿里云 frps（47.238.240.32）上的远端端口**；
- fn36 宿主的 frpc（`~/.config/frpc-hardtime.toml`，`127.0.0.1:9100 → remotePort 8817`）负责转发，进程正在运行
  （2026-12-06 实测 `pgrep -af frpc` 有 `frpc-hardtime.toml`；fn36 本机 `ss -lnt` 只有 9100，符合「本机不监听 8817」）；
- 公网打不开的真正原因是**阿里云服务器 hk2 的 ufw 未放行 TCP 8817**（不是安全组：安全组那条早已放行）：
  从公网连 8817 是超时（不是 connection refused），符合「防火墙丢包」而不是「frps 没开」。
  Muse 已在 hk2 执行 `ufw allow 8817/tcp`（注释 `hardtime-v01`）。
- 公网链路 = **阿里云安全组 + hk2 ufw** 两道都放行 8817；现已全部打通。
- 验收：从 fn36 经公网 `curl -s http://47.238.240.32:8817/remote_data/config.ver` 返回 `94730`；
  DSH 侧同样实测 HTTP 200 / `94730`。**公网通用包可用**。

> 本仓库不改安全组、不动 hk2（ufw 规则由 Muse 手工加）；也不读 frpc 配置里的密钥。

## 11. 登录页代码落在哪一层（Batch 20K 结论：APK 内，改它必须重打）

| 问题 | 结论 | 依据 |
|---|---|---|
| 16A/16C 的界面代码在哪 | **APK 里的 `assets/update_res/assets/script/index.js`** | `tools/release/build-apk-1b.py:89`（取 hotfix 的 index.js）、`:107-123`（Patch L 注进同一个文件）、`:177`（update_res 整树写进 APK 的 `assets/update_res/`） |
| 能不能走热更 | **不能** —— 1B 自包含包把热更通道关死了 | `build-apk-1b.py:33-37`：`var hotUpdateSearchPaths = null;` + 无条件 `jsb.fileUtils.setSearchPaths(["@assets/update_res/",…])`，不再读 `jsb.sqlite` / `localStorage["HotUpdateSearchPaths"]`。`client-hot/HotUpdate.ts:1` 的 `finishUpdate()` 是全库唯一写这个键的地方，而 Patch H（`build-apk-1b.py:41,100`）让 `isLocalTest()` 分支直接进 `main`，热更场景根本不跑 |
| 能不能服务端下发 | **不能** | `server/src/core/resproxy.ts:46-47` 的 `/remote_data`、`/remote_res` 只代理官方**资源**（图/表/音频），客户端没有任何「从服务端取 JS 再执行」的通道 |
| 改场景资源行不行 | 行，但一样要重打 | 场景 import JSON 索引互指（`backups/official-full-20261123/files/update_res/assets/resources/import/05/050a687e4.json`），且同样打在 APK 里 |

**结论**：这次只能走「重打通用包 + 朋友们装一次」；服务端不改、不部署。若以后要真正免重装，
必须在包里改成「优先加载可写目录里的 update_res（带 manifest 校验与回滚）」，那是另一批的事（本批不做，避免引入黑屏风险）。
