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

/** 卡片 id（官方 ZhanTuanAttrData 本地缺失） */
export const ZT_CARD_IDS = ['zt-card-1', 'zt-card-2', 'zt-card-3'];

export interface ZtCard {
  uuid: string;
  status: number;
}

export interface ZtSave {
  mapId?: string;
  startMs?: number;
  cards?: ZtCard[];
  tasks?: Record<string, number>;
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
  if (!Array.isArray(st.cards) || st.cards.length === 0) {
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

/** C2S_1563：领取卡片加成（只推进状态，配置缺表故不发明加成数值） */
export function ztClaimCard(p: PlayerRecord, uuidRaw: string): boolean {
  const st = ztStateOf(p);
  const card = (st.cards ?? []).find((c) => c.uuid === uuidRaw);
  if (!card || card.status !== 1) return false;
  card.status = 2;
  return true;
}

/** S2C_1564 载荷：robotTask 的 list 必须 >= 1 行（renderProgress 直接读 e.list[0]） */
export function ztRewardPayload(p: PlayerRecord, now = Date.now()) {
  const st = ztStateOf(p, now);
  const mins = Math.floor(ztElapsed(st, now) / 60000);
  const robotTask = ZT_TASK_IDS.map((id, i) => {
    const claimed = Number(st.tasks?.[id] ?? 0) === 2;
    const target = (i + 1) * 60;
    const progress = Math.min(mins, target);
    const status = claimed ? 2 : progress >= target ? 1 : 0;
    return { id, status, list: [{ it1: progress, it2: target }] };
  });
  return {
    rewardPlayers: [
      { vocation: Number(p.vocation) || 1, viewPlayer: viewPlayerOf(p), robotTask },
    ],
  };
}

/** C2S_1565：领取机器人任务奖励（必须已到可领态） */
export function ztClaimTask(p: PlayerRecord, taskIdRaw: string, now = Date.now()): boolean {
  const st = ztStateOf(p, now);
  if (!ZT_TASK_IDS.includes(taskIdRaw)) return false;
  const payload = ztRewardPayload(p, now);
  const row = payload.rewardPlayers[0].robotTask.find((t) => t.id === taskIdRaw);
  if (!row || row.status !== 1) return false;
  st.tasks![taskIdRaw] = 2;
  return true;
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
    taskClaimed: ZT_TASK_IDS.filter((id) => Number(st.tasks?.[id] ?? 0) === 2).length,
  };
}
