/**
 * 第 169 轮：战团 ZhanTuan 族（1561 / 1562 / 1563 / 1564 / 1565）。
 *
 * 面板链路（client-hot）：
 *   client-hot/ZhanTuanDlg.ts（由 client-hot/MainUI.ts、client-hot/MainDaTing.ts、
 *   client-hot/HexMiningBattleGameUI.ts 打开）
 *     sendMsgCallBack(C2S_1561, null)            → S2C_1561 ZhanTuanRoleList（角色列表：挂机中/已结束 + 寂静统计）
 *     sendMsgCallBack(C2S_1562, null)            → S2C_1562 ZhanTuanJiachengInfo（卡片加成）
 *     sendMsg(C2S_1563, {str: uuid})             → 领取卡片加成（无 resp）
 *     sendMsgCallBack(C2S_1564, {it: vocation})  → S2C_1564 ZhanTuanRewardInfo（机器人任务）
 *     sendMsg(C2S_1565, {str: taskId})           → S2C_1565 IdMsg{str}（回发任务 id，Manager 置 CLAIMED）
 *
 * 五个号在旧表 proto/msgmap.json 里完全没有（req/resp 皆无），因此 index.ts 的
 * handler 一律先用 isHot() 分流到空 ack，避免旧表 encode 失败。
 *
 * 诚实边界：
 *  - ZhanTuanAttrData.txt / ZhanTuanRewardData.txt 本地缺失，卡片加成与机器人任务的
 *    加成数值、奖励展示都拿不到官方配置（客户端 getData 返回 null 后早退），服务端只
 *    维护「可领 / 已领」状态机，不发明数值。
 *  - 挂机只按窗口比例产出寂静统计（money/exp/怪数），不模拟打怪、不掉落、不入包。
 *  - 角色列表恒只有本职业一个真实角色（建号槽由客户端自己补）。
 */
import { readFileSync } from 'node:fs';
import { viewPlayerOf } from '../../core/playerview.ts';
import { configRows, configConst, cfgInt } from '../../core/configtable.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

export interface ZtRow {
  id: string;
  mapId: string;
  name: string;
  resId: string;
  monster: string;
  tem: string;
  ext: string;
  verNum: number;
}

let _rows: ZtRow[] | null = null;

/** 读取 ZhanTuanData.txt（列 id`map`name`resId`monster`tem`ext`verNum，第 3 行起是数据） */
export function ztRows(): ZtRow[] {
  if (_rows) return _rows;
  const out: ZtRow[] = [];
  try {
    const url = new URL('../../../data/config/ZhanTuanData.txt', import.meta.url);
    const lines = readFileSync(url.pathname, 'utf8').split(String.fromCharCode(10));
    const head = (lines[0] ?? '').split(SEP).map((s) => s.trim());
    const idx = (k: string) => head.indexOf(k);
    for (let i = 2; i < lines.length; i++) {
      const line = lines[i];
      if (!line || !line.trim()) continue;
      const c = line.split(SEP);
      const id = String(c[idx('id')] ?? '').trim();
      if (!id) continue;
      out.push({
        id,
        mapId: String(c[idx('map')] ?? '').trim(),
        name: String(c[idx('name')] ?? '').trim(),
        resId: String(c[idx('resId')] ?? '').trim(),
        monster: String(c[idx('monster')] ?? '').trim(),
        tem: String(c[idx('tem')] ?? '').trim(),
        ext: String(c[idx('ext')] ?? '').trim(),
        verNum: Number(c[idx('verNum')] ?? 0) || 0,
      });
    }
  } catch {
    /* 缺表时回空，调用方走 m1001 兜底 */
  }
  _rows = out;
  return _rows;
}

/** 十个职业（client-hot/Const.ts 的 VOCATION / JOBS 同值） */
export const ZT_VOCATIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** 挂机窗口 12 小时（毫秒） */
export const ZT_GUAJI_MS = 12 * 3600 * 1000;

/** 机器人任务 id（服务端自持，官方 ZhanTuanRewardData 本地缺失） */
export const ZT_TASK_IDS = ['zt-task-1', 'zt-task-2', 'zt-task-3'];

/** 旧版占位卡片 id（仅用于旧存档迁移映射） */
export const ZT_CARD_IDS = ['zt-card-1', 'zt-card-2', 'zt-card-3'];

export interface ZtAttrCfg {
  id: string;
  vocation: number;
  group: number;
  playerLv: number;
  magicAttrs: [string, number][];
  seniorAttrs: [string, number][];
}

function parseAttrPairs(keysRaw: string, valsRaw: string): [string, number][] {
  const keys = String(keysRaw ?? '').split(';').map((s) => s.trim());
  const vals = String(valsRaw ?? '').split(';').map((s) => Number(s.trim()));
  const out: [string, number][] = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = vals[i];
    if (k && Number.isFinite(v) && v !== 0) out.push([k, v]);
  }
  return out;
}

let _ztAttrRows: ZtAttrCfg[] | null = null;
export function ztAttrRows(): ZtAttrCfg[] {
  if (_ztAttrRows) return _ztAttrRows;
  const out: ZtAttrCfg[] = [];
  for (const r of configRows('ZhanTuanAttrData')) {
    const id = String(r.id ?? '').trim();
    const vocation = Math.trunc(Number(r.Vocation ?? 0));
    if (!id || vocation <= 0 || Number(r.verNum ?? 0) !== 0) continue;
    out.push({
      id,
      vocation,
      group: Math.trunc(Number(r.Group ?? 0)),
      playerLv: Math.max(1, Math.trunc(Number(r.playerLv ?? 10) || 10)),
      magicAttrs: parseAttrPairs(String(r.magicAttrs1 ?? ''), String(r.magicAttrsPars1 ?? '')),
      seniorAttrs: parseAttrPairs(String(r.seniorAttr_0 ?? ''), String(r.seniorAttr_0Pars ?? '')),
    });
  }
  _ztAttrRows = out;
  return _ztAttrRows;
}

export function ztAttrRowsFor(vocation: number): ZtAttrCfg[] {
  const all = ztAttrRows();
  const own = all.filter((r) => r.vocation === vocation);
  const list = own.length ? own : all.filter((r) => r.vocation === 1);
  return [...list].sort((a, b) => a.playerLv - b.playerLv || Number(a.id) - Number(b.id));
}

export interface ZtCard {
  uuid: string;
  status: number;
}

export interface ZtSave {
  mapId?: string;
  startMs?: number;
  cards?: ZtCard[];
  tasks?: Record<string, number>;
  /** 1.0.486 传承挑战领取态：key `<type>:<taskId>` → TaskRewardState（3=已领） */
  challenges?: Record<string, number>;
  /** 1.0.486 历程碑领取态：taskId → TaskRewardState（3=已领） */
  lichengbei?: Record<string, number>;
  /** 1.0.486 转场天赋等级：key `<type>:<talentId>` → lv（缺省 0 未点） */
  talents?: Record<string, number>;
  /** batch26h TC-019：战团天赋总点数（net_zhantuan_talent_point=20092；缺省 0，>accountPointMax 时 clamp）。 */
  talentTotal?: number;
}

/** 职业 → 挂机地图（ZhanTuanData 的 id 与职业编号对齐；缺失时取第一张图） */
export function ztMapFor(vocation: number): string {
  const rows = ztRows();
  const own = rows.find((r) => Number(r.id) === vocation);
  if (own && own.mapId) return own.mapId;
  return rows[0]?.mapId ?? 'm1001';
}

/** 取（并按需初始化）战团台账 */
export function ztStateOf(p: PlayerRecord, now = Date.now()): ZtSave {
  if (!p.zhantuan) p.zhantuan = {};
  const st = p.zhantuan;
  if (!st.mapId) st.mapId = ztMapFor(Number(p.vocation) || 1);
  if (!st.startMs) st.startMs = now;
  const voc = Number(p.vocation) || 1;
  const lv = Math.max(1, Math.floor(Number(p.lv) || 1));
  const attrRows = ztAttrRowsFor(voc);
  if (attrRows.length > 0) {
    const validIds = new Set(attrRows.map((r) => r.id));
    const cur = Array.isArray(st.cards) ? st.cards : [];
    const needsSync = cur.length !== attrRows.length || cur.some((c) => !validIds.has(c.uuid));
    if (needsSync) {
      const prevById = new Map<string, number>();
      for (let i = 0; i < cur.length; i++) {
        const c = cur[i];
        if (validIds.has(c.uuid)) {
          prevById.set(c.uuid, c.status);
        } else {
          const legacyIdx = ZT_CARD_IDS.indexOf(c.uuid);
          const target = attrRows[legacyIdx >= 0 ? legacyIdx : i];
          if (target && !prevById.has(target.id)) prevById.set(target.id, c.status);
        }
      }
      st.cards = attrRows.map((r) => {
        const prev = prevById.get(r.id) ?? 0;
        const status = prev === 2 ? 2 : (lv >= r.playerLv ? 1 : prev);
        return { uuid: r.id, status };
      });
    } else {
      for (const c of cur) {
        if (c.status === 0) {
          const r = attrRows.find((x) => x.id === c.uuid);
          if (r && lv >= r.playerLv) c.status = 1;
        }
      }
    }
  } else if (!Array.isArray(st.cards) || st.cards.length === 0) {
    st.cards = [
      { uuid: ZT_CARD_IDS[0], status: 1 },
      { uuid: ZT_CARD_IDS[1], status: 0 },
      { uuid: ZT_CARD_IDS[2], status: 0 },
    ];
  }
  if (!st.tasks) st.tasks = {};
  return st;
}

/** 已挂机毫秒（钳在 [0, 窗口] 内，窗口滚完即「已结束」） */
export function ztElapsed(st: ZtSave, now: number): number {
  const start = Number(st.startMs ?? now);
  return Math.max(0, Math.min(ZT_GUAJI_MS, now - start));
}

/** 角色状态：1 挂机中 / 2 已结束（可领） */
export function ztStatus(st: ZtSave, now: number): number {
  return ztElapsed(st, now) >= ZT_GUAJI_MS ? 2 : 1;
}

/** 寂静统计（按挂机分钟线性折算，money 恒 > 0 让客户端 hasGuajiReward 为真） */
export function ztStatistics(st: ZtSave, now: number) {
  const mins = Math.floor(ztElapsed(st, now) / 60000);
  const money = 100 + mins * 20;
  const exp = 200 + mins * 40;
  return {
    money,
    moneyRate: 1,
    exp,
    expRate: 1,
    monsterNum: 3 + mins,
    bossNum: Math.floor(mins / 10),
    expString: String(exp),
    expRateString: '1',
  };
}

/** S2C_1561 载荷：roleInfos 必须 >= 1 行（客户端 [...t.roleInfos, s] 会 spread） */
export function ztRoleListPayload(p: PlayerRecord, now = Date.now()) {
  const st = ztStateOf(p, now);
  return {
    roleInfos: [
      {
        status: ztStatus(st, now),
        mapId: String(st.mapId ?? ''),
        elapsedTime: String(ztElapsed(st, now)),
        totalTime: String(ZT_GUAJI_MS),
        guaJiStatistics: ztStatistics(st, now),
        playerInfo: viewPlayerOf(p),
        skillDefPrograms: { it: 0 },
        skillPrograms: [{ str: '1', intValue: 0 }],
        monengDefPrograms: { it: 0 },
        monengPrograms: [{ str: '1', intValue: 0 }],
        skillOpen: 0,
        moheOpen: 0,
      },
    ],
  };
}

/** S2C_1562 载荷：jiacheng 行必须 >= 1（卡片加成页签按 vocation 建 Map） */
export function ztJiachengPayload(p: PlayerRecord, now = Date.now()) {
  const st = ztStateOf(p, now);
  const cards = st.cards ?? [];
  return {
    jiachengPlayer: [
      {
        vocation: Number(p.vocation) || 1,
        viewPlayer: viewPlayerOf(p),
        jiacheng: cards.map((c) => ({ uuid: c.uuid, status: c.status, num: 1, verNum: 0 })),
      },
    ],
    ids: cards.filter((c) => c.status === 2).map((c) => c.uuid),
  };
}

/** C2S_1563：领取卡片加成（按 ZhanTuanAttrData 主键推进状态） */
export function ztClaimCard(p: PlayerRecord, uuidRaw: string): boolean {
  const st = ztStateOf(p);
  const card = (st.cards ?? []).find((c) => c.uuid === uuidRaw);
  if (!card || card.status !== 1) return false;
  card.status = 2;
  return true;
}

/** 按 ZhanTuanAttrData.txt 汇总玩家已领取(status=2)战团卡片的属性加成 */
export function ztCardAttrBonuses(p: PlayerRecord): Record<string, number> {
  const st = ztStateOf(p);
  const byId = new Map(ztAttrRows().map((r) => [r.id, r]));
  const out: Record<string, number> = {};
  for (const c of st.cards ?? []) {
    if (c.status !== 2) continue;
    const row = byId.get(c.uuid);
    if (!row) continue;
    for (const [k, v] of row.magicAttrs) out[k] = (out[k] ?? 0) + v;
    for (const [k, v] of row.seniorAttrs) out[k] = (out[k] ?? 0) + v;
  }
  return out;
}

export interface ZtRewardCfg {
  id: string;
  vocation: number;
  targetLv: number;
  items: [string, number][];
}

function parseZtRewards(raw: string): [string, number][] {
  const out: [string, number][] = [];
  for (const seg of (raw || '').split(';')) {
    const [tidRaw, cntRaw] = seg.split(',');
    const tid = String(tidRaw ?? '').trim();
    const cnt = Math.floor(Number(cntRaw ?? 0) || 0);
    if (tid && cnt > 0) out.push([tid, cnt]);
  }
  return out;
}

/** 官方 ZhanTuanRewardData 配置行（RW-030：数字 id 1-60，按 Vocation 与 conditionPars[1] 目标等级分档）。 */
export const ZT_REWARD_ROWS: ZtRewardCfg[] = (() => {
  const out: ZtRewardCfg[] = [];
  for (const r of configRows('ZhanTuanRewardData')) {
    const id = String(r.id ?? '').trim();
    const vocation = Math.trunc(Number(r.Vocation ?? 0));
    if (!id || vocation <= 0 || Number(r.verNum ?? 0) !== 0) continue;
    const parts = String(r.conditionPars ?? '').split(',');
    const targetLv = Math.max(1, Math.trunc(Number(parts[1] ?? parts[0] ?? 10) || 10));
    out.push({ id, vocation, targetLv, items: parseZtRewards(String(r.reward ?? '')) });
  }
  return out;
})();

/** S2C_1564 载荷：robotTask 使用 ZhanTuanRewardData 数字 id，list[0].it2 为当前等级进度。 */
export function ztRewardPayload(p: PlayerRecord, now = Date.now()) {
  const st = ztStateOf(p, now);
  const voc = Number(p.vocation) || 1;
  const lv = Math.max(1, Math.floor(Number(p.lv) || 1));
  const rows = ZT_REWARD_ROWS.filter((r) => r.vocation === voc);
  const robotTask = rows.map((r) => {
    const claimed = Number(st.tasks?.[r.id] ?? 0) === 2;
    const progress = Math.min(lv, r.targetLv);
    const status = claimed ? 2 : lv >= r.targetLv ? 1 : 0;
    return { id: r.id, status, list: [{ it1: progress, it2: progress }] };
  });
  return {
    rewardPlayers: [
      { vocation: voc, viewPlayer: viewPlayerOf(p), robotTask },
    ],
  };
}

/** C2S_1565：领取战团等级奖励，校验职业/等级/未重复领并返回应发奖励。 */
export function ztClaimTaskReward(p: PlayerRecord, taskIdRaw: string, now = Date.now()): { ok: boolean; items: [string, number][] } {
  const st = ztStateOf(p, now);
  const voc = Number(p.vocation) || 1;
  const lv = Math.max(1, Math.floor(Number(p.lv) || 1));
  const cfg = ZT_REWARD_ROWS.find((r) => r.id === taskIdRaw && r.vocation === voc);
  if (!cfg) return { ok: false, items: [] };
  if (Number(st.tasks?.[cfg.id] ?? 0) === 2) return { ok: false, items: [] };
  if (lv < cfg.targetLv) return { ok: false, items: [] };
  st.tasks![cfg.id] = 2;
  return { ok: true, items: cfg.items };
}

/** C2S_1565 兼容布尔包装。 */
export function ztClaimTask(p: PlayerRecord, taskIdRaw: string, now = Date.now()): boolean {
  return ztClaimTaskReward(p, taskIdRaw, now).ok;
}

// ---------------------------------------------------------------------------
// 1.0.486 战团扩展：传承挑战 1567/1568、历程碑 1569/2192、转场天赋 1570/2191/2193
//
// 客户端证据（/workspace/.tmp/r274/client-486）：
//  - ZhanTuanManager.ts _init：addEvent(S2C_1566 dealChanllengeData)、S2C_1569 dealLiChengBeiMsg、
//    S2C_1570 dealTalentMsg、S2C_2191 onTalentUpgrade、S2C_2193 talentReseted；
//    C2S_1567 IdMsg{str:挑战类型|null} 回 ChuanChengChallengeInfo；C2S_1569 无体。
//  - ZTChallengeView.ts onRewardClick：C2S_1568 Id2Msg{str1:类型,str2:任务id}，回包按 t.str1/t.str2 置已领。
//  - ZTLiChengBeiView.ts onRewardClick：C2S_2192 IdMsg{str:任务id}，回包按 t.str 置已领。
//  - ZTZhuanChangView.ts onLoad：C2S_1570 IdMsg{str:null}；reset 用 C2S_2193 IdMsg{str:""}。
//  - ZhanTuanTalentDlgUI.ts：C2S_2191 Id2Msg{str1:类型,str2:天赋id} 升级（客户端 onTalentUpgrade 本地 lv+1）。
//
// 配置：P6-2 起官方 ZhanTuanChallengeData / ZhanTuanLichengBeiData / ZhanTuanZhuanChangData /
// ZhanTuanConstantData 4 张已入库 server/data/config，任务 id/目标值/天赋上限改读真表；
// 进度来源（ztProgressOf = 等级×2）与点数扣减仍缺运行时账本，属本地设计值·非官方还原（STATUS 列名）。
// ---------------------------------------------------------------------------

/* ------------------------------------------------------------------ *
 * 官方 1.0.486 ZhanTuan* 配置表（P6-2：server/data/config 已入库 4 张）
 *
 * 表口径（client-486 ZhanTuanManager.ts）：
 *  - ZhanTuanConstantData：key/value。challengeType=z1000;z1001;z1002、zhuanchangType=s1000;s1001;s1002、
 *    accountPointMax/usePointMax/changePointRate/resetConsume/resetCD（后四项本轮未接点数账本）。
 *  - ZhanTuanChallengeData：id/type/title/des/condition/conditionPars/reward；
 *    客户端用 getData(表, payload.id) 反查标题/奖励，并在 1567 的 list[0].it2 里显示目标值。
 *    目标值取 conditionPars 第 2 段（F_EquipLvVocation 的装备等级 / F_CopyMapSuccByDmjVerAll 的层数 /
 *    F_CopyMapSuccByLeader 的通过次数 1），见 ZTChallengeView.renderProgress。
 *  - ZhanTuanLichengBeiData：id/des/condition/conditionPars/reward；目标值 = conditionPars[0]。
 *  - ZhanTuanZhuanChangData：realId/id/lv/ascription/preTelent/preTelentLv/needPoint/maxLv/...
 *    天赋 id = id（如 zc1000），类型 = ascription（s1000）；maxLv 用官方行。
 * 表里查不到的字段（进度来源、点数扣减、成就条件运行时判定）仍按本地设计，见 docs/STATUS.md。
 * ------------------------------------------------------------------ */

function ztSplit(raw: string): string[] {
  return (raw || '').split(';').map((s) => s.trim()).filter((s) => s.length > 0);
}

/** 挑战类型（官方 ZhanTuanConstantData.challengeType；缺表兜底默认三型）。 */
export const ZT_CHALLENGE_TYPES: string[] = ztSplit(configConst('ZhanTuanConstantData', 'challengeType'));
if (ZT_CHALLENGE_TYPES.length === 0) ZT_CHALLENGE_TYPES.push('z1000', 'z1001', 'z1002');

/** 转场（天赋）类型（官方 ZhanTuanConstantData.zhuanchangType；缺表兜底默认三型）。 */
export const ZT_TALENT_TYPES: string[] = ztSplit(configConst('ZhanTuanConstantData', 'zhuanchangType'));
if (ZT_TALENT_TYPES.length === 0) ZT_TALENT_TYPES.push('s1000', 's1001', 's1002');

/** 挑战目标值：conditionPars 第 2 段（官方三种 condition 都以第 2 段为可比较目标）。 */
function ztChallengeTarget(parsRaw: string): number {
  const parts = (parsRaw || '').split(',');
  const n = Number((parts[1] ?? '').trim());
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 1;
}

export interface ZtTaskCfg { id: string; target: number }

/** 官方传承挑战任务（按 type 分组；缺表回空，调用方按空列表返回）。 */
export const ZT_CHALLENGE_TASKS: Record<string, ZtTaskCfg[]> = (() => {
  const out: Record<string, ZtTaskCfg[]> = {};
  for (const r of configRows('ZhanTuanChallengeData')) {
    const type = String(r.type ?? '').trim();
    const id = String(r.id ?? '').trim();
    if (!type || !id) continue;
    (out[type] ??= []).push({ id, target: ztChallengeTarget(r.conditionPars) });
  }
  return out;
})();

/** 官方历程碑任务（id/目标；按表顺序）。 */
export const ZT_LICHENG_TASKS: ZtTaskCfg[] = (() => {
  const out: ZtTaskCfg[] = [];
  for (const r of configRows('ZhanTuanLichengBeiData')) {
    const id = String(r.id ?? '').trim();
    if (!id) continue;
    const n = Number((String(r.conditionPars ?? '').split(',')[0] ?? '').trim());
    out.push({ id, target: Number.isFinite(n) && n > 0 ? Math.trunc(n) : 1 });
  }
  return out;
})();

export interface ZtTalentCfg {
  id: string;
  type: string;
  maxLv: number;
  needPoint: number;
  preTelent: string;
  preTelentLv: number;
}

/** 官方转场天赋（同一 id 的 lv 行合并；maxLv = 表内 maxLv）。 */
export const ZT_TALENT_ROWS: ZtTalentCfg[] = (() => {
  const map = new Map<string, ZtTalentCfg>();
  for (const r of configRows('ZhanTuanZhuanChangData')) {
    const id = String(r.id ?? '').trim();
    const type = String(r.ascription ?? '').trim();
    if (!id || !type) continue;
    const maxLv = cfgInt(r, 'maxLv', 0);
    const needPoint = cfgInt(r, 'needPoint', 0);
    const preTelent = String(r.preTelent ?? '').trim();
    const preTelentLv = cfgInt(r, 'preTelentLv', 0);
    const key = type + ':' + id;
    const old = map.get(key);
    if (!old || maxLv > old.maxLv) map.set(key, { id, type, maxLv: maxLv > 0 ? maxLv : 5, needPoint, preTelent, preTelentLv });
  }
  return [...map.values()];
})();

/** 天赋单条上限（兼容旧导出；官方逐条 maxLv 见 ZT_TALENT_ROWS）。 */
export const ZT_TALENT_MAX_LV = ZT_TALENT_ROWS.reduce((m, r) => Math.max(m, r.maxLv), 5);

/** 本地设计进度：等级 × 2（缺配置下唯一稳定、可测试的进度源） */
export function ztProgressOf(p: PlayerRecord): number {
  return Math.max(0, (Number(p.lv) || 1) * 2);
}

/** TaskRewardState：1 未完成 / 2 可领 / 3 已领（client-486/Const.ts） */
function ztTaskState(progress: number, target: number, done: boolean): number {
  if (done) return 3;
  return progress >= target ? 2 : 1;
}

/** S2C_1567 载荷：ChuanChengChallengeInfo{challengeInfo:[{type, challengeList:[Accepttask]}]} */
export function ztChallengePayload(p: PlayerRecord, type?: string) {
  const st = ztStateOf(p);
  const list = type ? [type] : ZT_CHALLENGE_TYPES;
  const progress = ztProgressOf(p);
  return {
    challengeInfo: list
      .filter((t) => ZT_CHALLENGE_TYPES.includes(t))
      .map((t) => ({
        type: t,
        challengeList: (ZT_CHALLENGE_TASKS[t] ?? []).map((task) => ({
          id: task.id,
          status: ztTaskState(progress, task.target, Number(st.challenges?.[t + ':' + task.id] ?? 0) === 3),
          list: [{ it1: Math.min(progress, task.target), it2: task.target }],
        })),
      })),
  };
}

/** S2C_1566 单类型载荷（领取后补推用，字段同 ChallengeInfo） */
export function ztChallengeOne(p: PlayerRecord, type: string) {
  const body = ztChallengePayload(p, type);
  return body.challengeInfo[0] ?? { type, challengeList: [] };
}

/** C2S_1568：领取传承挑战奖励（必须已完成且未领过） */
export function ztClaimChallenge(p: PlayerRecord, type: string, taskId: string): boolean {
  const st = ztStateOf(p);
  const task = (ZT_CHALLENGE_TASKS[type] ?? []).find((t) => t.id === taskId);
  if (!task) return false;
  const key = type + ':' + taskId;
  if (Number(st.challenges?.[key] ?? 0) === 3) return false;
  if (ztProgressOf(p) < task.target) return false;
  if (!st.challenges) st.challenges = {};
  st.challenges[key] = 3;
  return true;
}

/** S2C_1569 载荷：TaskDataAndSerProgress{taskData:[Accepttask], serProgress} */
export function ztLichengPayload(p: PlayerRecord) {
  const st = ztStateOf(p);
  const progress = ztProgressOf(p);
  const taskData = ZT_LICHENG_TASKS.map((task) => ({
    id: task.id,
    status: ztTaskState(progress, task.target, Number(st.lichengbei?.[task.id] ?? 0) === 3),
    list: [{ it1: Math.min(progress, task.target), it2: task.target }],
  }));
  return { taskData, serProgress: taskData.filter((t) => t.status === 3).length };
}

/** C2S_2192：领取历程碑奖励 */
export function ztClaimLicheng(p: PlayerRecord, taskId: string): boolean {
  const st = ztStateOf(p);
  const task = ZT_LICHENG_TASKS.find((t) => t.id === taskId);
  if (!task) return false;
  if (Number(st.lichengbei?.[taskId] ?? 0) === 3) return false;
  if (ztProgressOf(p) < task.target) return false;
  if (!st.lichengbei) st.lichengbei = {};
  st.lichengbei[taskId] = 3;
  return true;
}

/** S2C_1570 载荷：ZhanTuanZhuanChangInfo{zhuanchang:[{type, Talents:[{id, exp=lv}]}]} */
export function ztTalentPayload(p: PlayerRecord) {
  const st = ztStateOf(p);
  const talents = st.talents ?? {};
  return {
    zhuanchang: ZT_TALENT_TYPES.map((type) => {
      const prefix = type + ':';
      const rows = Object.entries(talents)
        .filter(([k, lv]) => k.startsWith(prefix) && Number(lv) > 0)
        .map(([k, lv]) => ({ id: k.slice(prefix.length), exp: Number(lv), itemId: '' }));
      return { type, Talents: rows };
    }),
  };
}

/** batch26h TC-019：战团天赋总点数（net 20092）。ZhanTuanConstantData.accountPointMax 封顶；缺表/缺键回 0（客户端 n>0 才拦，服务端必须实拦可用点）。 */
export function ztAccountPointMax(): number { const n = Number(configConst('ZhanTuanConstantData', 'accountPointMax') || 0); return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0; }
export function ztUsePointMax(): number { const n = Number(configConst('ZhanTuanConstantData', 'usePointMax') || 0); return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0; }
export function ztTalentTotalOf(p: PlayerRecord): number { const raw = Math.max(0, Math.trunc(Number(p.zhantuan?.talentTotal ?? 0) || 0)); const cap = ztAccountPointMax(); return cap > 0 ? Math.min(raw, cap) : raw; }
export function ztTalentSpentIn(p: PlayerRecord, type: string): number { const t = p.zhantuan?.talents ?? {}; const pre = type + ':'; let s = 0; for (const [k, v] of Object.entries(t)) if (k.startsWith(pre)) s += Math.max(0, Number(v) || 0); return s; }
export function ztTalentSpentTotal(p: PlayerRecord): number { const t = p.zhantuan?.talents ?? {}; let s = 0; for (const v of Object.values(t)) s += Math.max(0, Number(v) || 0); return s; }
/** C2S_2191：升级转场天赋。batch26h TC-019：校验 needPoint（系内已投）/总剩余（AllTalentPointUsed<总点）/系上限（usePointMax）/accountPointMax。 */
export function ztUpgradeTalent(p: PlayerRecord, type: string, talentId: string): boolean {
  if (!ZT_TALENT_TYPES.includes(type)) return false;
  const id = talentId.trim();
  if (!id) return false;
  const cfg = ZT_TALENT_ROWS.find((r) => r.type === type && r.id === id);
  if (!cfg) return false;
  const st = ztStateOf(p);
  if (!st.talents) st.talents = {};
  const key = type + ':' + id;
  const lv = Number(st.talents[key] ?? 0);
  if (lv >= cfg.maxLv) return false;
  if (cfg.preTelent && Number(st.talents[type + ':' + cfg.preTelent] ?? 0) < cfg.preTelentLv) return false;
  if (ztTalentSpentIn(p, type) < cfg.needPoint) return false;
  const total = ztTalentTotalOf(p);
  const spentAll = ztTalentSpentTotal(p);
  if (total - spentAll <= 0) return false;
  const capAll = ztAccountPointMax();
  if (capAll > 0 && spentAll >= capAll) return false;
  const capType = ztUsePointMax();
  if (capType > 0 && ztTalentSpentIn(p, type) >= capType) return false;
  st.talents[key] = lv + 1;
  return true;
}

/** C2S_2193：重置转场天赋（清空全部已点等级） */
export function ztResetTalents(p: PlayerRecord): number {
  const st = ztStateOf(p);
  const n = Object.keys(st.talents ?? {}).length;
  st.talents = {};
  return n;
}

/** 战团生涯统计（供文档/探针复用） */
export function ztSummary(p: PlayerRecord, now = Date.now()) {
  const st = ztStateOf(p, now);
  const cards = st.cards ?? [];
  return {
    mapId: String(st.mapId ?? ''),
    elapsedMs: ztElapsed(st, now),
    status: ztStatus(st, now),
    cardClaimable: cards.filter((c) => c.status === 1).length,
    cardClaimed: cards.filter((c) => c.status === 2).length,
    taskClaimed: Object.values(st.tasks ?? {}).filter((v) => Number(v) === 2).length,
  };
}