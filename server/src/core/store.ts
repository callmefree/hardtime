// Persistent world state for the local (single-player) server.
// Everything lives in one JSON file so a save is atomic and inspectable.
import { readFileSync, writeFileSync, renameSync, existsSync, mkdirSync } from 'node:fs';
import { writeFile as writeAsync, rename as renameAsync } from 'node:fs/promises';
import { dirname } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { HexSave } from '../modules/hex/types.ts';

export interface MailRecord {
  id: string;
  /** 1 系统邮件（客户端 MailDlg 默认 tab） */
  type: number;
  /** 0 未读 / 1 已读 */
  status: number;
  title: string;
  msg: string;
  items: { tempId: string; count: number }[];
  /** 毫秒时间戳，下发时转成字符串 */
  createdAt: number;
  /** 附件是否已领取 */
  claimed?: boolean;
}

export interface PlayerRecord {
  /** 拍卖行：我的挂牌 id（详情在 world.auction 的里） */
  auctions?: string[];
  /** 拍卖行成交记录（169 RecordsList；r349 Batch 11C：成交时给买卖双方各写一条，最近 50 条） */
  auctionRecords?: { id: string; currencyType: number; type: number; bindMoney: number; pmDate: number; nobindMoney: number }[];
  id: string;
  accountId: string;
  name: string;
  race: number;
  vocation: number;
  sex: number;
  lv: number;
  exp: number;
  mapId: string;
  mapX: number;
  mapY: number;
  money: number;
  gold: number;
  createdAt: number;
  /** 当前血量/蓝量（死亡时存 0，登录按上限恢复） */
  hp?: number;
  /** 最后一次挨打的时间（第 268 轮脱战回血计时） */
  lastHurtAt?: number;
  /**
   * r367 Batch 18L（P0）：玩家**最近一次直接攻击**的怪 id 与时刻。
   *
   * 用途：野外图 `AGGRO_MAX_HOSTILE` 封顶对 provoked（被玩家打过的怪）也生效之后，唯一允许突破封顶的
   * 就是「玩家当前目标」这一只 —— 否则玩家砍谁谁不还手，普攻像在打空气。
   * 为什么不复用 MonsterState.provokedUntil：那是**怪**的状态（被谁打过），这里是**玩家**的状态
   * （我正在打谁）；一个玩家同时只能有一个目标，用怪物侧字段反推会出现「30 秒内打过的 8 只都算目标」。
   */
  lastTargetId?: string;
  /** 与 lastTargetId 配套的时刻（ms）。窗口 = PROVOKED_MS（3s），见 core/combat-consts.ts。 */
  lastTargetAt?: number;
  mp?: number;
  /** 第 189 轮 Batch-B1：最后一次死亡快照（C2S_123 复活变强面板的数据源） */
  lastDeath?: {
    totalDamage?: number;
    overDamage?: number;
    skillId?: string;
    skillName?: string;
    damageInfo?: Array<{ time?: string; targetId?: string; hurtHPNum?: number; targetName?: string; curHp?: number; type?: number; attackResult?: number; skillId?: string }>;
  };
  /** 已学技能（id/lv）——为空才下发 S2C_193，避免每次登录都弹「新技能」 */
  skills?: { id: string; lv: number; type?: number }[];
  /**
   * r322 Stage 2：职业天赋台账，key = VocationTalentData.id，value = 已加点数（0/缺省 = 未学）。
   * 客户端 `TalentManager` 只认 `S2C_4.vTalents`（TalentMsg{id, exp=等级}）与 20013 总点数，
   * 语义与校验见 server/src/talent.ts。
   */
  talents?: Record<string, number>;
  /** 当前天赋方案（ascription，= 客户端 currSkillIndex / C2S_190 的 it）。 */
  talentIndex?: number;
  /** GM `addtalent` 追加的天赋点（总点数 = 等级 × 1 + 本值，见 talent.talentPointsTotal）。 */
  talentExtra?: number;
  items: ItemRecord[];
  /** 已接任务；count 是每个击杀目标各自的进度 */
  tasks: TaskState[];
  /** 第 269 轮：副本通关次数（mapId -> 次数），任务条件 F_CopyMapSucc 的真实数据源 */
  fubenClears?: Record<string, number>;
  /** batch61：累计消费钻石（p.gold 10003/10004 扣减净额），F_CostGold / 消费排行真实台账 */
  diamondSpent?: number;
  /** batch61：累计获得道具计数（tempId -> n，exp/pushBag0 入包统一记），F_GetItemScore / 获得类排行真实台账 */
  itemGainTotal?: Record<string, number>;
  /** 可接任务 id（NPC 头顶感叹号靠它） */
  acceptable: string[];
  /** 已完成（已提交）的任务 id */
  doneTasks: string[];
  /**
   * 篝火台账（第 20D 轮）：key = "0" 经典 / "1" TBC，值 = { lv, exp, loot }（loot: 技能id -> 累计掉率）。
   * 官服 S2C_49.gouHuoInfo 实测形态（captures/official 六样本）：gouhuoLv=1、gouHuoExp 是 ConstantData.fireExp(5)
   * 的整数倍（70 / 240 / 260，随角色等级涨），经典页 gouhuoSkill 恒 9 行。
   * 此前台账只活在进程内 Map（重启即回 0/80），本轮落进存档，升级奖励的篝火经验才留得住。
   */
  gouHuo?: Record<string, { lv: number; exp: number; loot?: Record<string, number> }>;
  /** 藏品图鉴状态：key = CangPinData.id */
  cards?: Record<string, { status: number; lv: number; star: number; num: number }>;
  /** 宝箱库存：boxId -> 数量（S2C_4.boxs 下发） */
  boxes?: Record<string, number>;
  /** 从哪个野外地图进的副本（退出副本时回到这里） */
  returnMapId?: string;
  /** 第 220 轮：自动进食选中的道具 id（C2S_461 落库，S2C_4 回显；缺省 I0050001） */
  zidongjinshiId?: string;
  /** 商店已购次数（shopId -> 日/周/终生计数；兼容老档单值 number 视为 life） */
  shopBought?: Record<string, number | { day: number; dayStamp: string; week: number; weekStamp: string; life: number }>;
  /** 强化等级：key `${weidu}:${part}` -> lv（缺省 0） */
  strengLvs?: Record<string, number>;
  /** 英雄圣痕等级（C2S_566/567/568/569，缺省 1 级） */
  shenghen?: { level: number };
  /** 沉山·衬衣等级/星级（C2S_561/562/564/565，变动后由 S2C_563 同步） */
  chenshan?: { lv: number; star: number };
  /** 第 163 轮：装备面板是否显示属性详情（C2S_103 写入，S2C_103 回读） */
  showViewInfo?: number;
  /** 第 146 轮：训练营（XunlianYing）台账，key = verNum（'0' 经典 / '1' TBC），{lv 营地等级, rankLv 阶级} */
  xunlian?: Record<string, { lv: number; rankLv: number }>;
  /** batch28c AC-009：愚人节砸蛋台账（eggs28c: drawn/sinceBig/total）；其余 aprilFools 子键为历史只读口径 */
  aprilFools?: { signClaimed?: string[]; passClaimed?: string[]; giftBought?: Record<string, number>; eggs28c?: { drawn?: Record<string, number>; sinceBig?: number; total?: number } };
  /** 第 148 轮：元旦/新春活动领取台账，key = `ny|qr:<type>:<配置id>` → 已领次数 */
  newyear?: Record<string, number>;
  /** 第 150 轮：大使馆名望台账，key = verNum（'0' 冒险 / '1' 英雄）→ {lv 名望等级, domate 名望值}；20N 起不再读写，仅保留旧档字段 */
  dashiguan?: Record<string, { lv: number; domate: number }>;
  /**
   * 20N：英雄名望台账（角色级，482 的 type=3 行 / C2S_483），key = verNum（'0' 星辉城 / '1' 沙特斯）。
   * 为什么与上面的 dashiguan 分开：官服 482 两份样本里同一玩家的 type3 lv 与 type2 lv 不同
   * （captures/official/20261123-1902：self type3 lv0 / type2 lv2）⇒ 冒险团声望（同服共享，见 world.embassy）
   * 与英雄名望是两份独立进度。旧 dashiguan 字段保留只为读旧存档不报错，20N 起不再读写。
   */
  dashiguanHero?: Record<string, { lv: number; domate: number }>;
  /** 第 151 轮：七日签到台账，loginDays 当前签到天数、claimed 已领取配置 id */
  qiriqiandao?: { loginDays: number; claimed: string[] };
  /** 第 160 轮：轮制活动 XunHuan 台账（651 领取/购买），语义见 server/src/lunzhi.ts */
  lunzhi?: {
    act?: string;
    claims?: Record<string, number>;
    buys?: Record<string, number>;
    coins?: number;
    today?: number;
    day?: string;
  };
  /** 第 152 轮：回流/召回活动台账（任务进度/已领、绑定码与领取标记） */
  zhaohui?: {
    progress: Record<string, number>;
    claimed: string[];
    bindCode: string;
    isBindPlayer: number;
    isReward: number;
  };
  /**
   * 第 141 轮：幻化台账（691 解锁 / 692 应用外观 / 693 宝箱 / 694 保存方案 / 695 方案改名），
   * 语义与表访问见 server/src/huanhua.ts。
   */
  huanhua?: {
    unlocked?: Record<string, number>;
    plans?: Record<string, { name: string; suit: Array<{ part: number; equipId: string }> }>;
    boxes?: Record<string, number>;
  };
  /**
   * 第 144 轮：组队副本 TeamFuben 台账（710 匹配态 / 718·723 伙伴方案序号），语义见 server/src/teamfb.ts。
   */
  tfbMatch?: { mapId: string; types: number[]; at: number };
  tfbPrograms?: Record<string, number>;
  /** 第 143 轮：全身幻化（WholeHuanHua）解锁表与当前穿戴 id */
  qsHuanHua?: {
    unlocked?: Record<string, number>;
    using?: string;
  };
  /** 第 141 轮：幻化币余额（客户端 net_huanCoin=10023，经 S2C_15 属性通道同步） */
  huanCoin?: number;
  /**
   * 第 156 轮：神器 ShenQi 台账（2071/2072 信息/操作、2077/2078 天赋、2079 器灵核心、2085/2086 皮肤），
   * key = realId（type + 三位 lv），字段语义与表访问见 server/src/shenqi.ts。
   */
  shenqi?: Record<string, { status: number; level: number; starLv: number; gongMingLv: number; gongMingVal: number; enable: number; skin: string }>;
  shenqiCore?: Record<string, number>;
  shenqiTalent?: Record<string, number>;
  shenqiPifu?: Record<string, string>;
  /** 第 186 轮：三人竞技伙伴技能方案选择（C2S_975，partnerId -> 方案序号） */
  arenaPartnerProgram?: Record<string, number>;
  /** 第 183 轮：器灵穿戴槽（slot -> core uuid），不移动背包道具。 */
  shenqiCoreEquip?: Record<string, string>;
  /** 第 183 轮：器灵锁定（uuid -> 0/1）。 */
  shenqiCoreLock?: Record<string, number>;
  /** 第 183 轮：器灵 tempId 反查（uuid -> ShenqiCoreData.ID）。 */
  shenqiCoreTemp?: Record<string, string>;
  /**
   * 第 145 轮：活动小游戏与广告回执台账（663/664 归纳、669/670 钓鱼、496/497 广告），
   * 三组在两表都没有响应类型，服务端只受理 + 记账 + 回 code 0，字段语义见 server/src/actplay.ts。
   */
  actPlay?: {
    guiNa?: { plays: number; bestS: number; lastAt: number };
    fish?: { casts: number; lastFishId: string };
  };
  ad?: { plays: number; lastId: string; at: number; status?: number };
  /**
   * 广告福利白送台账（server/src/adlw.ts）：advertData 的 per-id 已用次数。
   * 495/496/497 在三处都没有响应类型，服务端只能 ack + 记账；奖励在 497 落一次使用后由
   * grantFwItem 发放，上限取 advertData.times（一辈子 N 次，不按天重置）。
   */
  adWelfare?: { used: Record<string, number>; total: number; at: number };
  /** batch60：冒险指南（maoXianData）已领任务台账（MX id -> 1） */
  mxClaimed?: Record<string, number>;
  /** batch60：装备分解累计次数（F_Decompose 真实进度源；C2S_59 成功时累加 r.removed.length） */
  decomposeTotal?: number;
  /** 第 133 轮：跨服矿场 Hex 战场台账（1994/2000/2009/2010/2019/2020/2021/2025/2026），语义见 server/src/hexfield.ts */
  hexfield?: HexSave;
  /**
   * 第 137 轮：ZhanLu「圣主」台账（C2S_1261..1272，登录载荷 tag56/57 下发），
   * 字段语义与表访问见 server/src/zhanlu.ts。
   */
  zhanlu?: {
    huns?: Record<string, { lv: number; star: number; state?: number }>;
    wuHun?: { lv: number; shenghuaLv: number; state?: number };
    skills?: Record<string, number>;
    slots?: (string | null)[];
    jiNian?: Record<string, { num: number; status: number }>;
  };
  /**
   * 第 138 轮：星图 XingTu 台账（C2S_1591/1592/1593/1594，登录载荷 tag5 xingTuInfo），
   * lv 键 = 5 位 nodeId，缺省 0（未点亮）；字段语义见 server/src/xingtu.ts。
   */
  xingTu?: {
    lv?: Record<string, number>;
  };
  /**
   * 第 138 轮：时空沙漏 SandClock 台账（C2S_1601..1606，登录载荷 tag6 shiKongShaLouInfo），
   * points 键 = 时间线 version（"0"/"1"），tasks 键 = SandClockTaskData.id；语义见 server/src/sandclock.ts。
   */
  shaLou?: {
    points?: Record<string, number>;
    starLv?: number;
    tasks?: Record<string, { status?: number; it1?: number; it2?: number }>;
  };
  /**
   * 第 140 轮：大秘境 DamiJing 台账（C2S_317/790/792/793/795/798/801/802/804/805 + S2C_799/800/806），
   * points=累计通关层数（成就进度口径）、ach 键=成就 id、clears 键=mapId、week 键=verNum；
   * 语义见 server/src/damijing.ts（DmjSave）。
   */
  dmj?: {
    points?: number;
    ach?: Record<string, number>;
    clears?: Record<string, { best?: number; ceng?: number; time?: number; deaths?: number; times?: number }>;
    week?: Record<string, { ceng?: number; time?: number }>;
  };
  /**
   * 第 132 轮：私聊台账（C2S_359 列表 / C2S_360 历史 / C2S_363 删除 / S2C_361 推送），
   * key = 对方玩家 id；语义与拼接规则见 server/src/liaotian.ts。
   */
  liaotian?: Record<string, {
    peerId: string;
    peerName: string;
    peerSvr: string;
    peerLv: number;
    unread: number;
    msgs: { from: string; msg: string; time: number; status: number }[];
  }>;
  /**
   * r350 Batch 13A：1.0.486 新增「万圣夜 WYWEve」活动台账（C2S_2151/2152/2153/2154/2155/2156/2157/2158/2159/2161/2162/2163/2167/2179…），
   * 语义见 server/src/modules/activity/wyweve.ts 顶部（配置表 WYW* 本地缺失，只维护状态机，不发明官方数值）。
   */
  wyweve?: {
    signed?: string[];
    claimed?: string[];
    gift?: Record<string, number>;
    exchange?: Record<string, number>;
    pass?: Record<string, number>;
    donate?: number;
    donateItems?: number;
    vit?: number;
    kill?: number;
    day?: string;
    /** 今日已兑换件数（2158.ydcount；跨日随 day 重置） */
    exToday?: number;
    joinAt?: number;
    /** batch28c AC-005 已真发兑换标记（"id:累计件数"），历史补发脚本据此幂等跳过 */
    paid28cExchange?: string[];
  };
  /** r350 Batch 13A：1.0.486 新增「暗阴 NPC」FubenNpc 交互台账（C2S_2178 查询 / 2179 请求 BOSS），key = npc 配置 id */
  anyin?: Record<string, { boss?: number; day?: string }>;
  /** 第 131 轮：外域活动 WYHD 领取台账（签到/礼包次数/战令档位/日常/冒险/尊享），语义见 server/src/wyhd.ts */
  wyhd?: {
    sign?: string[];
    signLei?: string[];
    gift?: Record<string, number>;
    pass?: string[];
    passFund?: boolean;
    daily?: string[];
    dailyWeek?: boolean;
    adv?: string[];
    zunId?: string;
  };
  /** 佣兵 Yongbing（C2S_1001..1010）：字段语义见 server/src/yongbing.ts 顶部 */
  yongbing?: {
    teamId: string;
    name: string;
    friendCoin: number;
    recruitNum: number;
    week: number;
    hires: Array<{ mapId: string; endAt: number; partners: string[] }>;
    logs: Array<{ mapId: string; name: string; touxiangId: string; touxiangKuangId: string; logTime: string }>;
  };
  /** 外观 WaiGuan（C2S_521/523/525/526）：items 以 id 为键，using 按 type 记当前穿戴 id */
  waiGuan?: {
    seeded?: boolean;
    items: Record<string, { type: number; status: number; lv: number; time?: number }>;
    using: Record<string, string>;
  };
  /** 火战/货栈订单板（C2S_501..504）：按日重置，字段语义见 server/src/huozhan.ts 顶部 */
  huozhan?: {
    day: string;
    serial: number;
    refresh: Array<{ free: number; paid: number }>;
    slots: Array<Array<{ uid: string; cfgId: string } | null>>;
    ads: number[][];
    finish: number[];
  };
  /** 银行/仓库（C2S_551..555）：已解锁页数 + 每页自定义页名/图标 id */
  bank?: { unlocked?: number; pages?: { name: string; iconId: string }[] };
  /** 第 80 轮：公会战我方队伍（3 lane × 3 slot 的 playerId，'' = 空槽） */
  guildWar?: { teams?: (string | null)[][] };
  /** 第 14 轮：命运序章 Fate 的存档状态（字段语义见 server/src/fate.ts 顶部） */
  fate?: {
    signinDay?: number; signinClaimed?: string[]; qipanPos?: number; qipanLoops?: number;
    qipanLand?: Record<string, number>; gift1?: Record<string, number>; gift2?: Record<string, number>;
    exchange?: Record<string, number>; exchangeTotal?: number; tasks?: Record<string, number>;
    mibaoStatus?: number; mibaoLunci?: number; mibaoSel?: string[]; mibaoOpenIndex?: number[];
    mibaoOpenItems?: string[]; mibaoPick?: Record<string, number>; actOpen?: number; exOpen?: number;
  };
  /** 第 228 轮：英雄纪元 heroJiYuan 的存档状态（字段语义见 server/src/herojiyuan.ts 的 HjyState） */
  hjy?: {
    eggs?: Record<string, number>;
    claimed?: Record<string, number>;
    draws?: number;
    exch?: Record<string, number>;
    exchTotal?: number;
  };
  /** 第 88 轮：团本活动 TuanBen 的存档状态（字段语义见 server/src/tuanben.ts 顶部的 TbState） */
  tuanben?: {
    anchor?: number; sign?: string[]; signAward?: string[]; jindu?: Record<string, number>;
    received?: Record<string, number>; tasks?: Record<string, number>; cost?: Record<string, number>;
    money?: Record<string, number>; recharge?: Record<string, number>; rankStatus?: number;
  };
  /** 第 89 轮：TBC 前夕活动（tbcqianxi）的存档状态（字段语义见 server/src/tbc.ts 顶部的 TbcState） */
  tbc?: {
    anchor?: number; sign?: string[]; signAward?: string[]; pass?: number; passBuy?: number;
    passNormal?: string[]; passSuper?: string[]; gift1?: Record<string, number>;
    gift2?: Record<string, number>; ex?: Record<string, number>; exDay?: string;
    exToday?: number; donate?: number; kills?: number; enter?: number; enterDay?: string;
  };
  /** 第 90 轮：神秘宝藏（shenmibaozang）的存档状态（字段语义见 server/src/smbz.ts 顶部的 SmbzState） */
  smbz?: {
    ver?: number; sign?: string[]; gift?: Record<string, number>; ex?: Record<string, number>;
    day?: string; today?: number;
  };
  /** 第 91 轮：魔盒（MagicBox）存档——使用中方案 / 6 个方案的 4 槽与名字 / 已激活魔能（语义见 server/src/magicbox.ts 顶部） */
  magicbox?: {
    use?: number;
    schemes?: { name?: string; slots?: string[] }[];
    owned?: Record<string, { lv?: number; suit?: string[] }>;
  };
  /** 第 92 轮：魔塔联动（MT）存档——签到/战令/礼包/兑换/活跃度/抽奖/累充（语义见 server/src/mt.ts 顶部的 MtState） */
  mt?: {
    ver?: number;
    sign?: string[];
    signTotal?: string[];
    gift1?: Record<string, number>;
    gift2?: Record<string, number>;
    gift3?: Record<string, number>;
    ex?: Record<string, number>;
    taskClaimed?: string[];
    passBought?: boolean;
    passFree?: string[];
    passSuper?: string[];
    hyd?: number;
    draws?: Record<string, number>;
    drawGot?: string[];
    prize?: Record<string, number>;
    /** 第 93 轮：小游戏已通关关数（MTGameMainData.id -> 已过关数） */
    game?: Record<string, number>;
    /** 第 93 轮：机缘好感度（roleID -> 状态 / 好感度 / 已领档位 id） */
    favor?: Record<string, { state?: number; hgd?: number; got?: number[] }>;
  };
  /** 第 94 轮：五一活动（LabourDay）存档——签到/战令/礼包/兑换/寻宝（语义见 server/src/labourday.ts 顶部的 LabourState） */
  labour?: {
    sign?: string[];
    pass?: { bought?: boolean; hyd?: number; free?: string[]; super?: string[] };
    gift1?: Record<string, number>;
    gift2?: Record<string, number>;
    ex?: Record<string, number>;
    day?: string;
    xb?: { round?: number; count?: number; sum?: number; got?: Record<string, number> };
  };
  /** 第 189 轮：战令商店 229 购买台账——period 为 30 天窗口序号，counts 记每 shopId 终身/本期已购（server/src/zhanlingshop.ts） */
  zhanlingShop?: {
    period?: number;
    counts?: Record<string, { total?: number; period?: number }>;
  };
  /** 第 100 轮：新手活动（XinShou）存档——签到/任务/礼包/兑换/翻牌（语义见 server/src/xinshou.ts 的 XsState） */
  xinshou?: {
    startAt?: number;
    signed?: string[];
    task1?: Record<string, number>;
    task2?: Record<string, number>;
    gift1?: Record<string, number>;
    gift2?: Record<string, number>;
    ex?: Record<string, number>;
    exDay?: string;
    exToday?: number;
    lun?: number;
    flipped?: Record<string, string>;
    bigPrize?: string;
    bigCount?: Record<string, number>;
    flips?: number;
  };
  /** 第 101 轮：半周年活动（HalfYear）存档——签到/战阶/礼包/兑换/翻牌（语义见 server/src/halfyear.ts 的 HyState） */
  halfyear?: {
    startAt?: number;
    signed?: string[];
    days?: number;
    leiji?: string[];
    passBought?: boolean;
    passFree?: string[];
    passPaid?: string[];
    passCount?: number;
    gift1?: Record<string, number>;
    gift2?: Record<string, number>;
    ex?: Record<string, number>;
    exDay?: string;
    exToday?: number;
    lun?: number;
    flipped?: Record<string, string>;
    bigPrize?: string;
    won?: Record<string, number>;
    flips?: number;
    /** 第 125 轮：集卡（藏品）抽奖 1881/1882/1886——日切免费/广告次数、累计抽数、已领档位
     *  （语义见 server/src/halfyearcangpin.ts 的 HcState） */
    cangpin?: {
      day?: string;
      free?: number;
      ad?: number;
      gold?: number;
      drill?: number;
      total?: number;
      today?: number;
      claimed?: string[];
    };
  };
  /** 第208轮：半周年任务 1887/1888/1889 台账（日任务/累计任务双桶；语义见 server/src/hytask.ts 的 HyTaskState） */
  hyTask?: {
    day?: string;
    dayClaim?: string[];
    allClaim?: string[];
    sign?: number;
    signAll?: number;
    get?: Record<string, number>;
    getAll?: Record<string, number>;
    cost?: Record<string, number>;
    costAll?: Record<string, number>;
    copy?: number;
    copyAll?: number;
    ad?: number;
    adAll?: number;
    mtype?: Record<string, number>;
    mtypeAll?: Record<string, number>;
    hydHigh?: number;
    hydToday?: number;
    hydSum?: number;
  };
  /** 第209轮：回归活动 HuiGui 任务/签到台账（阶段与签到日从 startAt 起算，语义见 server/src/hgact.ts） */
  hgAct?: any;
  /** 第210轮：宝石系统台账（slots/parts/duo，见 server/src/baoshi.ts） */
  baoshi?: any;
  /** 第 95 轮：公会矿场（GuildMine）存档——报名周期 / 取消次数 / 报名奖励周期 / 名人堂已领赛季（语义见 server/src/guildmine.ts 的 GmSave） */
  guildMine?: {
    week?: string;
    cancelWeek?: string;
    cancelNum?: number;
    awardWeek?: string;
    hof?: string[];
  };
  /** 第 96 轮：符文（FuWen）存档——已激活符文等级/阶数/启用、每日免费与广告次数（语义见 server/src/fuwen.ts 的 FwSave） */
  fuwen?: {
    runes?: Record<string, { lv?: number; jieji?: number; qi?: number }>;
    day?: string;
    free?: number;
    ad?: number;
    total?: number;
    today?: number;
  };
  /** 第 98 轮：排行榜（PeakRank 1866-1873 / HuoDongRank 2121-2128）已领任务 id 与已领礼包榜单 id */
  rank?: { claimed?: string[]; gifts?: string[]; rankPaid28e?: Record<string, string> };
  /** 第 97 轮：烤肉（KaoRou）存档——队伍/驻战阵容、体力与购买次数、待领烤肉、已领记录、战报（语义见 server/src/kaorou.ts 的 KrSave） */
  kaorou?: {
    team?: { playerId: string; skillIdx?: number }[];
    defense?: { playerId: string; skillIdx?: number }[];
    stamina?: number;
    stamAt?: number;
    buys?: number;
    items?: { tempId: string; count: number }[];
    claimed?: string[];
    logs?: string[];
  };
  /** 第 99 轮：世界 Boss 双族存档（试炼 WorldBoss / TBC 世界 Boss，语义见 server/src/worldboss.ts 的 WbSave） */
  worldBoss?: {
    day?: string;
    tries?: number;
    bought?: number;
    clear?: Record<string, number>;
    dmg?: Record<string, number>;
    claimed?: string[];
    logs?: { ts?: number; nandu?: number; bossName?: string; hurt?: number }[];
    tbcHurt?: number;
    tbcKills?: number;
    gift?: Record<string, number>;
  };
  /** 第 161 轮：主界面握手族台账（功能预告领取 pre[id]=3、副本清扫红点当日开关 cleanDay） */
  mainui?: {
    cleanDay?: string;
    pre?: Record<string, number>;
  };
  /** 第 102 轮：前线战场（魔墟战场 Battlefront）存档——荣誉/积分/周荣誉/击杀/场次/胜场/已领任务/出战伙伴（语义见 server/src/battlefront.ts 的 BfState） */
  battlefront?: {
    honor?: number;
    score?: number;
    weekHonor?: number;
    lastWeekHonor?: number;
    kills?: number;
    battles?: number;
    wins?: number;
    claimed?: Record<string, number>;
    team?: { id: string; idx: number }[];
    signed?: number;
  };
  /** 第 104 轮：幻境战场（HJZC fhjzc10001–10003）每日进度——day=自然日、enter=今日进场次数、
   * counts 按 HJZCTaskData.finishConditionPars[0] 归类（boss/ore/box/pk/jy 的完成次数）、guildAtt=公会属性开关（0/1）、
   * map=登记的战场场景标记（fhjzc* 不在 MapConfig，所以不写 p.mapId，避免污染 returnMapId） */
  hjzc?: { day?: string; enter?: number; counts?: Record<string, number>; guildAtt?: number; map?: string };
  /** 第 105 轮：幻境 / 世界 Boss 的伙伴（助战）队伍——键 = 'hj:<幻境类型>' 或 'wb:0'，值 = 伙伴 id 数组 */
  partnerTeams?: Record<string, string[]>;
  /** 第 171 轮：伙伴方案上场台账——键 'skill:<scene>:<伙伴id>' / 'moneng:<scene>:<伙伴id>'，值 = 方案序号 */
  partnerSlot?: Record<string, number>;
  /** 第 173 轮：巅峰榜礼包领取台账（key=hd_chongqian/hd_costgold，1=已领；第 228 轮起 2047 真发货）。 */
  springPeakGift?: Record<string, number>;
  /** 第 228 轮：巅峰榜任务领取台账（key=SpringHuodongTaskData.id，1=已领；2044 据此幂等）。 */
  springPeakTask?: Record<string, number>;
  /** 第 175 轮：名人堂一键领取台账（key=mingRenTangData.id，1=已领；621 据此回 state=3）。 */
  hofClaimed?: Record<string, number>;
  /** 第 182 轮：技能方案状态——idx=当前使用的 SkillOrderData Custom 行序号（0 起）、names=改名台账。 */
  skillPreset?: { idx: number; names: Record<string, string> };
  /** 第 180 轮：职业皮肤引导确认台账——键 '934:1'|'934:2'|'935'|'936'，true=已确认（服务端主动 push 只发一次）。 */
  jobSkinSel?: Record<string, boolean>;
  /** 第 179 轮：公会津贴赠送台账——day=自然日、sent=当日各类型已送次数、records=赠送记录（上限 200 条）。 */
  jinTie?: {
    day?: string;
    sent?: Record<string, number>;
    records?: Array<{ typeId?: string; playerId?: string; playerName?: string; getTime?: string; getCount?: number; isGet?: number }>;
  };
  /** 第 177 轮：新兵训练营台账（已领任务 / 补给与礼包已购次数）。 */
  xbTrain?: {
    claimed?: Record<string, number>;
    supply?: Record<string, number>;
    gift?: Record<string, number>;
  };
  /** 第 82 轮：副本内已领取宝箱（FubenConfig.boss 列的下标），S2C_343/727 据此置 state=2 */
  fubenBoxes?: number[];
  /** 第 82 轮：本次副本死亡次数（S2C_336 回给客户端做复活提示） */
  fubenDeaths?: number;
  /** 第 192 轮：副本次数台账（FubenConfig.freeTimes + GM 当日授予 - 当日已用；day=自然日）。 */
  fbFree?: { day?: string; used?: Record<string, number>; granted?: Record<string, number> };
  /** 第 193 轮：声望累计点数（key=ShengWangData.type，如 10011）。等级由 shengwang.ts 按 need 阈值换算。 */
  shengWang?: { points?: Record<string, number> };
  /** 第 194 轮 M1-a：技能 CD 台账（key=技能 realId，value=可再用的绝对毫秒时间戳）。 */
  skillCd?: Record<string, number>;
  /** 第 195 轮：追赶助力 2061–2064 台账（stage=当前阶段；claimed=已领任务 id；
   *  day=UTC+8 自然日；gift=当日已领每日奖励 id；kills=当日击杀 tid 次数；signin=当日签到领取次数）。 */
  zgzl?: { stage?: number; claimed?: string[]; day?: string; gift?: string[]; kills?: Record<string, number>; signin?: number };
  /** 第 196 轮：战前签到 2141/2142 台账（anchor=14 天窗口起点；sign=已领 ZhanQianSignData.id）。 */
  zhanQian?: {
    anchor?: number;
    sign?: string[];
    /** 第 201 轮：团本战备任务/礼包台账（zhanqian.ts 的 ZqState，日切 UTC+8） */
    day?: string;
    dayClaim?: string[];
    seasonClaim?: string[];
    kills?: Record<string, number>;
    killsAll?: Record<string, number>;
    mtype?: Record<string, number>;
    mtypeAll?: Record<string, number>;
    /** batch60：当日 / 本轮按 Official MonsterData.quality 的击杀次数（F_KillMonsterByQuality） */
    quality?: Record<string, number>;
    qualityAll?: Record<string, number>;
    hydSum?: number;
    hydDay?: string;
    hydHigh?: number;
    gift?: Record<string, Record<string, number>>;
  };
  /** 第 197 轮：副本伤害统计（S2C_340 的玩家级台账，仅统计当前副本图，进图复位） */
  fubenStat?: { mapId?: string; hurt?: number; cure?: number; boss?: number; die?: number; at?: number };
  /** 第 203 轮：愚人节星耀寻宝台账（aprilfools.ts 的 AfState：累计次数/星耀等级/星耀值/已领累计档） */
  af?: { sum?: number; starLv?: number; starNum?: number; leiji?: string[] };
  /** 第 262 轮：弹珠小游戏台账（tantan.ts 的 TanState：累计抽取次数/免费次数/免费日切/已领累计档/最近抽中 id 环） */
  aft?: { sum?: number; free?: number; freeDay?: string; leiji?: string[]; grid?: string[] };
  /** 189：副本 BOSS 首杀 / 亲交领取账本（fubenclaim.ts 的 FcState；老档缺失 → 运行时惰性建 {}） */
  /** 第 189 轮 Batch-C1：公会伙伴方案(1119) 与对决不难度选择(1123) 留痕 */
  ga?: { huoBanPrograms?: Record<string, number>; duelPick?: { level: number; targetId: string; serverId: string; at: number } };
  fubenClaim?: {
    claimed?: Record<string, true>;
    qingjiao?: Record<string, { count: number; done: boolean }>;
    /** batch33：C2S_324 首杀已发过的 bossId（与 claimed 共用同一把幂等闸，见 fuben_room 324）。 */
    firstKillPaid?: Record<string, true>;
    /** batch33：跨重进同图首杀完成日（YYYY-MM-DD），323 的 firstKill=2 依据。 */
    firstKillDoneDay?: Record<string, string>;
  };
  /** 第 82 轮：C2S_124 的激活开关（客户端收到回包后取反） */
  fubenJiHuo?: number;
  /** 已拥有的坐骑 id（MountSystemData.id） */
  mounts?: string[];
  /** 正在展示（骑乘）的坐骑 id，空串表示没有 */
  mountShowId?: string;
  /** 第 260 轮：主线剧情战斗是否已看完（0/undefined=未看 ⇒ 登录 S2C_3.lookPlot=1 让客户端进 PlotMainUI；2=已看完）。 */
  plotDone?: number;
  /** r357 Batch 15A：基础曲线已按官服 lv16/17 标定；旧档的 hp/mp 是按老上限存的，
   *  首次登录要抬到新上限，否则立刻被「HP<80% 自动进食」判定吃掉 2 个 I0050001（L11 回归实测）。 */
  attrCurveV2?: number;
  /** 坐骑等级（maJiuLvData.lv） */
  maJiuLv?: number;
  /** 第 142 轮：每匹坐骑的等级（MountSystemData.id → 等级；缺省视为 1 级） */
  mountLvs?: Record<string, number>;
  /** 第 142 轮：体验坐骑（MountSystemData.term > 0）的到期时间戳（ms） */
  mountTerms?: Record<string, number>;
  /** 第 142 轮：当前骑乘的坐骑 id，空串 = 未骑乘（C2S_686 / C2S_687 维护） */
  ridingMount?: string;
  /** 累计登录天数（签到用），每次登录 +1（同一天多次登录只算一次） */
  loginDays?: number;
  /** 最近一次记 loginDays 的日期 YYYY-MM-DD */
  lastLoginDay?: string;
  /** 已领取的每日签到（SpringSignedData.id） */
  signClaimed?: string[];
  /** 已领取的累计签到奖励（SpringSignedAwardData.id） */
  signTotalClaimed?: string[];
  /** 福利「签到」已领取的每日奖励（QianDaoDayRewardData.id） */
  qdClaimed?: string[];
  /** 福利「签到」已领取的累计奖励（LeiJiRewardData.id） */
  qdTotalClaimed?: string[];
  /** 已购买的基金（fundData.type → true） */
  funds?: Record<string, boolean>;
  /** 已领取的基金档位（`type:cfgId[:1]`） */
  fundClaimed?: string[];
  /** 第 155 轮累充 1091/1092/1093 独立状态（与 MT 累充礼包 gift3 隔离） */
  leiChong109?: { claimedDays?: number[]; claimedSum?: number[]; recharge?: number };
  /** 第 157 轮：海外首通/首杀 ShouTongJingZhu 1471/1472/1473（本地拟合窗口与领取状态） */
  haiWaiActive?: { view: number; endTime: number; claimed?: Record<string, number> };
  /** 春节礼包购买次数（`type:giftId` → 次数） */
  springGift?: Record<string, number>;
  /** 是否已购买春节战令 */
  springPass?: boolean;
  /** batch25i：春节战令已购活跃度点数（750 购买） */
  springPassCount?: number;
  /** 已领取的战令档位（`id` / `id:1`） */
  springPassClaimed?: string[];

  /** 第 162 轮：轮制活动精造整理/钓鱼小游戏台账（按日重置） */
  lunzhiMini?: {
    day: string; guiNaUsed: number; guiNaFreeUsed: number; guiNaStartAt: number; guiNaWins: number;
    fish: Record<string, { startAt: number; freeUsed: number; caught: number }>;
  };
  /** 第 164 轮：装备自动分解设置（C2S_60 DecomposeSet 原样落档，客户端 playerData.decomposeSetData 同构） */
  decomposeSet?: {
    qualityInfo: { it1: number; it2: number; it3: number }[];
    isHigtScore: number;
    isBind: number;
    isUnlockedHuanhuaEquip: number;
    isMonengEquip: number;
  };
  /** 第 166 轮：幻境宝箱（943）最近一次领取时间（毫秒），离线收益按 HuanjingConst.offlineTime 窗口折算 */
  huanjingBox?: { lastMs: number };
  /** batch26j TC-025：幻境通关最高层台账（type 1/3/5 -> 已通最高 ceng，缺省 0=未通关），941 据此下发 one/three/five */
  huanjingPass?: { '1'?: number; '3'?: number; '5'?: number };
  /** 第 166 轮：团本分层首通领取台账（"mapId_层数" → 2 已领；缺省视为未领） */
  tfShouTong?: Record<string, number>;
  /** 第 167 轮：托管加时间 TuoGuan 台账（claimed[id]=3 已领；addMs 累计加时长毫秒；kills 按怪物 tid 计击杀） */
  tuoguan?: {
    claimed?: Record<string, number>;
    addMs?: number;
    kills?: Record<string, number>;
    /**
     * r315：托管运行态（`S2C_404` 三态状态机唯一真相；缺省 = state 0 = 未托管）。
     * 纯增量字段：老档缺它时读侧 `gjRunOf()` 归一化为 state 0，404 行为与 r314 逐字节一致。
     * 语义与上限见 `server/src/tuoguanstate.ts` 头注释（logs ≤100、loot ≤60 键、stats 4 个累计数）。
     */
    run?: {
      /** 0 未托管 / 1 托管中 / 2 已结束待结算 */
      state: 0 | 1 | 2;
      /** 本次托管开始毫秒（= 404.startTime 来源） */
      startMs: number;
      /** state=2 时写：结束毫秒（手动停止 = now；上限/离线到期 = startMs+capMs） */
      endMs?: number;
      /** 开托管所在图（state=2 时置空，官服该帧省略 mapId） */
      mapId?: string;
      /** = 404.beforeMap（托管前所在地） */
      beforeMap?: { mapId: string; x: number; y: number };
      /** 本次上限毫秒（robotBossFreeTime + 特权 + 加时）* 3600000 */
      capMs?: number;
      /** 累计收益（= 407 末值；state=2 时冻结） */
      stats?: { money: number; exp: number; monsterNum: number; bossNum: number };
      /** tempId -> count 聚合（= 404.items 来源，仅展示台账、不落 bag7） */
      loot?: Record<string, number>;
      /** 最近战报环形缓冲（≤100 条，与 406 下发内容同源） */
      logs?: Array<{ type: number; log: string }>;
    };
  };
  /** 第 189 轮 Batch-B2：托管挂机设置（GuaJiSet 的 1:1 落库形态；404 回带，403 整体覆盖） */
  tuoGuanSet?: {
    autoTransfer: number;
    autoBuyDrug: number;
    monsterId: string[];
    mapId: string;
    gjPoint: { it1: number; it2: number };
    jumpBossId: string[];
  };
  /** 第 189 轮 Batch-B2：点金 DianJin 每日状态（dayKey 不符即视为已重置） */
  dianjin?: {
    dayKey: string;
    freeUsed: number;
    paidUsed: number;
    adUsed: number;
  };
  /** 第 189 轮 Batch-B2：无钱包字段的数字代币（10201/10202 …）→ 余额；键是货币 id 字符串 */
  wallets?: Record<string, number>;
  /** 第 189 轮 Batch-B2：匕钻兑换台账（仅审计，正确性依赖 money/gold/wallets） */
  bzEx?: { day?: string; used?: Record<string, number> };
  /** 第 189 轮 Batch-B3a：春节余项台账（744 兑换限购/日上限、756 礼物三页已领、761 传家宝等级）。
   *  recharge 是「累计充值源晶（chunjie_huodong）」的唯一挂点：本仓库没有任何充值流水，
   *  没人写它时保持 undefined，756/757 就按未接处理（与 labourday.ts:484 的 1763 同口径）。
   *  day 是 UTC+8 自然日，跨日只清 dayCount；行限购（exchange/gift3/cjb）永久累计。 */
  spring?: {
    day?: string;
    dayCount?: number;
    exchange?: Record<string, number>;
    gift3?: Record<string, number>;
    cjb?: Record<string, number>;
    recharge?: number;
  };
  /** 第 189 轮 Batch-B3c：符文职业选择 / 福利领取 / 道士任务 / 邀请码（结构同 fwdsp.ts 的 DspSave） */
  dsp?: {
    poolJob?: Record<string, number>;
    fuliClaimed?: string[];
    dsClaimed?: string[];
    dsMentor?: Record<string, number>;
    invite?: { code?: string; invitedBy?: string; invited?: number; until?: number };
  };
  /** 第 167 轮：一键助手 yiJianZhuShou 台账（day 自然日，跨日清空 claimed；claimed[id]=2 已领） */
  zhushou?: {
    day?: string;
    claimed?: Record<string, number>;
  };
  /** 第 168 轮：团本额外奖励台账（331 面板回发 332 领取；key = "mapId|itemId" → 1 已领） */
  fubenEwai?: Record<string, number>;
  /** 第 168 轮：团本结算台账（318 每次退出团本图推结算面板，同一张图同一自然日只发一次物品） */
  fubenSettle?: Record<string, string>;
  /** 第 169 轮：战团 ZhanTuan 台账（mapId 挂机图 / startMs 挂机起点 / cards 卡片加成状态 / tasks 任务领取态） */
  zhantuan?: {
    mapId?: string;
    startMs?: number;
    cards?: { uuid: string; status: number }[];
    tasks?: Record<string, number>;
    challenges?: Record<string, number>;
    lichengbei?: Record<string, number>;
    talents?: Record<string, number>;
    talentTotal?: number;
  };
  /** 邮件（C2S_151/152/153/154/155） */
  mails?: MailRecord[];
  /**
   * r354 Batch 13E（P7 ⑤/⑨）：竞技场 PvP 台账落盘（改前只在进程内存，重启即归零 ⇒ 639/644 可重复领奖）。
   * 语义见 modules/arena/arenapvp.ts 的 PvpSave / pvpLoad / pvpStore；logs 只留最近 10 条。
   * 诚实边界：回放档案（642 用的双视角 body）仍只在内存，重启后 642 继续诚实拒绝（code=-1）。
   */
  pvp?: {
    challengeCount: number;
    winCount: number;
    score: number;
    bought: number;
    claimedMilestones: number[];
    claimedShengya: string[];
    signedUp: boolean;
    logs: Record<string, unknown>[];
  };
  /** 好友列表（只存真实玩家 id；第 223 轮去假数据） */
  friends?: string[];
  /** 黑名单（只存真实玩家 id；第 223 轮新增） */
  blacklist?: string[];
  /** 入向好友申请（只存申请人真实玩家 id；第 224 轮从内存 Map 落盘，出向由对方台账反查，避免双写漂移） */
  friendApplyIn?: string[];
  /** 帮派（单机：玩家自建，成员仅自己） */
  guild?: {
    id: string; name: string; lv: number; money: number; notice: string;
    members: { id: string; name: string; lv: number; vocation: number; rank: number; zhanli: number; weekCount: number; tatalContributor: number; gongXian?: number }[];
    auto?: number;
    limitLv?: number;
    applies?: { id: string; name: string; lv: number; zhanli: number; vocation: number; touxiang: string }[];
    donate?: { money: number; gold: number };
    /** r318 Stage 2a：**当日**捐献次数（键 = Familydonateitem.id）。老档没有该字段 ⇒ 读时按今日 0 次重建。 */
    donateDay?: { dayKey: string; counts: Record<string, number> };
    /** 帮派仓库（268 存取、270 列表） */
    store?: ItemRecord[];
    /** 第 189 轮 Batch-B5：帮派技能（262 学等级 / 283 升品阶），键是 FamilySkillCfg.id */
    skills?: Record<string, number>;
    skillGrades?: Record<string, number>;
    log?: { eventId: string; eventParam: string }[];
    /** 第 77 轮：入会邀请列表（256）/ 弹劾会长投票（247） */
    invites?: { id: string; name: string; lv: number; vocation: number; zhanli: number }[];
    impeach?: { votes: string[]; startAt?: number };
    /** 第 162 轮：公会旗帜 bg,bgColor,icon,iconColor */
    flag?: string;
    /** 第 257 轮：帮派 Boss 台账（键 = GuildBossData.id，与 271/272/273/274 同一套键）。
     *  on=1 已召唤（Boss 未击杀/已击杀待领）；dmg=本轮额外注入伤害（GM gbDamage 用，正常玩法恒 0）；
     *  claim=已领伤害奖励的周键（guildmine.gmWeekOf().key）；box=已开宝箱个数（对应 GuildBossData.box 下标）。 */
    boss?: Record<string, { on?: number; dmg?: number; claim?: string; box?: number }>;
    /** batch26h TC-020：公会终极 Boss Buff 台账（1818 落盘；rechain 后同公会共享同一对象）。 */
    ultBuff?: { claimed?: number; buff?: Record<string, string>; log?: Array<{ playerId: string; playerName: string; group: string; buffId: string; lv: number; at: number }> };
  };
  /** 第 189 轮 Batch-B4：14 个 HOT-only 号统一台账（键自带协议号前缀） */
  b4Ledger?: Record<string, number>;
  /** 第 226 轮：本地模拟充值台账 + 充值活动状态（语义见 server/src/recharge.ts 的 RcState；每单 sim=1 = 本地设计值·非官方还原）。 */
  recharge?: unknown;
  /** 第 264 轮：源晶累充礼包台账（fam -> 配置行 id -> 已领次数）；eve=1446/1447（ElevenGift3Data）、apr=1864/1865（AprilFoolsYuanJingData）。 */
  yj?: { eve?: Record<string, number>; apr?: Record<string, number> };
  /** 第 228 轮：C2S_188 上传的快捷技能栏（登录载荷 tag11 与 S2C_188 回包都用它；不再硬编码 skillId）。 */
  skillQuick?: { index?: number; skillId?: string; auto?: number }[];
  /** 第 189 轮 Batch-B6：跨服登录握手快照（只记来源，绝不落 token）。 */
  crossLogin?: { accId?: string; svrId?: string; pid?: string; playerId?: string; hot?: boolean; at?: number };
  /** r310/r311 回放/测试钩子（GM setstat 写入）：把 maxHp/maxMp/defense 钉到官服真值，产品成长公式不变。 */
  statOverride?: { maxHp?: number; maxMp?: number; defense?: number; attack?: number };
  /** 第 189 轮 Batch-B4：半周年寻宝抽奖进度（C2S_1884 → TanBaoInfo） */
  tanbao?: { lunCi?: number; count?: number; sumCount?: number; nowCount?: Record<string, number> };
  /** 第 189 轮 Batch-B4：TBC 首充领取标记（C2S_1611） */
  tbcFirstCharge?: { key: string; at: number };
  /** 第 189 轮 Batch-B4：魔塔预伤害面板标记（C2S_1415 清；当前无 1412 生产者） */
  preHurt?: { mapId: string; at: number; damage?: number; left?: number; key?: number };
}

export interface TaskState {
  id: string;
  status: number;
  count: number[];
}

/** One stack in a bag. uuid is stable per stack so the client can track it. */
export interface ItemRecord {
  /** 第 189 轮 Batch-B1：装备锁（C2S_56 切换，ItemInfo.isLock 下发；1 = 已锁） */
  lock?: number;
  /** 强化等级（铁匠铺 C2S_63 升的，0 = 未强化） */
  upLv?: number;
  /** 第 141 轮：这件装备当前应用的幻化外观（ItemInfo.huanHEquipId，C2S_692 写入） */
  huanHEquipId?: string;
  /** 第 165 轮：已落库的精造属性（ForgeResp.forgeAttr，C2S_61 type=1 写入） */
  forgeAttr?: Array<{ attrName: string; attrParam: string; quality: number }>;
  /** 第 165 轮：精造战力 8 职业（ItemInfo.forgeScore） */
  forgeScore?: number[];
  /** 第 165 轮：精造幸运值（累计到 EquipsStageData.jingZaoLucky 时必出品质 5） */
  lucky?: number;
  /** 第 165 轮：已投入的精造石总数（C2S_69 重置的入口门槛） */
  stone?: number;
  /** 第 165 轮：精造 type=0 的预览属性（客户端不回传属性，保存时用这份） */
  pendingForge?: Array<{ attrName: string; attrParam: string; quality: number }>;
  /** 第 165 轮：重铸后的附加属性（ItemInfo.appAttr，Str2Msg：strValue 键 / strValue2 数值） */
  appAttr?: Array<{ strValue: string; strValue2: string }>;
  /** 第 165 轮：洗练阶数占位（重铸门槛 refineJieji<=0 用） */
  refineJieji?: number;
  /** 第 165 轮：重铸次数（ItemInfo.reForgeCount，仅热更表有该字段） */
  reForgeCount?: number;
  /** 第 165 轮：重铸 type=0 的预览属性 */
  pendingAppAttr?: Array<{ strValue: string; strValue2: string }>;
  /** 第 165 轮：突魄等级（ItemInfo.leapEquipLv，仅热更表有该字段） */
  leapEquipLv?: number;
  /** 第 178 轮：装备星级（ItemInfo.start.it1，C2S_71 升星写入，0..5） */
  star?: number;
  /** 第 178 轮：星内进度（ItemInfo.start.it2，0..9，满 9 进下一星） */
  starProgress?: number;
  /**
   * 第 214 轮：随机属性装备实例（魔盒族 1291/1292 的基础）。
   * mainAttr/specificAttr/appAttr 是「这件装备」实际洗出的属性，键=属性名、值=数值字符串（Str2Msg 口径）。
   * 老存档没有该字段时视为「没有随机实例」，下发仍回落到配置表的固定属性（等价于旧行为）。
   * r316 Stage 2：野外掉落的装备在击杀时就掷好实例（rollDrops → ctx.drops → 拾取落盘），
   * zhanli 是随实例一起的战力折算（官服 lv9 实例 29~51）。
   */
  random?: {
    mainAttr: Array<{ strValue: string; strValue2: string }>;
    specificAttr: Array<{ strValue: string; strValue2: string }>;
    appAttr: Array<{ strValue: string; strValue2: string }>;
    zhanli?: number;
  };
  /**
   * 第 214 轮：魔盒腐化结果（C2S_1303 写入 / C2S_1304 清除）。
   * type: 0 无 / 1 成功 / 2 失败；attr 是腐化出的属性（ForgeAttr 形状，ItemInfo.fuhuaAttr 下发）。
   */
  fuhua?: { type: number; attr: Array<{ attrName: string; attrParam: string; quality: number }> };
  uuid: string;
  tempId: string;
  count: number;
  /** 来源标记（ItemInfo.source=28；官服 S2C_8 已穿样本恒 0，batch40 用于共鸣计数：0 不计，缺省按已穿兼容） */
  source?: number;
  /** 背包维度：0 主背包 / 1 仓库 / 2 bodyEquip1 / 3 bodyEquip2 / 4 装备包 / 5 食物包 / 6 银行 / 7 托管 */
  bag?: number;
  /** 在所属背包/装备栏里的格子序号 */
  slot?: number;
}

/**
 * Batch 16A：账号登记记录（world.json 顶层 `accounts`，key = accId）。
 * 只存加盐 scrypt 哈希，不存明文；字段语义见 core/accounts.ts。
 */
export interface AccountRecord {
  accId: string;
  algo: 'scrypt';
  /** 十六进制盐（16 字节） */
  salt: string;
  /** 十六进制 scrypt 派生值（keylen 字节） */
  hash: string;
  keylen: number;
  N: number;
  r: number;
  p: number;
  createdAt: number;
  updatedAt: number;
  lastLoginAt?: number;
  /** 连续密码错误次数（成功登录或锁定时清零） */
  failCount?: number;
  /** 锁定到期时间戳（毫秒，0/缺省 = 未锁） */
  lockUntil?: number;
  /** 老账号迁移标记：该账号在设密之前就有角色存档 */
  migratedFrom?: 'legacy';
}

interface WorldFile {
  version: number;
  /** batch36：开服时间（毫秒）。缺失时以最早角色 createdAt 初始化并落盘；S2C_1/S2C_2 openTime 下发此值。 */
  openServerTime?: number;
  players: PlayerRecord[];
  /** 拍卖行在售挂牌（种子数据 + 玩家上架；玩家已购/下架的会被移除） */
  auction?: unknown[];
  /** Batch 16A：账号登记表（accId -> 记录）。老存档没有这个键，读写时按空表兜底。 */
  accounts?: Record<string, AccountRecord>;
  /**
   * 20N：大使馆名望（**同服共享**，客户端 DaShiGuanUpLvDlg 底部文案「同服共享·服务器下全角色共享」），
   * key = verNum（'0' 星辉城 / '1' 沙特斯）→ {lv, domate}。老存档没有这个键，读写时按空表兜底。
   */
  embassy?: Record<string, { lv: number; domate: number }>;
}

/**
 * P5-3 / §22.3：写盘观测口径。默认只累计在内存里（不打印、不改变写盘策略）；
 * STORE_STATS=1 时由 maybeStartStoreStats() 周期性输出一行，并在进程退出时补一行。
 * 所有耗时单位均为毫秒；bytes 是 UTF-8 字节数。
 */
export interface StoreStatsSnapshot {
  dirty: boolean;
  flushing: boolean;
  saveCount: number;
  flushCount: number;
  flushFailCount: number;
  flushSyncCount: number;
  /** 当前排队等待落盘的 save() 次数（尚未被一次成功 flush 消化的累计值）。 */
  pendingSaves: number;
  /** 最近一次 flush 启动时看到的排队深度。 */
  lastQueueDepth: number;
  maxQueueDepth: number;
  lastBytes: number;
  totalBytes: number;
  lastStringifyMs: number;
  totalStringifyMs: number;
  lastWriteMs: number;
  totalWriteMs: number;
  lastRenameMs: number;
  totalRenameMs: number;
  lastFlushMs: number;
  totalFlushMs: number;
  lastFlushAt: number;
  avgFlushMs: number;
  p50FlushMs: number;
  p95FlushMs: number;
  maxFlushMs: number;
}

const FLUSH_SAMPLES = 512;

function pct(samples: number[], p: number): number {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

/** 一行可被日志采集的统计（仅 STORE_STATS=1 时被调用）。 */
export function formatStoreStats(s: StoreStatsSnapshot): string {
  const f = (n: number) => n.toFixed(3);
  return `[STORE_STATS] save=${s.saveCount} flush=${s.flushCount} fail=${s.flushFailCount} sync=${s.flushSyncCount}`
    + ` pending=${s.pendingSaves} queue=${s.lastQueueDepth}/${s.maxQueueDepth}`
    + ` bytes=${s.lastBytes}/${s.totalBytes}`
    + ` avg=${f(s.avgFlushMs)} p50=${f(s.p50FlushMs)} p95=${f(s.p95FlushMs)} max=${f(s.maxFlushMs)}`
    + ` stringify_avg=${f(s.flushCount ? s.totalStringifyMs / s.flushCount : 0)}`
    + ` write_avg=${f(s.flushCount ? s.totalWriteMs / s.flushCount : 0)}`
    + ` rename_avg=${f(s.flushCount ? s.totalRenameMs / s.flushCount : 0)}`
    + ` dirty=${s.dirty ? 1 : 0} flushing=${s.flushing ? 1 : 0}`;
}

export class World {
  private file: string;
  private data: WorldFile;
  /** P0-1 存盘改造（2026-11-29，模式取自镇邪人 game/player/saver.go 的脏标记存盘）： */
  /** markDirty 后 1s debounce 异步原子写；flush() 收敛为「临时文件先行、rename 换名」； */
  /** flushSync() 仅用于信号/退出钩子。save() 506 处调用点语义变为 markDirty，不改名。 */
  private dirty = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private flushing = false;
  private dirtyDuringFlush = false;
  private lastFlushAt = 0;
  private lastFlushMs = 0;
  private saveCount = 0;
  private flushCount = 0;
  private flushFailCount = 0;
  private flushSyncCount = 0;
  private pendingSaves = 0;
  private lastQueueDepth = 0;
  private maxQueueDepth = 0;
  private lastBytes = 0;
  private totalBytes = 0;
  private lastStringifyMs = 0;
  private totalStringifyMs = 0;
  private lastWriteMs = 0;
  private totalWriteMs = 0;
  private lastRenameMs = 0;
  private totalRenameMs = 0;
  private totalFlushMs = 0;
  private flushSamples: number[] = [];
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private static DEBOUNCE_MS = 1000;

  constructor(file: string) {
    this.file = file;
    mkdirSync(dirname(file), { recursive: true });
    this.data = existsSync(file)
      ? JSON.parse(readFileSync(file, 'utf8')) as WorldFile
      : { version: 1, players: [] };
    // r301：初始存档缺文件时立即落一份（探针/审计在启动后读 WORLD_FILE 找 test1/test2 等夹具角色；
    // 以前靠「起服前手动 cp server/data/world.json」的纪律，漏 cp 会让 186 个读盘探针全部 ENOENT 假红——
    // 2026-11-29 acc-1201 实测 56 红。空世界落盘比隐式依赖纪律稳：登录创建角色时不会覆盖已有档）。
    if (!existsSync(file)) void this.flush();
    this.maybeStartStoreStats();
  }

  /** 只有显式 STORE_STATS=1 才输出；默认零日志、零定时器、零 exit 钩子。 */
  private maybeStartStoreStats(): void {
    if (process.env.STORE_STATS !== '1') return;
    const raw = Number(process.env.STORE_STATS_INTERVAL_MS ?? 60_000);
    const intervalMs = Number.isFinite(raw) && raw > 0 ? raw : 60_000;
    this.statsTimer = setInterval(() => {
      console.log(formatStoreStats(this.storeStats()));
    }, intervalMs);
    this.statsTimer.unref?.();
    process.once('exit', () => {
      console.log(formatStoreStats(this.storeStats()));
    });
  }

  listByAccount(accountId: string): PlayerRecord[] {
    return this.data.players.filter((p) => p.accountId === accountId);
  }

  /** Batch 16A：账号登记表（world.json 顶层 accounts）。老存档缺键时按空表创建，save() 会写回。 */
  accounts(): Record<string, AccountRecord> {
    if (!this.data.accounts) this.data.accounts = {};
    return this.data.accounts;
  }

  /** 20N：同服共享的大使馆名望台账（world.json 顶层 embassy；所有角色共用一份）。 */
  embassy(): Record<string, { lv: number; domate: number }> {
    if (!this.data.embassy) this.data.embassy = {};
    return this.data.embassy;
  }

  byId(id: string): PlayerRecord | undefined {
    return this.data.players.find((p) => p.id === id);
  }

  /** batch36：开服时间。首次缺失时以最早角色 createdAt 初始化并落盘（save）；无角色回落 now（后续建角不改已落值）。 */
  openServerTime(): number {
    const cur = Number(this.data.openServerTime);
    if (Number.isFinite(cur) && cur > 0) return cur;
    let best = 0;
    for (const p of this.data.players) { const c = Number(p.createdAt); if (Number.isFinite(c) && c > 0 && (!best || c < best)) best = c; }
    this.data.openServerTime = best || Date.now();
    this.save();
    return this.data.openServerTime;
  }

  /** 第 71 轮：返回玩家数组的活引用，供 rechainGuilds 把各玩家 guild 重链到共享 canon 对象。 */
  allPlayers(): PlayerRecord[] {
    return this.data.players;
  }

  create(input: Omit<PlayerRecord, 'id' | 'createdAt' | 'lv' | 'exp' | 'mapId' | 'mapX' | 'mapY' | 'money' | 'gold' | 'items' | 'tasks' | 'acceptable' | 'doneTasks'>): PlayerRecord {
    const p: PlayerRecord = {
      ...input,
      id: `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`,
      lv: 1,
      exp: 0,
      mapId: 'm1001',
      mapX: 50,
      mapY: 29,
      money: 0,
      gold: 0,
      createdAt: Date.now(),
      // 起始背包内容：食物 + 药水，够验证背包/使用流程
      items: [
        { uuid: 'it-1', tempId: 'I0050001', count: 5 },
        { uuid: 'it-2', tempId: 'I0060001', count: 3 },
        { uuid: 'it-3', tempId: 'I0020133', count: 1 },
      ],
      tasks: [],
      // 新手主线从「剿灭鼠人」开始（TM1001002，副指挥官西里斯 N1001002 处接）
      acceptable: ['TM1001002'],
      mounts: ['5000001'],
      maJiuLv: 0,
      doneTasks: [],
      // 第 266 轮：新角色自带普通攻击（SkillData id=10000 / realId 10000001），
      // 客户端公共技能 defaultSkillId=1e4 依赖它，缺了玩家无法普攻。
      skills: [{ id: '10000', lv: 1 }],
    cards: {},
    };
    this.data.players.push(p);
    this.save();
    return p;
  }

  /** 拍卖行：整表读写（品类少、量小，直接替换最省事） */
  auction(): unknown[] {
    if (!this.data.auction) this.data.auction = [];
    return this.data.auction;
  }

  setAuction(list: unknown[]): void {
    this.data.auction = list;
  }

  /** 第 225 轮：删顶层 legacy `auctions` 键（历史存档遗留，真实挂牌在 `auction`）。
   *  必须删内存里的 data，否则 save() 会把该键整写回文件。返回被删条目数。 */
  dropLegacyAuctionKey(): number {
    const d = this.data as unknown as Record<string, unknown>;
    if (!('auctions' in d)) return 0;
    const old = d.auctions;
    const n = Array.isArray(old) ? old.length : 1;
    delete d.auctions;
    return n;
  }

  /**
   * P0-1：save() 全部 506 处调用点保持原名不改（P0-4 模块化拆分时按模块统一改），
   * 语义从「同步全量写」降为 markDirty + 1s debounce 异步原子写。
   * 依赖「send 回执后立即可见落盘」的探针一律改成有界轮询（已有 waitPushOf 同款纪律）。
   */
  save(): void {
    this.markDirty();
  }

  markDirty(): void {
    this.dirty = true;
    this.saveCount++;
    this.pendingSaves++;
    if (this.pendingSaves > this.maxQueueDepth) this.maxQueueDepth = this.pendingSaves;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flush();
    }, World.DEBOUNCE_MS);
  }

  /** 把 debounce 定时器里的脏数据立刻落盘（不等 1s）。返回是否真的写了。 */
  flushNow(): boolean {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.dirty) return false;
    void this.flush();
    return true;
  }

  /** 异步原子写：stringify（去缩进）→ writeFile(tmp) → rename(tmp→file)。 */
  async flush(): Promise<void> {
    if (this.flushing) {
      // flush 进行中又有新改动：记下来，本轮结束后由 finishFlush 补一轮
      this.dirtyDuringFlush = true;
      return;
    }
    this.flushing = true;
    const t0 = performance.now();
    const queued = this.pendingSaves;
    this.lastQueueDepth = queued;
    let tStringify = t0;
    let tWrite = t0;
    let tRename = t0;
    try {
      const tmp = `${this.file}.tmp`;
      const body = JSON.stringify(this.data); // P0-1：去缩进（477KB→约 1/3），语义等价
      tStringify = performance.now();
      await writeAsync(tmp, body);
      tWrite = performance.now();
      try {
        await renameAsync(tmp, this.file);
      } catch (e) {
        // flushSync 并发兜底：SIGTERM 钩子可能已把同一 tmp 换名（内容更新、文件已落盘），按已收敛处理
        if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e;
      }
      tRename = performance.now();
      // 先写后清（镇邪人 saver.go 语义）：rename 成功才算落盘，之后才清脏
      this.dirty = false;
      this.pendingSaves = Math.max(0, this.pendingSaves - queued);
      this.recordFlush(body, tStringify - t0, tWrite - tStringify, tRename - tWrite, tRename - t0);
    } catch (e) {
      this.flushFailCount++;
      // 落盘失败：保持 dirty 并重新起 debounce 重试（否则脏数据永久滞留内存）。
      // 失败时 tmp 可能残留半截，下一轮重写覆盖；rename 失败同理由。控制台显式告警。
      console.error(`${new Date().toISOString()} WORLD FLUSH RETRY`, (e as Error)?.message);
      if (!this.saveTimer) {
        this.saveTimer = setTimeout(() => {
          this.saveTimer = null;
          void this.flush();
        }, World.DEBOUNCE_MS);
      }
    } finally {
      this.flushing = false;
    }
    if (this.dirtyDuringFlush) {
      this.dirtyDuringFlush = false;
      if (this.dirty) void this.flush();
    }
  }

  /** 一次成功写盘后统一记账（异步/同步两条路径共用，避免口径漂移）。 */
  private recordFlush(body: string, stringifyMs: number, writeMs: number, renameMs: number, totalMs: number): void {
    this.flushCount++;
    this.lastFlushAt = Date.now();
    this.lastFlushMs = totalMs;
    this.totalFlushMs += totalMs;
    this.lastBytes = Buffer.byteLength(body, 'utf8');
    this.totalBytes += this.lastBytes;
    this.lastStringifyMs = stringifyMs;
    this.totalStringifyMs += stringifyMs;
    this.lastWriteMs = writeMs;
    this.totalWriteMs += writeMs;
    this.lastRenameMs = renameMs;
    this.totalRenameMs += renameMs;
    this.flushSamples.push(totalMs);
    if (this.flushSamples.length > FLUSH_SAMPLES) this.flushSamples.shift();
  }

  /** 同步兜底：仅用于 SIGTERM/exit 钩子与测试显式调用，其余路径一律走 flush()。 */
  flushSync(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.dirty && !this.flushing) return;
    // 异步 flush 已在写 tmp：等价处理为同步重写（tmp 换名前内容一致或更新，安全）
    const t0 = performance.now();
    const queued = this.pendingSaves;
    this.lastQueueDepth = queued;
    const tmp = `${this.file}.tmp`;
    const body = JSON.stringify(this.data);
    const tStringify = performance.now();
    writeFileSync(tmp, body);
    const tWrite = performance.now();
    renameSync(tmp, this.file);
    const tRename = performance.now();
    this.dirty = false;
    this.dirtyDuringFlush = false;
    this.pendingSaves = Math.max(0, this.pendingSaves - queued);
    this.flushSyncCount++;
    this.recordFlush(body, tStringify - t0, tWrite - tStringify, tRename - tWrite, tRename - t0);
  }

  /** 观测口（验收/探针/诊断用，不参与玩法；默认仅内存累计）。 */
  saveStats(): StoreStatsSnapshot {
    return this.storeStats();
  }

  /** P5-3 命名入口：与 saveStats() 同一份快照（saveStats 保留给旧调用方）。 */
  storeStats(): StoreStatsSnapshot {
    return {
      dirty: this.dirty,
      flushing: this.flushing,
      saveCount: this.saveCount,
      flushCount: this.flushCount,
      flushFailCount: this.flushFailCount,
      flushSyncCount: this.flushSyncCount,
      pendingSaves: this.pendingSaves,
      lastQueueDepth: this.lastQueueDepth,
      maxQueueDepth: this.maxQueueDepth,
      lastBytes: this.lastBytes,
      totalBytes: this.totalBytes,
      lastStringifyMs: this.lastStringifyMs,
      totalStringifyMs: this.totalStringifyMs,
      lastWriteMs: this.lastWriteMs,
      totalWriteMs: this.totalWriteMs,
      lastRenameMs: this.lastRenameMs,
      totalRenameMs: this.totalRenameMs,
      lastFlushMs: this.lastFlushMs,
      totalFlushMs: this.totalFlushMs,
      lastFlushAt: this.lastFlushAt,
      avgFlushMs: this.flushCount ? this.totalFlushMs / this.flushCount : 0,
      p50FlushMs: pct(this.flushSamples, 50),
      p95FlushMs: pct(this.flushSamples, 95),
      maxFlushMs: this.flushSamples.length ? Math.max(...this.flushSamples) : 0,
    };
  }

  /** 测试/工具专用：绕过 dirty 直接同步整写（历史语义，rd 夹具与审计脚本用）。 */
  saveSync(): void {
    this.flushSync();
  }
}
