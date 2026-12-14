# 功能开放时间线矩阵（feature-unlock）

> batch35 只读审计（2026-12-14）。不改 server/src/ 业务代码；本文件只登记证据与建议处置，不构成已修复。
> batch38：收尾剩余域已落地并全量终态分类——活动窗 type3 十八行（SYSOPEN_ACT_GATES+checkActWindow，activityOpenTimeData 权威窗）、1~20 级 B 类入口、>20 级余项、type9 外域三行、422 双用途分流、761 双判；C 类纯展示/1级无区分度、冻结（跨服/充值/FU-006 type8）、死引导 FU-008 登记。统计见 §9。
> batch37：高等级域已落地（大秘境60/竞技场40+开服3天/神器45/合成50/圣铸50/坐骑30/天赋9+页签/团本40，见各行 batch37 标记与 §8-9）。
> batch36：已建服务端门禁基础设施（core/sysopen.ts checkSysOpen + handler→so_ 映射注册表 SYSOPEN_GATES，router 注册时包装拦截）并落地首批五域（见各行 batch36 标记与 §8）。开服时间已持久化 world.openServerTime 并经 S2C_1/S2C_2 openTime 下发真实值。
> 客户端真源：`client-hot-486/SysOpenManager.ts:checkCfgCondition` + `server/data/config/SystemOpenData.txt`（119 行 so_*）；引导层 `GuideData.txt`（40 组）+ `GuideData2.txt`（141 步）+ `GuideManager.ts:getTriggerResult/getCheckResult/checkShowGuideById`；次级门槛 `TalentOpenData.txt`、`FubenConfig.txt:conditionMagicList`、`FuWenData.txt:playerLv`、`FamilyConstData.txt`。
> 服务端现状：登录不下发任何 so_*/sysOpen 字段（auth/index.ts S2C_1/S2C_3 只有 lv/attrs 等），客户端靠 playerData.level/high-bit 自行计算；服务端无 checkCfgCondition 等价统一校验（详见 §3）。

## 1. 判定机制总览

### 1.1 SysOpenManager.checkCfgCondition（权威入口显隐 + 点击拦截）

`SysOpenManager.ts` `checkCfgCondition(id)` switch(openType)：

| openType | 服务端等价 | 客户端判定 | 本表行数（2026-12-14 实测 config） |
|---|---|---|---:|
| 1 | F_PlayerLv 等级 | `playerData.level >= openPars[0]` | 93 |
| 2 | 等级+开服天数 | `level>=pars[0] && getOpenServerDay()>=pars[1]` | 2（so_arena 40;3、so_lunzhihuodong 5;8） |
| 3 | 等级+开服绝对时间窗 | `level>=pars[0] && svrNow∈opentime[0..1]`（pars[1]>0 时按开服偏移）；运营活动窗 | 20 |
| 4 | 开服天数窗 | `getOpenServerDay∈[pars0,pars1]` | 0（无行） |
| 5 | 等级+创角天数 | `level>=pars[0] && getDaysNum(roleCreateTime)>=pars[1]` | 0（无行） |
| 6 | 任务已完成 | `hasFinishTask(pars[1])` | 0（无行） |
| 7 | 任务已接/已完成 | `getTaskById(pars[1]) \|\| hasFinishTask(pars[1])` | 0（无行） |
| 9 | 外域等级 F_V1PlayerLv | `getNetValue(net_tbc_lv)>=pars[0]` | 4（so_xingtu/so_tbctianfu/so_tbclunzhihuodong=1、so_anyingzhizhan=20） |
| 8 | ★未实现 | checkCfgCondition 无 case 8 → 恒 false | 1（so_lierenbuji，见 §2.2） |

入口显隐分工（与协议门禁必须分开看）：
- `CheckSysOpen.ts:checkSys()`：`node.active = isOpenById(sysOpenId)`（按钮显隐）。
- `CheckSysOpen.ts:onClickHandler`：未开时弹 `cfg.desc` 后 return（UI 层拦截，不发协议）。
- `SysOpenManager.checkViewIsOpen(view, tab?)`：按 cmd/view 名匹配行，未命中回落递归 `checkViewIsOpen(view,null)`；命中且未开 → 弹 desc/false。**这是弹窗级门禁，仍只在 UI 线程。**
- `DamijingBtn.ts` 等：打开大秘境前额外判 `checkSysIsOpen('so_damijing')`（openPars1[0]<=level，冗余）。
- 字段补充：`pids`（渠道过滤，空=全渠道）、`kuafuOpen`（跨服屏蔽，isKuafuShield）、`activityId`（活动窗，openAllSystem 跳过）、`opentime`（type3 时间窗）、`needRecord`（开启记录）、`parentId`（本表 119 行全空）、`needOpen`（全空）、硬编码特判：so_zhanling/so_zhiyezhanling/so_tbclunzhihuodong/so_lunzhihuodong/so_shoutongjingzhu 另读本地 hdView/zhanlingOver 状态（SysOpenManager checkCfgCondition 头部）。

触发器（等级变化/开服天数/任务状态变化时刷新 isOpen）：`triggerByLv`（type 1/2/3 且 level==pars[0] 精确等值才开，跨级补开靠 initDatas 全量重算）、`triggerByTbcLv`（type9 >=）、`triggerByOpenDay`（type2/4/5）、`triggerByTask`（type6 已完成 / type7 已接取）、`triggerByTimeQuJian`（type3）。服务端无对应推送，客户端本地计算。

### 1.2 Guide 引导层（不是门禁，是到达提醒）

`GuideData.txt` 组触发 `GuideManager.getTriggerResult` 按 trigger 首段类型分派（数值枚举未在客户端明文定义，按行为推断）：

| trigger 首段 | 语义（客户端行为） | 代表行 |
|---|---|---|
| `1:1#N` | 等级到达事件（LvChange：1==mode 时 level==N 触发） | welcome `1:1#1`、food `9:10`+check `3:1#9`（9 级）、baoshi `1:1#20`（20 级） |
| `4:TZxxx/BLTZxxx` | 打开指定 Dlg 事件（OpenDlg；checkGroup `1:任务#1`=任务状态校验） | cangpin TZ009、talent TZ005、xiyou TZ010 |
| `8:...` | 关闭指定 Dlg 事件（CloseDlg） | cangpin2/feijie2/talent2 同上任务链 |
| `6:TMxxx` | 任务进行/完成事件，按 race 选 TM/BLTM 变体（TaskDo/TaskFinish，e[race-1]） | equip（6 个种族首任务）、qianghua TM10030031、jingzao TM10050032 |
| `0:`（空） | 创建即触发（checkGroup 有值则仍需通过任务/等级校验） | setskill、branchTask、qiangzhirenwu、fuwen（见下） |

`checkShowGuideById` 前置：`minLv<=level<=maxLv` 且 checkGroup 全过（类型 1=任务状态、3=等级）才 show。**Guide 只决定是否播放引导动画，不决定功能可用性**；删/跳过引导不解锁任何功能。GuideData2.txt `lvlimit` 列脚本步进一步无 lvlimit 填充（fuwen/baoshi 步全空）。

特例登记：
- `baoku/baoku2/gouhuo/xunlianying/huozhan/huozhan2/jianyu` minLv=maxLv=999999 → 实际不可达（checkShowGuideById 恒 false），属死引导行（疑旧版本残留）；对应功能以 SystemOpenData 等级为准（宝库10/篝火7/训练营7/货栈16）。
- `fuwen` 组（GuideData `0:` 空触发，doThing `1:fuwenCall1`）：GuideData2 fuwenCall1→4 步依次指向 MainBottom Toggle2 → RoleInfoUI Toggle3 → `RoleSkillView/offset/nodeFuwen/button_fenwen` → `FuwenCallDlg/button_gold`（手动抽奖钮）。**空触发意味着引导层不限级**：35 级前玩家理论上会被导到 nodeFuwen 节点，但该节点 `RoleSkillView.onLoad` 按 so_fuwen（35 级）显隐（见 §2.1），引导链在 35 级前断在 Toggle3/节点不可见处（引导目标不可达时的表现未在本批真机验证，列风险）。功能开放权威仍是 so_fuwen=35。
- `baoshi` 组（`1:1#20` 等级事件 + check `3:1#20`）：20 级到达即播「恭喜开启宝石系统」，与 so_baoshi=20 一致，是新手期时间线里的正确锚点（对照符文 35 级）。

### 1.3 次级/副本级门槛（不在 SystemOpenData 内）

| 来源 | 字段 | 语义 | 证据 |
|---|---|---|---|
| TalentOpenData.txt | vocation→sort/openLv 三页 | 天赋页签逐页开放：三职业系排序 + openLv=[1,16,999]（第1页 1 级、第2页 16 级、第3页 999=未开放） | 全 10 职业同口径 `1;16;999`；客户端 RoleSkillView/VocationTalentView 按 vocation 读 |
| FubenConfig.txt | conditionMagicList=checkLv/checkLv1 + conditionMagicPars | 每副本独立等级门槛（与 so_fuben=10 入口级分开） | fmt1001=5、f1001=10、f1002=15、f1003=20…递增至 f1011=52；ReqLv 列为推荐/准入参考（1,10,15…） |
| FuWenData.txt | playerLv | 每枚符文激活所需角色等级（全表 1200 行恒 35） | 与 so_fuwen=35 双保险（见 §2.1） |
| FamilyConstData.txt | createLv=1 / applyLv=2 / joinLevel=1,10,20,30,40,50 / createZhuanShengLv=10 | 公会建会/申请/加入列表等级线（与 so_family=14 不一致） | 服务端 gsCreateGate 读 createLv=1（guildskill.ts:289）；客户端入口 so_family=14 级 |
| SkillData.txt | roleLv（每技能行） | 单技能学习/升级所需角色等级 | 客户端 SkillInfoDlgUI.onSkillUpBtnClick 判 level<roleLv 弹 skill_tips_5；服务端 182 已校（skillup.ts:73） |

## 2. 重点：符文（so_fuwen）确证

### 2.1 开放条件：角色等级 35 级（非任务、非职业）

| 路径 | 证据 |
|---|---|
| SystemOpenData so_fuwen 行 | `openType=1 openPars=35 desc=当角色到达35级开启 cmd=show,FuwenCallDlg foretellSort=35 finishCondition=F_PlayerLv/35`（表名 SystemOpenData.txt 第 so_fuwen 行） |
| 客户端入口显隐 | `RoleSkillView.ts:onLoad` `nodeFuWen.active = playerData.level>=Number(getSysCfgById('so_fuwen').openPars[0])`；tipsNode 取反。`SkillInfoDlgUI.ts:showSkillFuwen` `isOpenById('so_fuwen') && checkSKillIsUnlock(skillId)` 才发 C2S_983。 |
| 召唤入口 | so_fuwen.cmd=`show,FuwenCallDlg`（符文召唤弹窗）；CheckSysOpen 点击拦截未开时弹 desc「当角色到达35级开启」不发协议 |
| 技能内符文面板 | SkillInfoDlgUI 节点符文区受 showSkillFuwen 门控；FuwenItemInfoDlg/FuwenActivateDlg/FuwenItemUpDlg 在面板内分派（status 0/1→激活、2/3→信息、4/5→提升） |
| 引导链 | GuideData fuwen 组 + GuideData2 fuwenCall1→4（见 §1.2），触发 `0:` 空 → 不限级播引导，但节点显隐由 35 级决定 |
| 每符文行门槛 | FuWenData.txt playerLv 全表 35（1200 行分布 {35:1200}） |
| 职业门槛 | 无。FuWenData 无 vocation 列；FuwenCallDlg 按奖池走（两级加权，§fuwen.ts 头），服务端注释「抽奖不做职业过滤（pool.vocation 只回显）」——职业差异在奖池构成而非开放条件 |

结论：**符文召唤（981/982）与技能符文面板（983-988/990）在客户端口径均为 35 级开放**；用户「20 级之前没开放」方向正确且更晚（实际 35 级）。所谓服务器侧「全开放」= 服务端不校验（除 984 一道行级校验），且客户端只要绕过 UI 直发协议即可通（见 §3 分类）。

### 2.2 异常行（登记，不在本批改）

- `so_shengzhu`（圣铸）：openPars=50 但 desc/foretellDes2 写「60 级开启」。**batch37 已核定口径**：`SysOpenManager.checkCfgCondition` 的 type1 只读 `openPars[0]`（client-hot-486/SysOpenManager.ts），故入口权威=50；`ZhanLuManager.isShengZhuOpen()`（RoleInfoView 页签第二层显隐）为 `level>=60 || level>=55 && 选中角色有60`，属 UI 显隐层非协议门禁。服务端以 so_shengzhu=50 挂 1261-1272，页签第二层以 `checkShengZhuOpen` 纯判定登记（不拦协议）。FU-007 → FIXED_VERIFIED。
- `so_lierenbuji`（猎人补给）：openType=8，checkCfgCondition 无 case 8 → isOpen 恒 false，desc 写「5 级开启」、openPars=5;TM10050032（疑似旧任务型 openPars 残留格式）。客户端入口恒关（CheckSysOpen 不显、点击弹默认「功能尚未开启」）。服务端 handler（hunter 族）现状见 §4 逐行（无等级校验属预期内：客户端自带死门禁，服务端按任务 TM10050032 自行判断即可，见建议处置）。
- `so_qrduihuan` 等活动行 type3 的 openPars 第二段为开服天数门槛（5;8=5 级+开服第 8 天起），与 opentime 绝对窗叠加（checkCfgCondition case3 分支内 g>0 按开服偏移校验）。

## 3. 服务端现状总判

1. **登录下发**：S2C_1（authPlayer auth/index.ts:87-108）与 S2C_3 LoginPlayerRes（auth/index.ts:166-280）均**不含** so_*/sysOpen/openAllSystem 任何字段（全 server/src 搜 `openAllSystem`=0 命中）。玩家 lv 由 World.create() lv:1（core/store.ts:1079-1106，tasks:[]、acceptable:['TM1001002']）下发，S2C_4 openTime=now → 客户端开服天数恒第 1 天。**所以不存在「服务端下发全 true」开关；客户端 SysOpenManager 在本地按 level 重算，入口在官服配置下是关的——但协议直达无服务端门禁（下条）。**
2. **统一门禁**：服务端没有 SystemOpenData.openType 等价实现。仅分散工具：`mainuihand.ts:mhSysOpenLv/sysOpenById`（读 condPars 列，仅供 1051 预告/338/1833 红点展示，不拦协议）、`chenshan.ts:csOpenLv`（读 so_chenshan 18 做衬衣自动激活）、`timegift.ts` 礼包行级校验。绝大多数 handler 直发即通。
3. **逐域**（证据为 server/src 文件:符号）：
   - 符文：984 激活 `fuwen.ts:fwActivate` L481 `Number(row.playerLv)>p.lv → fail`（行级 35 已对齐）；981/982/983/985/986/987/988（bag_equip/index.ts:879-1021 注册）与 990（gm/attrstat.ts）**无 so_fuwen 等级校验**；986/988 注释（fuwen.ts:39）明示「故意不设满级门禁」（那是升阶/突破内等级，与角色等级无关，登记保留）。
   - 公会：231 建会 `guild/index.ts:585 gsCreateGate` → `guildskill.ts:289-294` 读 FamilyConstData.createLv=**1**（与客户端 so_family=14 错位）；申请 applyLv=2；其余公会 handler 无玩家等级门禁（guild.ts 仅回显 p.lv）。
   - 副本：进入 `fuben_room/index.ts:512-522 maybeLaunchRoom` 直接 enterMapAt，**不读 FubenConfig.conditionMagic=checkLv**（f1001=10 等 per-dungeon 门槛未执行）；fubenflow.ts:818 conditionPara 仅特定列表提示；801/802 大秘境成就（damijing.ts）按累计层数进度、无等级门禁。
   - 技能/天赋：182 升级 `skillup.ts:73 playerLv<roleLv 拒绝`（对齐 SkillData.roleLv）；190 方案切换 `skill_talent/index.ts:728-729` 检查 p.lv<talentUnlockLevel/openLv **仅 log 仍回 code 0**（软门禁，TalentOpenData 1/16/999 未硬拦）。
   - 商城/外观/交易：拍卖行（shop/auction.ts 等级 0 命中）、幻化/称号、银行、好友（social/chat.ts、liaotian.ts 0 命中）均无等级门禁（入口级）。
   - 坐骑/宠物/助战：684/682/683（mounts.ts 只按拥有 id）、944-948/1839-1841（partner.ts）无玩家等级门禁；坐骑升级只校验坐骑自身等级上限。
   - 宝石/神器/合成：宝石（shared/equip/baoshi.ts 无 p.lv 校验）、神器 2071 族（bag_equip/shenqi.ts 无 p.lv，客户端 ShenQiManager.initData 靠 so_artifact 自判）、合成（blacksmith/forge.ts 无 p.lv）均无门禁。
   - 活动：activity/index.ts、lunzhi.ts、hunter.ts 等 p.lv 检查 0 命中；靠 opentime 窗口（如 newyearactivity.ts:57 读 SystemOpenData 第二段秒）与活动自身台账防重，非等级/任务门禁。so_arena（type2 40 级+开服 3 天）竞技场 handler 无双校验。
   - 衬衣为唯一按 SystemOpenData 行硬对齐的正例：csOpenLv 读 so_chenshan condPars 默认 18（chenshan.ts:184-203），与客户端 18 一致。

## 4. 时间线矩阵（按开放条件排序，每功能一行）

> 每行：功能名（so_id）| 等级/条件 | 客户端证据（表行+关键字段） | 服务端现状 | 建议处置（分类：A 已对齐 / B 全开放应加门禁 / C 客户端自带门禁服务端无需管）
| 功能 | 开放条件 | 客户端证据 | 服务端现状 | 分类 |
|---|---|---|---|---|
| 好友（so_friend）| 1 级 | SystemOpenData.txt:so_friend openType=1 openPars=1 cmd=show,FriendsDlgUI | 无服务端门禁（入口级 so so_friend 未在 handler 校验；登录不下发开关） | B |
| 功能预告（so_gongnengpre）| 1 级 | SystemOpenData.txt:so_gongnengpre openType=1 openPars=1 cmd=show,GongnengPreDlg | 无服务端门禁（入口级 so so_gongnengpre 未在 handler 校验；登录不下发开关） | B |
| 名人堂（so_hof）| 1 级 | SystemOpenData.txt:so_hof openType=1 openPars=1 cmd=show,HofDlg | 无服务端门禁（入口级 so so_hof 未在 handler 校验；登录不下发开关） | B |
| 技能（so_jineng）| 1 级 | SystemOpenData.txt:so_jineng openType=1 openPars=1 cmd=show,JiNeng | 对齐（技能学习/升级按SkillData.roleLv校验182；111施法无rosk-别） | A |
| 角色（so_juese）| 1 级 | SystemOpenData.txt:so_juese openType=1 openPars=1 cmd=show,JueSe | 无服务端门禁（入口级 so so_juese 未在 handler 校验；登录不下发开关） | B |
| 邮件（so_mail）| 1 级 | SystemOpenData.txt:so_mail openType=1 openPars=1 cmd=show,MailDlg | 无服务端门禁（入口级 so so_mail 未在 handler 校验；登录不下发开关） | B |
| 强化（so_qianghua）| 1 级 | SystemOpenData.txt:so_qianghua openType=1 openPars=1 cmd=show,QiangHua | 无服务端门禁（入口级 so so_qianghua 未在 handler 校验；登录不下发开关） | B |
| 商城（so_shangcheng）| 1 级 | SystemOpenData.txt:so_shangcheng openType=1 openPars=1 cmd=show,ShopDlg | 无服务端门禁（入口级 so so_shangcheng 未在 handler 校验；登录不下发开关） | B |
| 外观称号（so_waiguan）| 1 级 | SystemOpenData.txt:so_waiguan openType=1 openPars=1 cmd=show,HuanhuaDlg,tab=1 | 无服务端门禁（入口级 so so_waiguan 未在 handler 校验；登录不下发开关） | B |
| 银行（so_yinhang）| 1 级 | SystemOpenData.txt:so_yinhang openType=1 openPars=1 cmd=show,BankDlg | 无服务端门禁（入口级 so so_yinhang 未在 handler 校验；登录不下发开关） | B |
| 藏品（so_cangpin）| 5 级 | SystemOpenData.txt:so_cangpin openType=1 openPars=5 cmd=show,CangPin | 无服务端门禁（入口级 so so_cangpin 未在 handler 校验；登录不下发开关） | B |
| 城镇（so_chengzhen）| 5 级 | SystemOpenData.txt:so_chengzhen openType=1 openPars=5 cmd=show,ChengZhen | 无服务端门禁（入口级 so so_chengzhen 未在 handler 校验；登录不下发开关） | B |
| 大使馆（so_dashiguan）| 5 级 | SystemOpenData.txt:so_dashiguan openType=1 openPars=5 cmd=show,DaShiGuanDlg | 无服务端门禁（入口级 so so_dashiguan 未在 handler 校验；登录不下发开关） | B |
| 点金（so_dianjin）| 5 级 | SystemOpenData.txt:so_dianjin openType=1 openPars=5 cmd=show,DianJinDlg | 无服务端门禁（入口级 so so_dianjin 未在 handler 校验；登录不下发开关） | B |
| 分解功能（so_fenjie）| 5 级 | SystemOpenData.txt:so_fenjie openType=1 openPars=5 cmd=show,DecomposeDlg | 无服务端门禁（入口级 so so_fenjie 未在 handler 校验；登录不下发开关） | B |
| 每周挑战（so_lunzhihuodong）| 5 级 + 开服第8 天 | SystemOpenData.txt:so_lunzhihuodong openType=2 openPars=5;8 cmd=show,XunHuanDlg | 无服务端门禁（入口级 so so_lunzhihuodong 未在 handler 校验；登录不下发开关） | B |
| 冒险指南（so_maoxianzhinan）| 5 级 | SystemOpenData.txt:so_maoxianzhinan openType=1 openPars=5 cmd=show,so_maoXianZhiNan | 无服务端门禁（入口级 so so_maoxianzhinan 未在 handler 校验；登录不下发开关） | B |
| 七日签到（so_qiriqiandao）| 5 级 | SystemOpenData.txt:so_qiriqiandao openType=1 openPars=5 cmd=show,QiRiQianDao | 无服务端门禁（入口级 so so_qiriqiandao 未在 handler 校验；登录不下发开关） | B |
| 声望（so_shengwang）| 5 级 | SystemOpenData.txt:so_shengwang openType=1 openPars=5 cmd=show,ShengWangDlg,tab=4 | 无服务端门禁（入口级 so so_shengwang 未在 handler 校验；登录不下发开关） | B |
| 首充（so_shouchong）| 5 级 | SystemOpenData.txt:so_shouchong openType=1 openPars=5 cmd=show,ShouChongDlg | 无服务端门禁（入口级 so so_shouchong 未在 handler 校验；登录不下发开关） | B |
| 遗失的宝藏（so_treasure）| 5 级 | SystemOpenData.txt:so_treasure openType=1 openPars=5 cmd=show,TreasureDlg | 无服务端门禁（入口级 so so_treasure 未在 handler 校验；登录不下发开关） | B |
| 稀有Boss（so_xiyouboss）| 5 级 | SystemOpenData.txt:so_xiyouboss openType=1 openPars=5 cmd=show,XiYouBossDlg | 无服务端门禁（入口级 so so_xiyouboss 未在 handler 校验；登录不下发开关） | B |
| 变强（so_bianqiang）| 6 级 | SystemOpenData.txt:so_bianqiang openType=1 openPars=6 cmd=show,bianQiang | 无服务端门禁（入口级 so so_bianqiang 未在 handler 校验；登录不下发开关） | B |
| 功能指引（so_gongnengzhyin）| 6 级 | SystemOpenData.txt:so_gongnengzhyin openType=1 openPars=6 cmd=(空) | 无服务端门禁（入口级 so so_gongnengzhyin 未在 handler 校验；登录不下发开关） | B |
| 推荐挂机（so_tuijianguaji）| 6 级 | SystemOpenData.txt:so_tuijianguaji openType=1 openPars=6 cmd=show,TuiJianGuaJi | 无服务端门禁（入口级 so so_tuijianguaji 未在 handler 校验；登录不下发开关） | B |
| 篝火（so_bonfire）| 7 级 | SystemOpenData.txt:so_bonfire openType=1 openPars=7 cmd=show,BonFireDlg | 无服务端门禁（入口级 so so_bonfire 未在 handler 校验；登录不下发开关） | B |
| 托管挂机（so_tuoguan）| 7 级 | SystemOpenData.txt:so_tuoguan openType=1 openPars=7 cmd=show,TuoGuanGuaJiUI | 无服务端门禁（入口级 so so_tuoguan 未在 handler 校验；登录不下发开关） | B |
| 训练营（so_xunlianying）| 7 级 | SystemOpenData.txt:so_xunlianying openType=1 openPars=7 cmd=show,XunlianDlg | 无服务端门禁（入口级 so so_xunlianying 未在 handler 校验；登录不下发开关） | B |
| 天赋（so_tianfu）| 9 级 | SystemOpenData.txt:so_tianfu openType=1 openPars=9 cmd=show,TianFu | 部分对齐（182技能升级skillup.ts:73校roleLv；190方案切换仅log不拦skill_talent/index.ts:728-729；客户端TalentOpenData页门槛1/16/999服务端未执行） | A（batch37 已加门禁：so_tianfu=9 挂 190/191/192 硬拒绝 + 190 页签级 TalentOpenData openLv 双拦；182 行级保留）|
| 绑定手机（so_bangdingshouji）| 10 级 | SystemOpenData.txt:so_bangdingshouji openType=1 openPars=10 cmd=show,BangDingShouJiDlg | 无服务端门禁（入口级 so so_bangdingshouji 未在 handler 校验；登录不下发开关） | B |
| 宝库（so_baoku）| 10 级 | SystemOpenData.txt:so_baoku openType=1 openPars=10 cmd=show,BaoKu | 无服务端门禁（入口级 so so_baoku 未在 handler 校验；登录不下发开关） | B |
| 铁匠铺（so_blacksmith）| 10 级 | SystemOpenData.txt:so_blacksmith openType=1 openPars=10 cmd=show,BlacksmithDlg | 无服务端门禁（入口级 so so_blacksmith 未在 handler 校验；登录不下发开关） | B |
| 创角有礼（so_chuangjueyouli）| 10 级 | SystemOpenData.txt:so_chuangjueyouli openType=1 openPars=10 cmd=show,DaTingRoleCreateDlg | 无服务端门禁（入口级 so so_chuangjueyouli 未在 handler 校验；登录不下发开关） | B |
| 传家宝（so_chuanjiabao）| 10 级 | SystemOpenData.txt:so_chuanjiabao openType=1 openPars=10 cmd=show,HuanhuaDlg,tab=2 | 无服务端门禁（入口级 so so_chuanjiabao 未在 handler 校验；登录不下发开关） | B |
| 三端奖励（so_datingsanduan）| 10 级 | SystemOpenData.txt:so_datingsanduan openType=1 openPars=10 cmd=show,DaTingSanDuan | 无服务端门禁（入口级 so so_datingsanduan 未在 handler 校验；登录不下发开关） | B |
| 大厅特权（so_datingtequan）| 10 级 | SystemOpenData.txt:so_datingtequan openType=1 openPars=10 cmd=show,PlatQqDaTingDlgUI | 无服务端门禁（入口级 so so_datingtequan 未在 handler 校验；登录不下发开关） | B |
| 大玩咖（so_dawanka）| 10 级 | SystemOpenData.txt:so_dawanka openType=1 openPars=10 cmd=show,PlatQqWanKaDlgUI | 无服务端门禁（入口级 so so_dawanka 未在 handler 校验；登录不下发开关） | B |
| 集合石（so_fuben）| 10 级 | SystemOpenData.txt:so_fuben openType=1 openPars=10 cmd=show,FubenMeetingDlg | 无门禁（进副本fuben_room/index.ts:512-522直接enterMapAt；FubenConfig.conditionMagic=checkLv未在进入口校验） | A（batch36 已加门禁：so_fuben=10 + FubenConfig.checkLv 双拦 302/309/310/702/710/782/797）|
| 广告（so_guanggao）| 10 级 | SystemOpenData.txt:so_guanggao openType=1 openPars=10 cmd=show,GuangGao | 无服务端门禁（入口级 so so_guanggao 未在 handler 校验；登录不下发开关） | B |
| 幻化（so_huanhua）| 10 级 | SystemOpenData.txt:so_huanhua openType=1 openPars=10 cmd=show,HuanhuaDlg,tab=0 | 无服务端门禁（入口级 so so_huanhua 未在 handler 校验；登录不下发开关） | B |
| 基金（so_jijin）| 10 级 | SystemOpenData.txt:so_jijin openType=1 openPars=10 cmd=show,JiJin | 无服务端门禁（入口级 so so_jijin 未在 handler 校验；登录不下发开关） | B |
| 礼包（so_libao）| 10 级 | SystemOpenData.txt:so_libao openType=1 openPars=10 cmd=show,LiBao | 无服务端门禁（入口级 so so_libao 未在 handler 校验；登录不下发开关） | B |
| 每日任务（so_meirirenwu）| 10 级 | SystemOpenData.txt:so_meirirenwu openType=1 openPars=10 cmd=show,MeiRiRenWuDlg | 无服务端门禁（入口级 so so_meirirenwu 未在 handler 校验；登录不下发开关） | B |
| 签到（so_qiandao）| 10 级 | SystemOpenData.txt:so_qiandao openType=1 openPars=10 cmd=show,QianDao | 无服务端门禁（入口级 so so_qiandao 未在 handler 校验；登录不下发开关） | B |
| 全身幻化（so_qshuanhua）| 10 级 | SystemOpenData.txt:so_qshuanhua openType=1 openPars=10 cmd=(空) | 无服务端门禁（入口级 so so_qshuanhua 未在 handler 校验；登录不下发开关） | B |
| 排行（so_rank）| 10 级 | SystemOpenData.txt:so_rank openType=1 openPars=10 cmd=show,RankDlgUI | 无服务端门禁（入口级 so so_rank 未在 handler 校验；登录不下发开关） | B |
| 技能特效（so_skilleffect）| 10 级 | SystemOpenData.txt:so_skilleffect openType=1 openPars=10 cmd=show,HuanhuaDlg,tab=3 | 无服务端门禁（入口级 so so_skilleffect 未在 handler 校验；登录不下发开关） | B |
| 新兵训练（so_xinbingxunlian）| 10 级 | SystemOpenData.txt:so_xinbingxunlian openType=1 openPars=10 cmd=show,XinBingXunLian | 无服务端门禁（入口级 so so_xinbingxunlian 未在 handler 校验；登录不下发开关） | B |
| 微信游戏圈（so_youxiquan）| 10 级 | SystemOpenData.txt:so_youxiquan openType=1 openPars=10 cmd=show,YouXiQuanDlg | 无服务端门禁（入口级 so so_youxiquan 未在 handler 校验；登录不下发开关） | B |
| 职业战令（so_zhiyezhanling）| 10 级 | SystemOpenData.txt:so_zhiyezhanling openType=1 openPars=10 cmd=show,CareerStationOrderDlg | 无服务端门禁（入口级 so so_zhiyezhanling 未在 handler 校验；登录不下发开关） | B |
| 加入QQ群（so_zhuanshukefu）| 10 级 | SystemOpenData.txt:so_zhuanshukefu openType=1 openPars=10 cmd=show,DaTingJionQQ | 无服务端门禁（入口级 so so_zhuanshukefu 未在 handler 校验；登录不下发开关） | B |
| 种族转换（so_zhuanzhongzu）| 10 级 | SystemOpenData.txt:so_zhuanzhongzu openType=1 openPars=10 cmd=show,ZhuangZhongZu | 无服务端门禁（入口级 so so_zhuanzhongzu 未在 handler 校验；登录不下发开关） | B |
| 尊享（so_zunxiang）| 10 级 | SystemOpenData.txt:so_zunxiang openType=1 openPars=10 cmd=show,ZunXiang | 无服务端门禁（入口级 so so_zunxiang 未在 handler 校验；登录不下发开关） | B |
| 挑战装备（so_tiaozhanEquips）| 11 级 | SystemOpenData.txt:so_tiaozhanEquips openType=1 openPars=11 cmd=show,TiaoZhanEquips | 无服务端门禁（入口级 so so_tiaozhanEquips 未在 handler 校验；登录不下发开关） | B |
| 传说皮肤（so_chuanshuopifu）| 12 级 | SystemOpenData.txt:so_chuanshuopifu openType=1 openPars=12 cmd=show,chuanShuoPiFu | 无服务端门禁（入口级 so so_chuanshuopifu 未在 handler 校验；登录不下发开关） | B |
| 公会（so_family）| 14 级 | SystemOpenData.txt:so_family openType=1 openPars=14 cmd=show,GuildDlg | 错位（建会gsCreateGate读FamilyConstData.createLv=1 guildskill.ts:289-294，与客户端so_family=14不一致；加入apply读applyLv=2；其余公会handler无等级门禁） | A（batch36 已加门禁：so_family=14，231/232；gsCreateGate 改读 SystemOpenData so_family 修正 createLv=1 错位）|
| 导师协会（so_daoshi）| 15 级 | SystemOpenData.txt:so_daoshi openType=1 openPars=15 cmd=show,DaoShiDlgUI | 无服务端门禁（入口级 so so_daoshi 未在 handler 校验；登录不下发开关） | B |
| 首通竞逐（so_shoutongjingzhu）| 15 级 | SystemOpenData.txt:so_shoutongjingzhu openType=1 openPars=15 cmd=show,ShouTongJingZhuDlg | 无服务端门禁（入口级 so so_shoutongjingzhu 未在 handler 校验；登录不下发开关） | B |
| 货栈（so_huozhan）| 16 级 | SystemOpenData.txt:so_huozhan openType=1 openPars=16 cmd=show,HuozhanDlg | 无服务端门禁（入口级 so so_huozhan 未在 handler 校验；登录不下发开关） | B |
| 集结远征（so_jijieyuanzheng）| 16 级 | SystemOpenData.txt:so_jijieyuanzheng openType=1 openPars=16 cmd=show,JiheyuanzhengDlg | 无服务端门禁（入口级 so so_jijieyuanzheng 未在 handler 校验；登录不下发开关） | B |
| 衬衣（so_chenshan）| 18 级 | SystemOpenData.txt:so_chenshan openType=1 openPars=18 cmd=show,ChenYiDlg | 对齐（csOpenLv读so_chenshan=18 chenshan.ts:184-203） | A |
| 宝石（so_baoshi）| 20 级 | SystemOpenData.txt:so_baoshi openType=1 openPars=20 cmd=show,BaoShiDlg | 无门禁（shared/equip/baoshi.ts无p.lv校验；Guide baoshi触发1:1#20级到达即播） | A（batch36 已加门禁：so_baoshi=20，1961-1968/1970-1977）|
| 地精财团（so_DiJingCaiTuan）| 20 级 | SystemOpenData.txt:so_DiJingCaiTuan openType=1 openPars=20 cmd=show,DiJingShopDlg | 无服务端门禁（入口级 so so_DiJingCaiTuan 未在 handler 校验；登录不下发开关） | B |
| 等级共鸣（so_kuafuzujingyan）| 20 级 | SystemOpenData.txt:so_kuafuzujingyan openType=1 openPars=20 cmd=(空) | 无服务端门禁（入口级 so so_kuafuzujingyan 未在 handler 校验；登录不下发开关） | B |
| 拍卖行（so_paimai）| 20 级 | SystemOpenData.txt:so_paimai openType=1 openPars=20 cmd=show,AuctionDlgUI | 无门禁（shop/auction.ts等级检查0命中） | A（batch36 已加门禁：so_paimai=20，161/162/163/164/166/169/170/171）|
| 时空沙漏（so_shikongshalou）| 20 级 | SystemOpenData.txt:so_shikongshalou openType=1 openPars=20 cmd=show,SandClockDlg | 无服务端门禁（入口级 so so_shikongshalou 未在 handler 校验；登录不下发开关） | B |
| 烤肉营地（so_kaorou）| 25 级 | SystemOpenData.txt:so_kaorou openType=1 openPars=25 cmd=show,KaoRouMainDlg | 无服务端门禁（入口级 so so_kaorou 未在 handler 校验；登录不下发开关） | B |
| 试炼领域（so_worldboss）| 25 级 | SystemOpenData.txt:so_worldboss openType=1 openPars=25 cmd=show,worldBossDlg | 无服务端门禁（入口级 so so_worldboss 未在 handler 校验；登录不下发开关） | B |
| 战团传承（so_ztchuancheng）| 25 级 | SystemOpenData.txt:so_ztchuancheng openType=1 openPars=25 cmd=(空) | 无服务端门禁（入口级 so so_ztchuancheng 未在 handler 校验；登录不下发开关） | B |
| 马厩（so_mountsystem）| 30 级 | SystemOpenData.txt:so_mountsystem openType=1 openPars=30 cmd=show,MountSystemDlg | 无门禁（mounts.ts只按拥有id） | A（batch37 已加门禁：so_mountsystem=30，681-688 全族；681 trainingLevel 行级保留）|
| 训练场系统（so_muzhuang）| 30 级 | SystemOpenData.txt:so_muzhuang openType=1 openPars=30 cmd=show,XunlianDlg,isOpenFb=true | 无服务端门禁（入口级 so so_muzhuang 未在 handler 校验；登录不下发开关） | B |
| 新职业提示（so_xinzhiyetishi）| 30 级 | SystemOpenData.txt:so_xinzhiyetishi openType=1 openPars=30 cmd=(空) | 无服务端门禁（入口级 so so_xinzhiyetishi 未在 handler 校验；登录不下发开关） | B |
| 城镇神秘商人（so_citysmShop）| 35 级 | SystemOpenData.txt:so_citysmShop openType=1 openPars=35 cmd=show,MainCityShopDlg | 无服务端门禁（入口级 so so_citysmShop 未在 handler 校验；登录不下发开关） | B |
| 符文系统（so_fuwen）| 35 级 | SystemOpenData.txt:so_fuwen openType=1 openPars=35 cmd=show,FuwenCallDlg | 部分对齐（984激活有FuWenData.playerLv=35全表校验 fuwen.ts:481；981/982/983/985/986/987/988/990无so_fuwen等级校验，986/988注释39行故意不设满级门禁） | A（batch36 已加门禁：so_fuwen=35，981/982/983/985/986/987/988/990；984 行级保留）|
| 幻境（so_huanjing）| 35 级 | SystemOpenData.txt:so_huanjing openType=1 openPars=35 cmd=mapchuansong,m1009 | 无服务端门禁（入口级 so so_huanjing 未在 handler 校验；登录不下发开关） | B |
| 远征商店（so_yuanzhengshangdian）| 35 级 | SystemOpenData.txt:so_yuanzhengshangdian openType=1 openPars=35 cmd=(空) | 无服务端门禁（入口级 so so_yuanzhengshangdian 未在 handler 校验；登录不下发开关） | B |
| 战令（so_zhanling）| 35 级 | SystemOpenData.txt:so_zhanling openType=1 openPars=35 cmd=show,ZhanLingDlg | 无服务端门禁（入口级 so so_zhanling 未在 handler 校验；登录不下发开关） | B |
| 竞技场（so_arena）| 40 级 + 开服第3 天 | SystemOpenData.txt:so_arena openType=2 openPars=40;3 cmd=show,ArenaDlg | 无门禁（竞技场handler无等级/开服天数校验；客户端type2=40级+开服第3天） | A（batch37 已加门禁：so_arena type2 本服 631-644（跨服 961-975+971 冻结不挂、645 伙伴方案不挂），开服时间经 ctx.world→world.openServerTime()）|
| 传家宝礼包（so_chuanjiabaogift）| 40 级 | SystemOpenData.txt:so_chuanjiabaogift openType=1 openPars=40 cmd=show,ChuanJiaBaoGiftDlg | 无服务端门禁（入口级 so so_chuanjiabaogift 未在 handler 校验；登录不下发开关） | B |
| 雇佣兵协会（so_guyongbing）| 40 级 | SystemOpenData.txt:so_guyongbing openType=1 openPars=40 cmd=show,GuYongBING | 无服务端门禁（入口级 so so_guyongbing 未在 handler 校验；登录不下发开关） | B |
| 团本（so_teamfuben）| 40 级 | SystemOpenData.txt:so_teamfuben openType=1 openPars=40 cmd=mainbottom,0,2,tuanben | 无服务端门禁（入口级 so so_teamfuben 未在 handler 校验；登录不下发开关） | A（batch37 已加门禁：so_teamfuben=40 挂 702/710 入口（710 type=1 取消放行）+1201-1216 团本活动；本图 checkLv 再拦；跨服冻结只加门禁不解冻）|
| 英雄强化（so_yxqianghua）| 40 级 | SystemOpenData.txt:so_yxqianghua openType=1 openPars=40 cmd=(空) | 无服务端门禁（入口级 so so_yxqianghua 未在 handler 校验；登录不下发开关） | B |
| 英雄圣痕（so_yxshenghen）| 40 级 | SystemOpenData.txt:so_yxshenghen openType=1 openPars=40 cmd=(空) | 无服务端门禁（入口级 so so_yxshenghen 未在 handler 校验；登录不下发开关） | B |
| 英雄声望（so_yxshengwang）| 40 级 | SystemOpenData.txt:so_yxshengwang openType=1 openPars=40 cmd=(空) | 无服务端门禁（入口级 so so_yxshengwang 未在 handler 校验；登录不下发开关） | B |
| 助手（so_zhushou）| 40 级 | SystemOpenData.txt:so_zhushou openType=1 openPars=40 cmd=show,yiJianZhuShouDlg | 无服务端门禁（入口级 so so_zhushou 未在 handler 校验；登录不下发开关） | B |
| 神器系统（so_artifact）| 45 级 | SystemOpenData.txt:so_artifact openType=1 openPars=45 cmd=show,ShenQiDlg | 无门禁（shenqi.ts无p.lv校验，客户端1633... ShenQiManager.initData靠so_artifact自判） | A（batch37 已加门禁：so_artifact=45，2071-2089 全族）|
| 灰烬战场（so_huijinzhanchang）| 45 级 | SystemOpenData.txt:so_huijinzhanchang openType=1 openPars=45 cmd=show,HuiJinZhanChangDlg | 无服务端门禁（入口级 so so_huijinzhanchang 未在 handler 校验；登录不下发开关） | B |
| 合成系统（so_hecheng）| 50 级 | SystemOpenData.txt:so_hecheng openType=1 openPars=50 cmd=show,HeChengDlg | 无门禁（forge.ts无p.lv校验） | A（batch37 已加门禁：so_hecheng=50，1054）|
| 圣铸（so_shengzhu）| 50 级 | SystemOpenData.txt:so_shengzhu openType=1 openPars=50 cmd=mainbottom,1,4 | 无服务端门禁（入口级 so so_shengzhu 未在 handler 校验；登录不下发开关） | A（batch37 已加门禁：so_shengzhu=50（openPars 权威，FU-007 已核），1261-1272；页签第二层 isShengZhuOpen 只登记纯判定）|
| 大秘境（so_damijing）| 60 级 | SystemOpenData.txt:so_damijing openType=1 openPars=60 cmd=mainbottom,0,0,damijing | 无门禁（damijing.ts:449仅回显p.lv进度制） | A（batch37 已加门禁：so_damijing=60（59拒60放），781/803/790/792/798/801/802/804/805/795 + 302 大秘境图改判；317/793 通用房链不挂）|
| 大秘境（so_damijingshangdian）| 60 级 | SystemOpenData.txt:so_damijingshangdian openType=1 openPars=60 cmd=(空) | 无服务端门禁（入口级 so so_damijingshangdian 未在 handler 校验；登录不下发开关） | A（batch37 已加门禁：226 大秘境子类型 MainType=2 时判 so_damijingshangdian=60，其余子类型不挂）|
| 魔盒（so_magicbox）| 60 级 | SystemOpenData.txt:so_magicbox openType=1 openPars=60 cmd=show,MagicBoxDlg | 无服务端门禁（入口级 so so_magicbox 未在 handler 校验；登录不下发开关） | B |
| 莫西战场（so_moxizhanchang）| 60 级 | SystemOpenData.txt:so_moxizhanchang openType=1 openPars=60 cmd=show,ArenaDlg,2 | 无服务端门禁（入口级 so so_moxizhanchang 未在 handler 校验；登录不下发开关） | B |
| 远征外域（so_tbckaiqi）| 60 级 | SystemOpenData.txt:so_tbckaiqi openType=1 openPars=60 cmd=(空) | 无服务端门禁（入口级 so so_tbckaiqi 未在 handler 校验；登录不下发开关） | B |
| 团本（so_tuanbenshangdian）| 60 级 | SystemOpenData.txt:so_tuanbenshangdian openType=1 openPars=60 cmd=(空) | 无服务端门禁（入口级 so so_tuanbenshangdian 未在 handler 校验；登录不下发开关） | B |
| 副本狂欢（so_fubenkuanghuan）| 1 级 + 活动时间窗 | SystemOpenData.txt:so_fubenkuanghuan openType=3 openPars=1 cmd=(空) | 无服务端门禁（入口级 so so_fubenkuanghuan 未在 handler 校验；登录不下发开关） | B |
| MT联动一阶段（so_mtone）| 1 级 + 活动时间窗 | SystemOpenData.txt:so_mtone openType=3 openPars=1 cmd=(空) | 无服务端门禁（入口级 so so_mtone 未在 handler 校验；登录不下发开关） | B |
| MT联动三阶段（so_mtthree）| 1 级 + 活动时间窗 | SystemOpenData.txt:so_mtthree openType=3 openPars=1 cmd=(空) | 无服务端门禁（入口级 so so_mtthree 未在 handler 校验；登录不下发开关） | B |
| MT联动二阶段（so_mttwo）| 1 级 + 活动时间窗 | SystemOpenData.txt:so_mttwo openType=3 openPars=1 cmd=(空) | 无服务端门禁（入口级 so so_mttwo 未在 handler 校验；登录不下发开关） | B |
| 召回活动（so_zhaohui）| 1 级 + 活动时间窗 | SystemOpenData.txt:so_zhaohui openType=3 openPars=1 cmd=(空) | 无服务端门禁（入口级 so so_zhaohui 未在 handler 校验；登录不下发开关） | B |
| 半周年活动(兑换)（so_banzhounianhuodong）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_banzhounianhuodong openType=3 openPars=5 cmd=show,HalfYearDlg | 无服务端门禁（入口级 so so_banzhounianhuodong 未在 handler 校验；登录不下发开关） | B |
| 活动充值（so_chongzhihuodong）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_chongzhihuodong openType=3 openPars=5 cmd=show,RechargeHuoDongDlgUI | 无服务端门禁（入口级 so so_chongzhihuodong 未在 handler 校验；登录不下发开关） | B |
| 国庆活动(兑换)（so_guoqinghuodong）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_guoqinghuodong openType=3 openPars=5;8 cmd=show,HalfYearDlg | 无服务端门禁（入口级 so so_guoqinghuodong 未在 handler 校验；登录不下发开关） | B |
| 魔潮入侵（so_mochaoruqin）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_mochaoruqin openType=3 openPars=5 cmd=show,TBCEveDlg | 无服务端门禁（入口级 so so_mochaoruqin 未在 handler 校验；登录不下发开关） | B |
| mt集结活动（so_mtjijie）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_mtjijie openType=3 openPars=5 cmd=(空) | 无服务端门禁（入口级 so so_mtjijie 未在 handler 校验；登录不下发开关） | B |
| 情人节活动(兑换)（冒险）（so_qrduihuan）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_qrduihuan openType=3 openPars=5;8 cmd=show,SpecialDlg | 无服务端门禁（入口级 so so_qrduihuan 未在 handler 校验；登录不下发开关） | B |
| 情人节签到/礼包（冒险）（so_qrqiandao）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_qrqiandao openType=3 openPars=5 cmd=show,SpecialDlg | 无服务端门禁（入口级 so so_qrqiandao 未在 handler 校验；登录不下发开关） | B |
| 神秘宝藏(兑换)（so_shenmibaozang）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_shenmibaozang openType=3 openPars=5;8 cmd=show,ShenMiBaoZangDlg | 无服务端门禁（入口级 so so_shenmibaozang 未在 handler 校验；登录不下发开关） | B |
| 春节活动(兑换)（so_spring）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_spring openType=3 openPars=5 cmd=show,SpringDlg | 无服务端门禁（入口级 so so_spring 未在 handler 校验；登录不下发开关） | B |
| 天灾入侵（so_tianzairuqin）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_tianzairuqin openType=3 openPars=5 cmd=show,WYWEveDlg | 无服务端门禁（入口级 so so_tianzairuqin 未在 handler 校验；登录不下发开关） | B |
| 五一活动(兑换)（so_wuyihuodong）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_wuyihuodong openType=3 openPars=5;8 cmd=show,LabourDayDlg | 无服务端门禁（入口级 so so_wuyihuodong 未在 handler 校验；登录不下发开关） | B |
| 元旦签到/礼包（so_ydqiandao）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_ydqiandao openType=3 openPars=5 cmd=show,NewYearDlg | 无服务端门禁（入口级 so so_ydqiandao 未在 handler 校验；登录不下发开关） | B |
| 元旦活动(兑换)（so_yuandan）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_yuandan openType=3 openPars=5 cmd=show,NewYearDlg | 无服务端门禁（入口级 so so_yuandan 未在 handler 校验；登录不下发开关） | B |
| 愚人节活动(兑换)（so_yurenjie）| 5 级 + 活动时间窗 | SystemOpenData.txt:so_yurenjie openType=3 openPars=5;8 cmd=show,AprilFoolsDlg | 无服务端门禁（入口级 so so_yurenjie 未在 handler 校验；登录不下发开关） | B |
| 每周挑战（so_tbclunzhihuodong）| 外域 1 级 | SystemOpenData.txt:so_tbclunzhihuodong openType=9 openPars=1 cmd=show,TbcLunZhiDlg | 无服务端门禁（入口级 so so_tbclunzhihuodong 未在 handler 校验；登录不下发开关） | B |
| 外域天赋（so_tbctianfu）| 外域 1 级 | SystemOpenData.txt:so_tbctianfu openType=9 openPars=1 cmd=mainbottom,1,3 | 无服务端门禁（入口级 so so_tbctianfu 未在 handler 校验；登录不下发开关） | B |
| 星图（so_xingtu）| 外域 1 级 | SystemOpenData.txt:so_xingtu openType=9 openPars=1 cmd=show,XingTuDlg | 无服务端门禁（入口级 so so_xingtu 未在 handler 校验；登录不下发开关） | B |
| 暗影之战（so_anyingzhizhan）| 外域 20 级 | SystemOpenData.txt:so_anyingzhizhan openType=9 openPars=20 cmd=show,TBCWorldBossDlg | 无服务端门禁（入口级 so so_anyingzhizhan 未在 handler 校验；登录不下发开关） | B |
| 猎人补给（so_lierenbuji）| openType=8 死配置（pars=5;TM10050032，客户端恒关） | SystemOpenData.txt:so_lierenbuji openType=8 openPars=5;TM10050032 cmd=show,HunterSupplyDlg | 无服务端门禁（入口级 so so_lierenbuji 未在 handler 校验；登录不下发开关） | B |

> 说明：分类 A 以 §3 逐域证据为准（衬衣/技能升级/符文行级激活为 A；其余单行入口多为 B，但同域已有行级门禁时归并见 §3）。B 类=协议直达可绕过 UI 门禁，建议按 SystemOpenData.openPars 在对应 handler 入口加 `p.lv<need → 负码拒绝（不扣不写）`（与 984/182 同形）；C 类=§5 单列（纯客户端展示/红点/已由行级表自带门槛者）。

## 5. 红点/入口显隐与协议门禁分离登记

| 功能/域 | 入口显隐（UI） | 红点 | 协议直达（无 UI） | 处置区分 |
|---|---|---|---|---|
| 符文 981-988/990 | RoleSkillView 按 so_fuwen=35 显隐 nodeFuWen；SkillInfoDlgUI showSkillFuwen 才发 983；FuwenCallDlg 靠 so_fuwen.cmd | updateTabRed 额外判 level>=so_fuwen 才亮符文红点（RoleSkillView） | 直发 981 抽奖/985 升级/987 启停即通（984 单号有行级 35 拦） | 显隐≠门禁：B 类须在 981/982/985/987 入口补 so_fuwen 校验（与 984 同口径） |
| 大秘境/团本/竞技场 so_damijing/so_teamfuben/so_arena | BottomLayer 页签按 so_* 显隐；DamijingBtn 另判 checkSysIsOpen | 页签红点按活动台账 | 直发进入/挑战号即通（副本进入口不读 checkLv） | B：入口判 so 等级 + FubenConfig checkLv 双拦 |
| 天赋页签（TalentOpenData 1/16/999） | RoleSkillView 第 2/3 页签按 openLv 显隐/排序（999 隐藏页签） | updateTabRed 按页 | 190 切换直发仅 log 放行 | B（190 硬拦 openLv）；页签显隐本身 C |
| 活动窗（type3 20 行） | 活动面板按 opentime 窗显隐 | 活动红点按台账 | 直发领取号：部分靠 opentime 窗（newyear 型有）/台账防重，无等级拦 | C 为主（时间窗服务端已有口径者）/ B 为等级行补拦；逐活动以 handler 台账为准，见 §4 B 行 |
| 功能预告 1051/338/1833 | GongnengPreDlg 渲染 foretell 行；mhSysOpenLv 仅算预告态 | 红点展示行（非门禁） | 1051 只读 | C（纯展示，服务端 mhSysOpenLv 已够） |
| 猎人补给 so_lierenbuji（type8） | 客户端恒关（无 case 8） | — | hunter handler 直发即通（无等级/任务校验） | C 一侧：客户端死门禁，服务端按 TM10050032 任务态自判（pars 疑似旧格式，立项补核） |
| 外域 60 级群 so_tbckaiqi 等（type9 扩展在 60 级段） | 外域等级未达则页签隐藏 | — | 直发外域号（本服多未接/冻结） | 冻结项从略（跨服 42/43 冻结）；已接者逐号补 net_tbc_lv 校验 |

## 6. 新手期节奏（1~20 级，单独成段）

客户端为新手期设计了密集的阶梯开放，直接决定新号前 20 级的体验密度；服务端全直通会让新号在 1 级即可触达本应 10~20 级才见的系统，反而稀释引导（Guide welcome/firsttask1 链只在 1 级播，后续功能靠等级事件播报）：

| 等级 | 新解锁（SystemOpenData） | 同步引导/次级锚点 |
|---|---|---|
| 1 | 好友/邮件/商城/角色/强化/技能/银行/名人堂/外观称号/功能预告（10 项基础面） | welcome（1:1#1，minLv0/maxLv1）1 级播完新手链；setskill 创建即播；创角 lv:1、技能 10000 lv1 |
| 5 | 大使馆/首充/稀有Boss/藏品/城镇/点金/冒险指南/分解/遗失宝藏/七日签到/声望（11 项，第一波扩展） | fmt1001 小队副本 5 级可进；猎人补给 pars 含 TM10050032（疑任务锚，type8 死配置） |
| 6 | 变强/推荐挂机/功能指引 | food 引导 9:10+3:1#9（9 级，见下行错位） |
| 7 | 托管挂机/篝火/训练营 | — |
| 9 | 天赋（so_tianfu） | food 引导 check 3:1#9（9 级播购买食物引导）——注意 so_tianfu 本页签 9 级开、页内第 2 页 16 级才开（TalentOpenData） |
| 10 | 集合石/每日任务/排行/宝库/签到/礼包/尊享/广告/基金/新兵训练/铁匠铺/幻化/传家宝/职业战令/种族转换/绑定手机/微信游戏圈/全身幻化/技能特效/创角有礼/大厅特权/大玩咖/QQ群/三端奖励（24 项，最大单波） | fuben 副本引导 10 级（GuideData fuben minLv10）；f1001 本体 checkLv=10；guide baoku 行 minLv=999999 死引导（宝库功能本体 10 级由 so_baoku 开） |
| 11 | 挑战装备 | — |
| 12 | 传说皮肤 | — |
| 14 | 公会 | Guide 无公会行；服务端建会 createLv=1 与之错位（§3） |
| 15 | 导师协会/首通竞逐 | — |
| 16 | 货栈 | TalentOpenData 第 2 页 16 级同步开 |
| 18 | 衬衣 | Guide chenshan `1:1#18`+check `3:1#18` 18 级播；服务端 csOpenLv 已对齐 |
| 20 | 拍卖行/时空沙漏/等级共鸣/宝石/地精财团 | baoshi 引导 `1:1#20` 20 级播「恭喜开启宝石系统」；f1003 checkLv=20 |

用户原问「符文 20 级前没开放」在此时间线上定位：符文实际在 **35 级**段（与 so_zhanling 战令、so_huanjing 幻境、so_citysmShop 城镇神秘商人同波，见 §4），比 20 级宝石波还晚三档；20 级前客户端根本没有符文入口与面板，服务端直发协议是唯一绕过点。

## 7. 建议处置分批（不在本批改代码，立项排期）

1. **B 类通用门禁（P1）**：在路由层或各域 handler 入口按 SystemOpenData type1 行加 `p.lv < Number(openPars[0]) → 负码 ack（不发奖不落盘）`，优先符文（981/982/985/987，复用 984 行级口径）、副本进入（FubenConfig checkLv）、拍卖行（so_paimai=20）、神器（so_artifact=45）、合成（so_hecheng=50）。需逐号回归 acceptance 相关探针（新号 fixture 等级分布要核）。
2. **错位修口径（P1）**：公会 createLv=1 vs so_family=14——先定官服真值（抓包/预告）：若 14 级为真，gsCreateGate 改读 SystemOpenData so_family（或 FamilyConstData.createLv 改 14 须核客户端表版本）；若 1 级为真，客户端表 desc 14 级为运营误配，登记后以服务端表为准。立项前不擅改。
3. **软门禁硬化（P2）**：190 天赋方案切换把仅 log 改硬拦（TalentOpenData openLv 逐页），需同步客户端页签显隐期望，回归 talent 探针。
4. **C 类维持**：预告/红点/页签显隐（mhSysOpenLv 已够）、Guide 播放（minLv/maxLv+checkGroup，含 999999 死行清理可选）、活动时间窗（已有 opentime 口径者）、猎人补给 type8 死配置补核（pars 旧格式→官服任务锚抓包）。
5. **表内矛盾补核（P3）**：so_shengzhu pars=50 vs desc 60 级（抓预告面板帧确认以哪段为准，客户端 checkCfgCondition 只认 pars=50）。

## 8. 台账条目（FU-xxx）

| 条目 | 内容 | 级别 | 状态 |
|---|---|---|---|
| FU-001 | 符文 so_fuwen=35：981/982/983/985/987/990 无服务端等级门禁（984 行级已对齐） | P1 | FIXED_VERIFIED（batch36：981/982/983/985/986/987/988/990 加 so_fuwen=35 门禁，984 行级保留） |
| FU-002 | 副本进入未执行 FubenConfig.checkLv（per-dungeon 等级线） | P1 | FIXED_VERIFIED（batch36：so_fuben=10 + 每副本 checkLv 双拦，建房/匹配入口 302/309/310/782/797；batch37：702/710 改挂 so_teamfuben=40 且本图 checkLv 再拦、302 大秘境图改判 so_damijing=60） |
| FU-003 | 公会 createLv=1 与 so_family=14 错位 | P1 | FIXED_VERIFIED（batch36：客户端 so_family=14 为权威，231/232 加门禁，gsCreateGate 改读 SystemOpenData so_family） |
| FU-004 | 天赋 190 软门禁（仅 log）+ TalentOpenData 1/16/999 未硬拦 | P2 | FIXED_VERIFIED（batch37：190/191/192 挂 so_tianfu=9 硬拒绝不回显成功，190 另加 TalentOpenData 页签 openLv 双拦；182 行级 roleLv 保留） |
| FU-005 | 拍卖/宝石/神器/合成/坐息/活动等入口级 so_* 无服务端校验（§4 B 行） | P2 | FIXED_VERIFIED（batch38 收尾：活动窗 type3 十八行、1~20 级 B 类、>20 级余项、type9 三行全挂门禁；C 类/冻结/死引导登记除外，见 §9 统计） |
| FU-006 | so_lierenbuji type8 死配置 + pars 旧格式补核 | P3 | OPEN（batch38 核定维持 C 类登记：客户端 checkCfgCondition 无 case 8 恒关 + opentime 已过期 + 492 行级 conditionPara/boughtFund 已拦；官服真值未锚，不硬挂 type6/7） |
| FU-007 | so_shengzhu pars/desc 矛盾（50 vs 60）补核 | P3 | FIXED_VERIFIED（batch37：checkCfgCondition 只读 openPars=50 定权威；desc 60 与 ZhanLuManager.isShengZhuOpen 页签层为展示口径，服务端以 50 挂 1261-1272） |
| FU-008 | Guide 999999 死引导行（7 组：baoku/baoku2/gouhuo/xunlianying/huozhan/huozhan2/jianyu，GuideData.txt 行35-41 实测；原登记 5 组漏 huozhan2/jianyu 已订正）清理可选 | P3 | OPEN（batch38 登记订正为 7 组；checkShowGuideById 恒 false，纯客户端引导层，不影响功能可用性） |

## 9. batch37 后剩余未覆盖（供下一批）

已覆盖（batch36）：so_fuwen/so_baoshi/so_paimai/so_family/so_fuben + 开服时间持久化（S2C_1/S2C_2 openTime 真实开服时间）。
已覆盖（batch37 高等级域）：so_damijing/so_damijingshangdian（60，59拒60放）、so_arena（type2 40+开服3天，本服 631-644）、so_artifact（45，2071-2089）、so_hecheng（50，1054）、so_shengzhu（50 openPars 权威，1261-1272，FU-007 已核）、so_mountsystem（30，681-688）、so_tianfu/TalentOpenData（9级+FU-004 页签硬拦，190/191/192）、so_teamfuben（40，702/710+1201-1216）。
已覆盖（batch38 收尾）：活动窗 type3 十八行（so_mtone/so_mttwo/so_mtthree/so_zhaohui/so_banzhounianhuodong/so_guoqinghuodong/so_mochaoruqin/so_mtjijie/so_qrduihuan/so_qrqiandao/so_shenmibaozang/so_spring/so_tianzairuqin/so_wuyihuodong/so_ydqiandao/so_yuandan/so_yurenjie + so_fubenkuanghuan 窗登记无专属号）、1~20 级 B 类（大使馆5/点金5/分解5/七日签到5/声望5/篝火7/托管7/训练营7/铁匠铺10/礼包10/每日任务10/签到10/三端奖励10/大玩咖10/转职10/职业战令10/每周挑战 type2/导师15/货栈16/时空沙漏20）、>20 级余项（战令35/幻境35/雇佣兵40/圣痕40/助手40/灰烬45/烤肉25/试炼25/战团传承25含2191-2193/木桩30/魔盒60/莫西战场60）、type9 三行（星图/轮值外域/暗影之战，外域等级 tbcLv）。
119 行终态统计（batch38，脚本按 SystemOpenData 全表实测）：已对齐门禁 68 行（batch36 五域 5 + batch37 九行 9 + 衬衣/技能行级 2 + batch38 新增 52：低等级 20 + 活动窗 17 + >20 级余项 12 + type9 3）；C 类纯展示/红点/1 级无区分度/行级已管 45 行（逐行理由见 §4/§5，含 so_lierenbuji type8、so_fubenkuanghuan 纯展示、so_tbctianfu 待核）；冻结登记 6 行（so_shouchong/so_jijin/so_chongzhihuodong 充值族 + so_tbckaiqi/so_tuanbenshangdian/so_yuanzhengshangdian 无专属号）；死引导登记 FU-008 一项（7 组 GuideData 行，非矩阵行）。68+45+6=119 全覆盖（冻结/死引导登记除外并说明）。
复核结论（batch38）：大秘境通用房链 317/793 维持不挂（通用准备链，分流只在 302 建房按图判，已实现）；团本房间内链 1204/1214 无客户端发送点维持不挂；竞技场跨服族 961-975+971 维持冻结不挂（967/970 纯推送、645 本服方案不挂）；422 双用途（TH 日常受 so_meirirenwu 门禁、主线提交放行，见 task/index.ts:652 双路径）；761 双判（等级 so_chuanjiabaogift=40 + 窗 so_spring）。验收旁路 SYSOPEN_BYPASS 为测试专用开关（compose 显式 0），门禁行为由 batch38 单测覆盖。
