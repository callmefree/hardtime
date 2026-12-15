// 登录批推送服务（r344 P5-5 / §22.1.4 S6）：pushExtend 与 scheduleLoginBatch 从 index.ts 下沉。
//
// 背景：pushExtend 同时被 auth（enterRole）与 bag_equip（背包应答齐全）调用；留在 index.ts 会让
// 两个模块只能经 ServerDeps 拿它，而它内部又调用大量 index 私有 helper。这里改成 shared 服务对象：
// index.ts 启动时 registerLoginBatch(api) 注入私有 helper，deps 里只暴露 loginBatch 对象。
// 纪律：两个函数体从 index.ts 逐字搬运（含注释/定时器/帧顺序），只把自由标识符改为本文件绑定。
import { type Ctx, type PlayerRecord } from '../../../core/types.ts';
import type { World } from '../../../core/store.ts';
import type { GjRun } from '../../tuoguan/tuoguanstate.ts';
import { P } from '../../../core/proto-adapter.ts';
import { sceneAddTimer } from '../../../core/scene.ts';
import { blankResp } from '../../../core/proto.ts';
import { getItem } from '../../../core/items.ts';
import { skillListOf } from '../../../core/playerview.ts';
import { pushPlayerStyle } from '../../../core/playerstyle.ts';
import { STREN_PARTS } from '../../shared/equip/strengthen.ts';
import { taskCountOf } from '../task/tasks.ts';
import { RC_GIFT_VER } from '../../shared/recharge/recharge.ts';
import { a7ActivityWindow } from '../../shared/activity/actpush7.ts';
import { apShouChongLogin, apWyhdAdvSnapshot, apWyhdDailyRedPush, apWyhdOpenPush } from '../../shared/activity/actpush.ts';
import { hgLoginPanel } from '../../shared/activity/hgact.ts';
import { mxConfigRows, mxBuLuoConfigRows, mxSnapshotPayload } from '../../shared/activity/miscact.ts';
import { fbFreeRows } from '../../shared/fuben/fbfree.ts';
import { cfEndNotice } from '../../shared/recharge/careerfund.ts';
import { wb1781Notice } from '../../shared/combat/worldboss.ts';
import { zgVisible } from '../../shared/activity/zgzl.ts';
import { blankCardsj } from '../../bag_equip/cang.ts';
import { cardsPayload } from '../../bag_equip/cards.ts';
import { fwInfoOf, fwRow, fwStateOf } from '../../bag_equip/fuwen.ts';
import { wgAllPayloads } from '../../bag_equip/waiguan.ts';
import { strengthLvOf } from '../../blacksmith/index.ts';
import { htBanner } from '../../activity/hunter.ts';
import { jhzPayload } from '../../activity/jiheyuanzheng.ts';
import { loginPushes } from '../../skill_talent/jobskin.ts';
import { scLoginRows } from '../../skill_talent/sandclock.ts';
import { spTalentSet } from '../../skill_talent/skillpreset.ts';
import { talentDefaultIndex, talentListOf } from '../../skill_talent/talent.ts';
import { xtInitPayload } from '../../skill_talent/xingtu.ts';
import { zlLoginCardsj, zlPayload } from '../../skill_talent/zhanlu.ts';
import { swRows } from '../../gm/shengwang.ts';
import { vocationSkillIds } from '../../fuben_room/mzstat.ts';
import { tgLoginPayloads } from '../../recharge_gift/timegift.ts';
import { xbLoginPayloads } from '../../gm/xbtrain.ts';

/** index.ts 注入的私有 helper（函数体里沿用原符号名，保证逐字搬运）。 */
export interface LoginBatchApi {
  world: World;
  STREN_WEIDUS: number[];
  countItem(p: PlayerRecord, tempId: string): number;
  rcLoginLedger(p: PlayerRecord): { slots: Record<string, number[]>; tbcSlots: Record<string, number[]> };
  ensureVocationSkills(p: PlayerRecord): void;
  pushProgressTasks(ctx: Ctx, forceLogin?: boolean): void;
  pushSkills(ctx: Ctx): void;
  pushMaoXian(ctx: Ctx): void;
  pushTimeGift(ctx: Ctx): void;
  pushXbTrain(ctx: Ctx): void;
  scheduleVersionInfo(ctx: Ctx, delayMs?: number): void;
  scheduleGuaJiInfo(ctx: Ctx, delayMs?: number): void;
  armGuaJiStop(ctx: Ctx, run?: GjRun): void;
  joinScene(ctx: Ctx): unknown;
  spawnForMap(ctx: Ctx): void;
  startPlayerTick(ctx: Ctx): void;
  autoAcceptMainlineTasks(ctx: Ctx, p: PlayerRecord): void;
  strengthVerPayload(p: PlayerRecord): unknown;
  /** 20N：482 的 type=2 行读同服共享台账（world.embassy()），故调用方要把共享台账一起传进来。 */
  dgMingWangList(p: PlayerRecord, shared: Record<string, { lv: number; domate: number }>): unknown;
  hgGiftPayload(typeRaw: unknown, now?: number, forceOpen?: boolean, p?: unknown): unknown;
  rkTabList(p: PlayerRecord | null, players: PlayerRecord[], now?: number): unknown;
}

export interface LoginBatchService {
  pushExtend(ctx: Ctx): void;
  scheduleLoginBatch(ctx: Ctx): void;
}

let world = null as unknown as LoginBatchApi['world'];
let STREN_WEIDUS = null as unknown as LoginBatchApi['STREN_WEIDUS'];
let countItem = null as unknown as LoginBatchApi['countItem'];
let rcLoginLedger = null as unknown as LoginBatchApi['rcLoginLedger'];
let ensureVocationSkills = null as unknown as LoginBatchApi['ensureVocationSkills'];
let pushProgressTasks = null as unknown as LoginBatchApi['pushProgressTasks'];
let pushSkills = null as unknown as LoginBatchApi['pushSkills'];
let pushMaoXian = null as unknown as LoginBatchApi['pushMaoXian'];
let pushTimeGift = null as unknown as LoginBatchApi['pushTimeGift'];
let pushXbTrain = null as unknown as LoginBatchApi['pushXbTrain'];
let scheduleVersionInfo = null as unknown as LoginBatchApi['scheduleVersionInfo'];
let scheduleGuaJiInfo = null as unknown as LoginBatchApi['scheduleGuaJiInfo'];
let armGuaJiStop = null as unknown as LoginBatchApi['armGuaJiStop'];
let joinScene = null as unknown as LoginBatchApi['joinScene'];
let spawnForMap = null as unknown as LoginBatchApi['spawnForMap'];
let startPlayerTick = null as unknown as LoginBatchApi['startPlayerTick'];
let autoAcceptMainlineTasks = null as unknown as LoginBatchApi['autoAcceptMainlineTasks'];
let strengthVerPayload = null as unknown as LoginBatchApi['strengthVerPayload'];
let dgMingWangList = null as unknown as LoginBatchApi['dgMingWangList'];
let hgGiftPayload = null as unknown as LoginBatchApi['hgGiftPayload'];
let rkTabList = null as unknown as LoginBatchApi['rkTabList'];

export function registerLoginBatch(api: LoginBatchApi): void {
  world = api.world;
  STREN_WEIDUS = api.STREN_WEIDUS;
  countItem = api.countItem;
  rcLoginLedger = api.rcLoginLedger;
  ensureVocationSkills = api.ensureVocationSkills;
  pushProgressTasks = api.pushProgressTasks;
  pushSkills = api.pushSkills;
  pushMaoXian = api.pushMaoXian;
  pushTimeGift = api.pushTimeGift;
  pushXbTrain = api.pushXbTrain;
  scheduleVersionInfo = api.scheduleVersionInfo;
  scheduleGuaJiInfo = api.scheduleGuaJiInfo;
  armGuaJiStop = api.armGuaJiStop;
  joinScene = api.joinScene;
  spawnForMap = api.spawnForMap;
  startPlayerTick = api.startPlayerTick;
  autoAcceptMainlineTasks = api.autoAcceptMainlineTasks;
  strengthVerPayload = api.strengthVerPayload;
  dgMingWangList = api.dgMingWangList;
  hgGiftPayload = api.hgGiftPayload;
  rkTabList = api.rkTabList;
}

function scheduleLoginBatch(ctx: Ctx) {
  const BATCH_DELAY_MS = Number(process.env.LOGIN_BATCH_DELAY_MS ?? 1200) || 1200;
  const p = ctx.player;
  if (!p) return;
  ctx.loginBatchDone = new Set();
  ctx.loginBatchGiftType = new Set();
  for (const t of ctx.pendingBatch ?? []) clearTimeout(t);
  ctx.pendingBatch = [
    setTimeout(() => {
      if (ctx.loginBatchDone?.has(72) || !ctx.player) return;
      ctx.loginBatchDone.add(72);
      ctx.send(72, strengthVerPayload(ctx.player), 0, 0);
      ctx.log('BATCH S2C_72');
    }, BATCH_DELAY_MS),
    setTimeout(() => {
      if (ctx.loginBatchDone?.has(482) || !ctx.player) return;
      ctx.loginBatchDone.add(482);
      ctx.send(482, dgMingWangList(ctx.player, world.embassy()), 0, 0);
      ctx.log('BATCH S2C_482');
    }, BATCH_DELAY_MS + 200),
    setTimeout(() => {
      // r314 Stage 5：1336 按 type 粒度去重 —— 冷启动只请求了 it:1 时，批里仍补推 it:2（反之亦然），
      // 两个 type 都请求过则两帧都不补（官服冷启动恰 2 帧、无重复）。
      if (!ctx.player) return;
      for (const ty of [1, 2]) {
        if (ctx.loginBatchGiftType?.has(ty)) continue;
        ctx.loginBatchGiftType?.add(ty);
        ctx.send(1336, hgGiftPayload(ty, Date.now(), false, ctx.player), 0, 0);
        ctx.log('BATCH S2C_1336 type=' + String(ty));
      }
    }, BATCH_DELAY_MS + 600),
    setTimeout(() => {
      if (ctx.loginBatchDone?.has(1867) || !ctx.player) return;
      ctx.loginBatchDone.add(1867);
      ctx.send(1867, rkTabList(ctx.player, world.allPlayers()), 0, 0);
      ctx.log('BATCH S2C_1867');
    }, BATCH_DELAY_MS + 600),
  ];
}

function pushExtend(ctx: Ctx) {
  const p = ctx.player;
  if (!p || ctx.extPushed) return;
  ctx.extPushed = true;
  // 第 189 轮 Batch-A6：首充三行三槽（GiftData type=4 → 201/202/203；type=38 → 303000..303002）
  const apShouChong = apShouChongLogin(rcLoginLedger(p));
  // 第 209 轮：回归活动登录载荷（HOT tag3 hgHuoDongTask / tag4 hgSerProgress）。
  // 客户端 ReturnActivityManager.initReturnActivityTask 在 S2C_4 时直接读这两个字段；
  // 缺字段会让 taskData=undefined，之后任何 1342 单行推送 updateTask 都会取 .length 崩掉。
  const hgLogin = hgLoginPanel(p, Date.now());
  // 第 194 轮 M1-a：429 猎人补给横幅（旧表没有 resp ⇒ 仅 HOT；当前配置窗口 2025-02-20 已过期，
  // 所以生产表现是 intValue=1 隐藏，strValue 仍给结束毫秒供客户端复用）。
  ctx.send(429, htBanner(p), 0, 0);
  // 第 211 轮：933 职业战令开启通知（IntStrMsg）。客户端 SysOpenManager 对 so_zhiyezhanling
  // 要求 playerData.zhiyeZhanlingOver 为真才显示系统，而该字段默认 false，且只由 S2C_933 写入
  // ⇒ 不发 933 时职业基金 931/932 面板永远没有入口。intValue!=1 表示「开启中」（=1 表示结束并关面板）；
  // 本仓库没有职业战令赛季窗口配置，strValue 给空串（客户端 if(endTime) 不成立 ⇒ 无倒计时）。
  ctx.send(933, cfEndNotice(), 0, 0);
  // 第 211 轮：1781 TBC 世界 Boss 开闭播报（Int2StrMsg）。服务端原本零 push 站点，
  // 客户端 ActManager 只在收到 1781 且 intValue=1 && (intValue2=1|2) 时才把 so_anyingzhizhan
  // 置为开放并发 C2S_1793 拉商店；状态源取 worldboss.ts 的 sjPhase（真实当日开闭窗口）。
  ctx.send(1781, wb1781Notice(), 0, 0);
  // 第 266 轮：登录必须下发已学技能（LoginPlayerExtendRes tag9 repeated SkillMsg）。
  // 客户端 SkillManager.initSkill(t) 用 t.skills 建 playerData.skillInfo[key=SkillData.id]，
  // 而 SkillControl 的公共技能 defaultSkillId=1e4（普通攻击 SkillData id=10000）——skillInfo 空
  // 就等于 getSkill(10000) 取不到，checkUseBaseAttack→useDefaultSkill 每次都在第二行 return false，
  // 玩家永远不出手（真机 [ATKSK] no-skill 10000 实证）。这里保证每个角色至少学会普通攻击。
  if (!Array.isArray(p.skills)) p.skills = [];
  // 老存档（以及只被 GM 授过 10004 的角色）没有普通攻击行，必须补：客户端 skillInfo 用
  // SkillData.id 作键，缺 10000 就永远普攻不出来（不是客户端 bug，是登录载荷缺行）。
  if (!p.skills.some((s) => String(s?.id) === '10000')) p.skills.unshift({ id: '10000', lv: 1 });
  // 第 286 轮：先补齐该职业真实可用的技能（见 ensureVocationSkills 注释），再排快捷栏。
  ensureVocationSkills(p);
  // 第 285 轮：快捷技能栏在存档里为空时**落盘**预置一版（须在载荷之前，不能在对象字面量里写语句）。
  // 官方该栏位由客户端首登后自己上传（C2S_188），我们按已学技能顺序预置 ⇒ 本地设计值·非官方还原。
  // 客户端 SkillManager.updateAutoSkillList 只遍历栏位、再用 skills[].type==1 判自动施放，栏位空 ⇒ 自动战斗零出手。
  // 第 286 轮：① 排序时把非默认技能放最前——客户端 SkillControl.getAutoUseSkillId 取 autoSkillList
  // 第一个「可释放」技能，但它开头就是 `if (i<=0 || V.isDefaultSkill(i)) return;`，第 0 格若是默认技
  // 能 10000（defaultSkillId=1e4），整条自动技能链当场中断；② 栏位里没有任何「已学且非默认」的技能时
  // 视为陈旧栏位重建（老存档被写死成 [10000, 10004]，法系角色永远轮不到自己的技能）。
  {
    const bar = Array.isArray(p.skillQuick) ? p.skillQuick : [];
    const vocIds = new Set(vocationSkillIds(Number(p.vocation ?? 0)));
    // 第 286 轮修正：**不再**用「栏位里有没有本职业技能」当重建判据。
    // 玩家上传的栏位是权威快照（C2S_188 整体替换语义），只要非空就必须原样保留，
    // 哪怕里面是别的职业技能/未学技能（官服同样不校验，客户端只按 auto 决定是否自动施放）。
    // 之前的 !usable 分支会把验收夹具里刚上传的 [10004,10005] 直接冲成按职业重排的种子栏
    // ⇒ quickbar e6/e9/e10 与 rd_items 3A.7「重登后 S2C_4.skillQuick 与保存值不一致」全红。
    // 第 286 轮真机注桩定论（client-hot/SkillManager.ts skillOrderUseResp）：
    //   e.skillQuick 里每格的 auto 会被**直接写进** skillInfo[skillId].type
    //   （`C.playerData.skillInfo[e.skillQuick[t].skillId].type = e.skillQuick[t].auto`），
    //   而 checkSKillIsAuto 只认 type==1 ⇒ auto=0 的栏位让 autoSkillList 整张表为空，
    //   getAutoUseSkillId() 恒返回 0，自动战斗一帧不出手（r286 注桩实测 asl=[]）。
    // 因此栏位的 auto 语义＝「这一格是否自动施放」，默认技能 10000（普攻通道）留 0。
    const skillAuto = (id: string) => (id === '10000' ? 0 : 1);
    // r357 Batch 15A（P0）：**新号不再预置快捷栏**，否则官服的「第一个技能」引导永远不触发。
    // 证据链：
    //   ① client-hot/PlayerControl.ts onFrame：
    //      `if(0==D.playerData.skillQuickMap.size){if(1==x.getInstance().Msg.lookPlot)return;
    //        I.getInstance().manualTriggerGuide("setskill",!1)}`
    //      —— 引导入口的**前置条件就是栏位为空**；
    //   ② GuideData.txt `setskill` 行（minLv 0 / maxLv 100）→ doThing `1:setskill1`；
    //   ③ 官服 1.0.489 新号录屏 0:20–0:28：手指引导点「角色」→「技能」→ 把「神圣打击」拖进「装配技能」第 1 格，
    //      之后技能栏才随升级逐个多出（lv3 第 3 个、再往后第 4/5 个）。
    // 旧实现首登就把已学技能铺满 8 格 ⇒ size>0 ⇒ 引导被跳过，真机反馈「引导不教第一个技能」。
    // 关闭方式：NEW_ROLE_SEED_QUICK=1（自动化要确定性自动战斗时用；compose 里是 0，与官服一致）。
    // r362 Batch 18B：默认值由 '1' 改 '0'（fail-safe 与官服一致）。b17b §B 的推断「默认 1 导致预置」
    // 本身已被 18A 之后的取证推翻（线上 compose 一直是 0，见 b17a §1 env 列表），但默认值仍应站在
    // 「不预置」一侧：漏配 env 时宁可让 setskill 引导出现，也不要静默跳过引导。
    const seedQuick = String(process.env.NEW_ROLE_SEED_QUICK ?? '0') !== '0';
    // 旧存档/上一版预置的 auto 全是 0（客户端 SkillManager 会把它原样回传，永远自锁），
    // 一旦发现整栏 auto 全 0 就按上面的语义迁移一次。
    const migrateAuto = bar.length > 0 && bar.every((s) => Number(s?.auto ?? 0) === 0);
    if (bar.length === 0 && !seedQuick) {
      // 官方路径：栏位留空，交给 setskill 引导 + 客户端 C2S_188 上传。
      ctx.log('SKILLQUICK skip-seed (guide teaches first skill) player=' + (p.id ?? '-'));
    } else if (bar.length === 0 || migrateAuto) {
      if (bar.length === 0) {
        const voc = vocIds;
        const rank = (id: string) => (voc.has(id) ? 0 : id === '10000' ? 2 : 1);
        const ordered = [...(p.skills ?? [])].sort((a, b) => rank(String(a.id)) - rank(String(b.id)));
        p.skillQuick = ordered.slice(0, 8).map((s, i) => ({ index: i, skillId: String(s.id), auto: skillAuto(String(s.id)) }));
        ctx.log('SKILLQUICK seed quick=' + p.skillQuick.length + ' first=' + String(p.skillQuick[0]?.skillId ?? '-') + ' player=' + (p.id ?? '-'));
      } else {
        p.skillQuick = bar.map((s) => ({
          index: Number(s?.index ?? 0),
          skillId: String(s?.skillId ?? ''),
          auto: skillAuto(String(s?.skillId ?? '')),
        }));
        ctx.log('SKILLQUICK migrate auto n=' + p.skillQuick.length + ' player=' + (p.id ?? '-'));
      }
      try { world.save(); } catch { /* 落盘失败不阻塞登录 */ }
    }
  }
  ctx.send(4, {
    ...(blankResp(4) ?? {}),
    cardItemInfo: (() => {
      const counts = new Map<string, number>();
      for (const it of p.items ?? []) {
        if (!it.tempId || (it.count ?? 0) <= 0) continue;
        const def = getItem(it.tempId);
        if (!def || def.mainType !== 13) continue;
        counts.set(it.tempId, (counts.get(it.tempId) ?? 0) + (it.count ?? 0));
      }
      return counts.size
        ? { list: [...counts.entries()].map(([strValue, intValue]) => ({ strValue, intValue })) }
        : undefined;
    })(),
    skills: skillListOf(p),
    // r322 Stage 2：职业天赋（tag14 currSkillIndex / tag15 vTalents，两表同形）。
    // 客户端 `TalentManager.initTalentData(res)` 直接用 `res.currSkillIndex` 当当前方案、
    // 用 `res.vTalents`（TalentMsg{id, exp=等级, itemId}）回填每个节点的 lv ⇒ **发空 = 重登后已学天赋全丢**。
    // TBC 天赋走另一条链路（TBCTalentManager 读 S2C_49 的 currOneTalents），与本字段无关。
    currSkillIndex: talentDefaultIndex(p),
    vTalents: talentListOf(p),
    // 第 192 轮：副本免费次数（repeated SImap，两表 tag 16）。当前 FubenConfig.freeTimes 全 0，
    // 普通玩家拿到空数组就是真实状态；GM fbFree 授予后这里会带 {key:mapId,value:left}。
    fbFreeEnterCount: fbFreeRows(p),
    // 第228轮：快捷技能栏（LoginPlayerExtendRes tag11 repeated SkillQuick）——客户端 initSkillQuick 用它建栏位；
    // 不下发等于每次登录清空玩家的技能栏。
    // 第 285 轮：p.skillQuick 只有收到 C2S_188（客户端上传栏位）后才有值 ⇒ 新号/老存档登录时是空数组，
    // 而官服 20261124-s1 的 S2C_4 顶层 skillQuick 是 7 格真栏位（index 0..6 + skillId，auto 省略=0）。
    // 客户端 SkillManager.updateAutoSkillList 只遍历栏位、再用 skills[].type==1 判是否自动施放；
    // 栏位为空 ⇒ 自动战斗一帧不出手（r285 真机 30s 零攻击包实证）。
    skillQuick: p.skillQuick ?? [],
    // 第 193 轮：12 个声望类型的当前等级（repeated Int2Msg，OLD tag31 / HOT tag30）。
    // 客户端 PlayerData.initOther 只做 `t.shengWangLv && (...)`，缺字段会让 ShengWangShopDlg
    // 的 getShengWangLvByType 永远走默认 1；这里按 ShengWangData 的 12 类全量下发，未获得也是 lv1。
    shengWangLv: swRows(p),
    bagNum: 60,
    storeNum: 60,
    day: 1,
    crossStatus: 0,
    // 第 75 轮：热更表（proto/hot）的 LoginPlayerExtendRes 已删掉 zbStrengLvs/zbStrengSuits/cardsj/cards
    // 四个字段，数据改由 S2C_49 VersionInfo 下发（见 pushVersionInfo）。
    // 第 137 轮：ZhanLu 圣主初始状态走登录载荷（HOT 表 LoginPlayerExtendRes tag56 zhanluData /
    // tag57 sjList）：client-hot 的 NetClient[S2C_4] 里 initData(t.zhanluData)，PlayerData.initOther
    // 按 CardSj.uuid 建 zhCardsj 索引 —— 两个字段缺任一个，圣主面板与纪念红点都起不来。
    zhanluData: zlPayload(p), sjList: zlLoginCardsj(p),
    // 第 138 轮：星图 + 时空沙漏初始状态（HOT 表 LoginPlayerExtendRes tag5 IdsMsg xingTuInfo /
    // tag6 repeated Accepttask shiKongShaLouInfo）：NetClient 里 initXingTuInfo(t.xingTuInfo) 建星图节点图
    // （缺 strs 则整张星图空白），xn.initData(t.shiKongShaLouInfo) 建任务进度表后自己再发 C2S_1603。
    xingTuInfo: xtInitPayload(p), shiKongShaLouInfo: scLoginRows(p),
    boxs: Object.entries(p.boxes ?? {}).map(([key, value]) => ({ key, value })),
    boxjf: [{ uuid: 0, status: 0, num: 0, index: 0 }],
    // 自动进食：空串会让 ZiDongJinShiBtnView 调 getCfgById('') 后读 packageType 报错
    zidongjinshiId: p.zidongjinshiId || 'I0050001',
    // 首充状态：客户端 MainBtnActivityView.isShowChongTip 直接读 shouChongStatus[0].ints，
    // 空数组会让玩家死亡时抛 TypeError 并中断死亡面板的初始化（按钮点不动）。
    // 第 189 轮 Batch-A6：原值 { ints:[0], str:'' } × 2 行有三处硬伤 ——
    //   ① str 空串 ⇒ ShouChongDlg.onShowGift 里 getData(GiftData,'') 得 undefined 后读 .price 立刻 TypeError；
    //   ② 行数 2 ≠ 3 个页签（onShowTabTxt 遍历 3 个 tab）；
    //   ③ ints 长度 1 ≠ 3 槽（onShowGift 里 getChild(dayTab.node.children[t]) 不判空）。
    // apShouChongLogin() 按 GiftData 真实出 3 行 3 槽；未购买时 ints 全 -1 = 「无按钮」的干净态。
    ...(apShouChong.ok ? { shouChongStatus: apShouChong.payload.shouChongStatus } : {}),
    // TBC 首充页（tag 59，仅 HOT 表有）：1612 的槽位回包作用在 playerData.tbcShouChongStatus 上，
    // 这份行不存在则 1612 无处可写（onUpdateTbcShouChongGiftStatus 遍历空数组）。
    ...(apShouChong.ok ? { tbcShouChongStatus: apShouChong.payload.tbcShouChongStatus } : {}),
    // 外观管理器按 type 分桶，缺桶会让 getWaiGuanInfoByType 返回 null 并在
    // getShowCfgByType 里对 null 取 length 崩掉；第 129 轮起六个 type 全下发，
    // 面板可见行 = 配置行 与 下发条目 的交集，所以这里必须是该 type 的全部条目（未拥有 status=0）。
    waiGuans: wgAllPayloads(p),
    // updateSkillPreset 直接取 [0].index，缺元素会 undefined.index
    // 第 182 轮：按 SkillOrderData 的 Custom 行生成（skillTalentSet[0].index=当前方案，
    // skillTalent[i]=第 i 个方案的 talentList/skillQuick/indexName/equipUse，客户端据此建 skillPresetPlan）
    skillTalentSet: spTalentSet(p),
    // 任务三件套：可接 / 进行中 / 已完成
    canAcceptTasks: p.acceptable ?? [],
    acceptTasks: (p.tasks ?? []).map((t) => ({
      id: t.id,
      status: t.status,
      // 第 20J 轮：进度只有一个槽。客户端 initTask 按 list 逐行建 count 数组，
      //   多行会让 %s 拿到数组 ⇒ String([0,2]) 渲染成「0,2/3」（TM1001004 真机复现）。
      //   历史存档里按 tid 分槽的 [0,2] 在这里按总和迁移（taskCountOf），重登不再复现旧形状。
      list: [{ it1: 0, it2: taskCountOf(t.count) }],
    })),
    finishTasks: p.doneTasks ?? [],
    // 第 235 轮：冒险/部落任务全量快照走登录载荷（LoginPlayerExtendRes.maoxianInfo，HOT tag45 / OLD tag46）。
    // 只推 612 不够：客户端 MaoXianManger.updateData 只更新 maoxianInfo 里已存在的 id，登录时 Map 为空
    // ⇒ NetClient 之后 WaiYuHuoDongManager.onUpdateRed 把 maoxianInfo.get(id) 的 undefined 塞进数组，
    // isRedPoint 的 t.some(t=>2===t.status) 立刻 TypeError（真机 index.js:1547:2461）。
    // 222 行覆盖客户端两个 mapId 列表（1003/1005..1011 + m1017..m1020），约 4.4KB。
    maoxianInfo: mxSnapshotPayload(String(p.id), [...mxConfigRows(), ...mxBuLuoConfigRows()].map((r) => r.id)),
    // 第 176 轮：限时礼包登录载荷（客户端 LimitTimeGiftManager.initLimitTimeGiftData 直接读这两个字段）。
    ...tgLoginPayloads(p),
    // 第 177 轮：新兵训练营登录载荷（LoginPlayerExtendRes tag39-43，两表都定义；day 由上面的 day:1 提供）。
    ...xbLoginPayloads(p),
    ...(hgLogin ? { hgHuoDongTask: hgLogin.taskData, hgSerProgress: hgLogin.serProgress } : {}),
  }, 0, 0);
  // r369 Batch 19E（P0，19A）：登录批补一帧自己的 S2C_34 PlayerStyle（zhuWeapon = 已穿页 slot0）。
  //   官服每份抓包都有这一帧、且 id 恒等于本人；我方旧实现 0 帧 ⇒ 客户端 net_weapon 永远为空 ⇒
  //   「面板看得到武器、人物身上没有」。进图后 enterMapAt 还会再补一次（场景实体建好才写 net_weapon）。
  pushPlayerStyle(ctx, p);
  // 第 288 轮（Slice 4）：主线任务由服务端接好再推（官服口径 C2S_421 恒 0 帧，主线走 Accepttask 家族下发）。
  // 必须排在 S2C_4 之后：客户端 TaskManager.addTask 要靠 initTask 建好的 config/Map 才能落列表。
  setTimeout(() => autoAcceptMainlineTasks(ctx, p), 1200);
  setTimeout(() => {
    pushProgressTasks(ctx, true);
    // Batch 22D: 官服登录初始化紧跟 658/112 后推 S2C_197 Int3Msg{it1:0,it2:0,it3:1} (hex 080010001801)
    ctx.send(197, { it1: 0, it2: 0, it3: 1 }, 0, 0);
  }, 900);
  // 客户端要等 S2C_4 处理完才建场景，怪物必须晚一点推
  setTimeout(() => pushSkills(ctx), 800);
  setTimeout(() => pushMaoXian(ctx), 1500);   // 第 189 轮 Batch-C3：612 全量快照
  // 第 176 轮：限时礼包 601/602 在 S2C_4 之后补推一次（客户端 LimitTimeGiftManager 监听 601/602，
  // 登录载荷只覆盖首次 init；补推保证热更/重连后面板还有倒计时）。
  setTimeout(() => pushTimeGift(ctx), 900);
  setTimeout(() => pushXbTrain(ctx), 1200);
  // 第 227 轮：充值礼包页版本标记（客户端 RechargeHuoDongDlg 读 S2C_2135 的 it；该号没有请求帧 ⇒ 必须服务端推。
  // 0 字节帧会让 dealMsg_1861 直接读 e.it 抛 TypeError，所以必须带非空 body）。
  setTimeout(() => ctx.send(2135, { it: RC_GIFT_VER }, 0, 0), 850);
  // 第 178 轮：集结远征开放态（客户端 MainUI.updateJiheyuanzheng 靠 S2C_1461 的 intValue 决定入口显示，
  // 不推就得等玩家自己打开一次弹窗；1461 只在热更表存在，旧表推送会 encode 失败）。
  setTimeout(() => ctx.send(1461, jhzPayload(), 0, 0), 1000);
  // Batch 22D: 官服登录初始化紧跟 1329 后推 S2C_1504 IntMsg{it:0} (hex 0800)
  ctx.send(1504, { it: 0 }, 0, 0);
  for (const pu of loginPushes(p)) ctx.send(pu.id, pu.body, 0, 0);
  // 第 195 轮：追赶助力入口。客户端 S2C_2061 收到 it=1 会显示主界面 ZG 按钮并自动拉 C2S_2062；
  // 全部 7 个 Stage 领完后推 0 隐藏入口。
  ctx.push(2061, { it: zgVisible(p) }, 0, 0);
  // 第 277 轮（对齐官服）：这里原本对每个 CangPinShouJiData id 刷一条 S2C_85（实测 313 帧/登录、
  // 30 次登录 9390 帧），官服流量里 **85 = 0 帧**（18,559 帧逐包统计 + 全帧字面量扫 `03005500` 均 0 命中）。
  // 客户端也不存在按需拉取：C2S_85 在 9.9MB 客户端里只有枚举常量、零发送点（NetClient.ts cangPinSJMap
  // 只由 85 与 49 两个写入点填充），而 49 已用 blankCardsj() 把同 313 行同值灌进 verNum 0/1 两个桶
  // （见 :16526 与 verEntry），缺行等价 num0/status0，CangManager 全 `?.` 守卫不崩。
  // 所以这里整段删除：与官服一致，且省 313 帧/7.9KB/登录 + 313 次桶内 sortCardjItem 重绘。
  // 将来真做收藏玩法时按 docs/p2-cangpin.md:23 的契约，状态变化单行 ctx.send(85, csCardSj(id,num,status))。
  // 第 191 轮：989 符文（HOT only：OLD 表没有 FuWenInfo resp）。客户端 netFun[S2C_989] →
  // SkillManager.updateSkillFuWenInfo(t.skillId, t) 按 skillId 分桶，所以每帧只带一个符文行；
  // 只推玩家真正拥有过的符文（p.fuwen.runes 台账），不虚构未获得的符文。
  {
    const fwSt = fwStateOf(p);
    for (const runeId of Object.keys(fwSt.runes ?? {})) {
      const fwOwned = fwRow(runeId);
      if (fwOwned) ctx.send(989, fwInfoOf(p, fwOwned, (id) => countItem(p, id)), 0, 0);
    }
  }
  // 第 191 轮：733 春节大红包弹窗。客户端只判 code（showDlg(SpringRedDlg)），不读 payload；
  // 开不开由 activityOpenTimeData 的 chunjie_bigHongBao 真实窗口决定（当前 2026-11 已过期 ⇒ 不推）。
  {
    const hbWin = a7ActivityWindow('chunjie_bigHongBao');
    if (hbWin.ok) {
      const nowMs = Date.now();
      if (nowMs >= hbWin.body.openMs && nowMs < hbWin.body.endMs) ctx.send(733, { intValue: 0, strValue: '' }, 0, 0);
    }
  }
  // 第 189 轮 Batch-A6：外域活动登录补推（1575 入口 → 1586 探险全量 → 1580 每日红点，顺序敏感）。
  // 1575 的 it1 由 activityOpenTimeData 的 yuanzhengwaiyu_huodong 窗口真实推出（opentime/endtime 是 Unix 秒）；
  // 当前 2026-11 在窗口外 ⇒ it1=0 是真实关闭态，此时 1586/1580 一律不发（客户端 initMaoXian 要求 list 非空）。
  {
    const wyhdWin = apWyhdOpenPush();
    if (wyhdWin.ok) {
      ctx.send(1575, wyhdWin.payload, 0, 0);
      if (wyhdWin.payload.it1 === 1) {
        // 1586 必须早于任何 1584：客户端 initMaoXian 会 maoxianInfo.clear() 后重灌，晚到会把已更新的行冲掉。
        const advSnap = apWyhdAdvSnapshot(p);
        if (advSnap.ok) ctx.send(1586, advSnap.payload, 0, 0);
        const wyhdRed = apWyhdDailyRedPush(p);
        if (wyhdRed.ok) ctx.send(1580, wyhdRed.payload, 0, 0);
      }
      ctx.log('PUSH S2C_1575 WYHD it1=' + wyhdWin.payload.it1);
    }
  }
  ctx.bcastUntil = Date.now() + 40000;
  ctx.bcastAt = 0;
  // r320：进图后切场景（enterRole 也可能先于 209 进图；joinScene 幂等，同 key 只刷新引用）。
  ctx.announced?.clear();
  ctx.announcedMap = '';
  joinScene(ctx);
  // spawnT 登记进场景：它写的是「本场景的怪」（切图/断线后旧场景的刷怪没有意义）。
  //
  // r374 Batch 19J（P0，19J 根因）：**tickT 不能登记进场景**。玩家 Tick 是连接级生命周期，
  //   而场景是「人走即销毁」的。真实客户端登录后 1.9s 就踩点传送（C2S_211），旧场景 peers 归零
  //   ⇒ sceneDestroy 把 tickT 一起 clearTimeout ⇒ playerTick **从未启动**。
  //   v01 实测（04:03:40.597 enter role / 04:03:42.534 SCENE LEAVE m1001，间隔 1.937s < 2s）：
  //   此后 6 分 30 秒里回蓝、AOI 补怪、红点、脱战回血、技能解锁全部停摆，currMp 恒 0；
  //   19E 的 mpAt 修法因此永远走不到（tick 没跑，再正确的回蓝公式也不会被执行）。
  //   现在由 ctx.pendingPlayerTick 持有，enterRole 重入与断线时显式清理（连接级语义）。
  const spawnT = setTimeout(() => spawnForMap(ctx), 1500);
  if (ctx.scene) sceneAddTimer(ctx.scene, spawnT);
  // 旧定时器先取消，避免重入 enterRole 时叠两个 tick（startPlayerTick 本身也幂等）。
  if (ctx.pendingPlayerTick) { clearTimeout(ctx.pendingPlayerTick); ctx.pendingPlayerTick = undefined; }
  ctx.pendingPlayerTick = setTimeout(() => { ctx.pendingPlayerTick = undefined; startPlayerTick(ctx); }, 2000);
  // 热更表：S2C_49 必须在 S2C_4 之后（客户端要靠它的尾部 emit 关加载界面/开 MainUI），
  // 但又要在 pushSkills(800) 之前，避免 MainUI 起来时技能数据还没到。
  //
  // 第 230 轮真机取证（/workspace/.tmp/r230/loading-audit.md）：49 到得太早会炸。
  // 客户端 netFun[S2C_49] 末尾 emit(ENTER_GAME)，而 AIManager 在 onLoad 里注册了该事件的
  // 监听器并直接读 p.player.node（HexPlayerDataManager.player 是「按 selfId 取地图实体」的
  // 派生值），此刻地图还没初始化 ⇒ p.player 为 null ⇒ TypeError；cc.EventTarget.emit 同步
  // 逐个调回调且不 try/catch，排在 AIManager 之后的 LoginManager.enterCallBack 因此永不执行，
  // LoadingUI 不销毁、MainUI 不 showDlg，玩家永久停在加载页（且客户端日志全静音，零报错）。
  // 先把它做成可配延迟，便于真机标定；正式值见 VERINFO_DELAY_MS 的实测结论。
  const verDelayMs = Number(process.env.VERINFO_DELAY_MS ?? 700) || 700;
  // r314 Stage 1（冷启动门控）：enterRole 不再固定延时推 49。官服口径（32 连接，去重后）：
  // 49>0 ⟺ 该连接出现过 C2S_1344（冷启动单例标记），重连连接（1902 #7-#13 等 10 条有 enterRole
  // 无 1344 的连接）官服一个 49 都不发 —— 固定延时会在重连时多推，触发 ENTER_GAME 抢走重连流程。
  // 冷启动时 1344 在 enterRole 后 +0.4~0.7s 到达（早于 49 的 +0.5~1.0s），见 1344 handler 的
  // scheduleVersionInfo；真机兜底标定仍保留 VERINFO_DELAY_MS（当前语义见 scheduleVersionInfo）。
  ctx.lastEnterRoleAt = Date.now();
  // r314 Stage 1（冷启动门控）：enterRole 不再固定延时推 49。官服口径（32 连接，去重后）：
  // 49>0 ⟺ 该连接出现过 C2S_1344（冷启动单例标记），重连连接（1902 #7-#13 等 10 条有 enterRole
  // 无 1344 的连接）官服一个 49 都不发 —— 固定延时会在重连时多推，触发 ENTER_GAME 抢走重连流程。
  // 常规冷启动的 49 由 1344 handler（1344 在 enterRole 后 +0.4~0.7s 到达）排定；这里只兜
  // 「1344 先于 enterRole 到达」的异常顺序（15s 窗内才认），且冷连接二次 enterRole 因
  // coldStartAt 已超窗不会误排 —— 不设任何时间兜底。
  if (!ctx.viaReconnect && ctx.coldStartSeen && ctx.coldStartAt && Date.now() - ctx.coldStartAt <= 15000) {
    scheduleVersionInfo(ctx, verDelayMs);
  }
  // r314 Stage 3：登录批 72/482/1336/1867（官服 relogin #7-#12 无请求仍在 enterRole 后 +0.9~2.9s
  // 主动推；冷启动有请求时被请求回包覆盖，每号每登录恰 1 帧）。连接内已请求过的号走请求回包，
  // 批跳过（防冷启动双推）；玩家进游戏后主动打开面板的请求不受影响（去重按 enterRole 生命周期重置）。
  {
    scheduleLoginBatch(ctx);
    // r315：托管会话在 enterRole 后 +8.5s 补一帧 404（官服 7.8~10.2s 实测）；上限到点自动停。
    scheduleGuaJiInfo(ctx);
    armGuaJiStop(ctx);
  }
}

export const loginBatch: LoginBatchService = { pushExtend, scheduleLoginBatch };
