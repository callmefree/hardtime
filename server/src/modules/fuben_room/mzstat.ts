// 第 170 轮：C2S_1080 木桩伤害统计（无 req → S2C_1080 MzHarmInfo）。
//
// 客户端契约（client-hot/HurtTongMuZhuangJi.ts / HurtMuZhuangDetailedDlg.ts / HurtMuZhuangRecordDlg.ts）：
//   HurtTongMuZhuangJi.btnClick -> sendMsg(C2S_1080)（无包体），addEvent(S2C_1080) 要求 code==0 且
//     e.mzHarmList.length>0，然后直接读 e.mzHarmList[0].mzPlayerHarmList 并按 playerHarmBili 降序排；
//   HurtMuZhuangDetailedDlg 读 mzHarmList[this._listIndex]（_listIndex 由 SHOW_MUZHUANG_OLD_HURT 传入，
//     缺省 0）→ mzPlayerHarmList、showInfo(t) 读 allPlayerSumHarm / allPlayerSecondHarm / zhandouShichang；
//   HurtMuZhuangRecordDlg.refresh 直接 setData(msg.mzHarmList)，renderListItem 拿 s.bossInfo.tId 去
//     MonsterData 查行（查不到会解引用 undefined.monsteHead 抛错）并把 zhandouTime 按空格切出第二段显示。
// 所以：mzHarmList >= 1 行、每行 mzPlayerHarmList >= 1 行、bossInfo.tId 必须是 MonsterData 里真实存在的 id、
// zhandouTime 必须带空格、playerInfo.playerMsg.vocation 必须是 1..10（客户端用它拼头像与职业色）。
//
// 诚实边界：本地服务端没有真实战斗结算，伤害数字是按战力/等级推导的确定性合成值（同一玩家多次请求一致），
// 不写背包、不发奖励；技能 id 取 SkillData 里该职业的第一批 id（客户端会再拼 "001" 查 realId）。
import { readFileSync } from 'node:fs';
import { mzTeamPayload } from './fubenroom.ts';
import { getMonster, type MonsterDef } from '../../core/monsters.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

/** 木桩首领：MonsterData 里真实存在的「首领木桩」，客户端战报列表要按 tId 查表取头像 */
export const MZ_BOSS_ID = 'S_CSMZ001';
/** 历史记录条数：客户端记录面板按 mzHarmList 直接铺列表，detail 面板用 _listIndex 选行 */
export const MZ_HARM_ROWS = 3;

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface SkillRow {
  id: string;
  vocation: number;
}

let skillCache: Map<number, string[]> | null = null;

/** 每个职业可用的技能 id（SkillData.id 列，客户端会拼 "001" 得到 realId） */
function skillIdsByVocation(): Map<number, string[]> {
  if (skillCache) return skillCache;
  const m = new Map<number, string[]>();
  try {
    const raw = readFileSync(new URL('../../../data/config/SkillData.txt', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = raw.split('\n');
    if (lines.length > 3) {
      const head = lines[0].split(SEP);
      const iId = head.indexOf('id');
      const iVoc = head.indexOf('vocation');
      const rows: SkillRow[] = [];
      for (let i = 3; i < lines.length; i++) {
        const c = lines[i].split(SEP);
        const id = (c[iId] ?? '').trim();
        const voc = Number(c[iVoc] ?? 0);
        if (id && Number.isFinite(voc) && voc > 0) rows.push({ id, vocation: voc });
      }
      for (const r of rows) {
        const arr = m.get(r.vocation) ?? [];
        if (!arr.includes(r.id)) arr.push(r.id);
        m.set(r.vocation, arr);
      }
      for (const [k, arr] of m) m.set(k, arr.sort((a, b) => a.localeCompare(b)).slice(0, 3));
    }
  } catch {
    // 缺表时退化为空，下面用默认 id 兜底
  }
  skillCache = m;
  return m;
}

/**
 * r358 Batch 15C：按 SkillData.roleLv 给出「该职业技能 id → 解锁等级」。
 * 同一个 id 有多行（每技能等级一行），解锁等级取最小 roleLv（首行 = 学会该技能的等级，
 * 后续行是技能升级所需的角色等级）。客户端没有任何「学技能」C2S，学会集合完全由服务端 S2C_193 下发，
 * 所以等级门槛只能由这里算。返回按 roleLv 升序（同级按 id），缺表时回空数组。
 */
export interface SkillUnlock { id: string; roleLv: number }
let unlockCache: Map<number, SkillUnlock[]> | null = null;
export function vocationSkillUnlocks(vocation: number): SkillUnlock[] {
  if (!unlockCache) {
    unlockCache = new Map();
    try {
      const raw = readFileSync(new URL('../../../data/config/SkillData.txt', import.meta.url), 'utf8')
        .replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      const lines = raw.split('\n');
      if (lines.length > 3) {
        const head = lines[0].split(SEP);
        const iId = head.indexOf('id');
        const iVoc = head.indexOf('vocation');
        const iRole = head.indexOf('roleLv');
        const rows: Array<{ id: string; vocation: number; roleLv: number }> = [];
        // lines[0] 列名 / lines[1] 类型 / lines[2] 起是数据（mzstat 旧循环从 3 起，会漏掉第一行 10000 普攻）。
        for (let i = 2; i < lines.length; i++) {
          const c = lines[i].split(SEP);
          const id = (c[iId] ?? '').trim();
          const voc = Number(c[iVoc] ?? 0);
          // roleLv 有空格（高级技能行留空），Number('')=0 会被误当成「1 级解锁」，必须先判空。
          const roleRaw = String(c[iRole] ?? '').trim();
          if (!roleRaw) continue;
          const roleLv = Number(roleRaw);
          if (id && Number.isFinite(voc) && voc > 0 && Number.isFinite(roleLv) && roleLv > 0) rows.push({ id, vocation: voc, roleLv });
        }
        for (const r of rows) {
          const arr = unlockCache.get(r.vocation) ?? [];
          const ex = arr.find((x) => x.id === r.id);
          const lv = Math.max(1, r.roleLv);
          if (ex) ex.roleLv = Math.min(ex.roleLv, lv);
          else arr.push({ id: r.id, roleLv: lv });
          unlockCache.set(r.vocation, arr);
        }
        for (const arr of unlockCache.values()) arr.sort((a, b) => a.roleLv - b.roleLv || a.id.localeCompare(b.id));
      }
    } catch {
      unlockCache = new Map();
    }
  }
  return (unlockCache.get(Number(vocation) || 0) ?? []).map((x) => ({ ...x }));
}
function skillsOf(vocation: number): string[] {
  const m = skillIdsByVocation();
  const arr = m.get(vocation);
  if (arr && arr.length) return arr;
  const first = m.values().next();
  if (!first.done && first.value.length) return first.value;
  return ['10000'];
}
/**
 * 第 286 轮：供登录补学技能用——返回该职业 SkillData 里 1 级技能 id（已按 id 排序取前 3）。
 * 客户端 SkillControl.getBaseAtkId 的 `pt` 常量只登记了
 * WARRIOR/ROGUE/HUNTER/PALADIN/SHAMAN/DEMON_HUNTER/DRUID 七个职业的基础攻击 id，
 * 缺 MAGE/PRIEST/WARLOCK，且 checkVocation() 对这三个法系直接 return false ⇒ 法系没有普攻通道，
 * 只能靠技能出手。旧存档只学过 10004（勇武挥击，SkillData.vocation=1 的战士技能），
 * 法系角色因此既不出普攻也没有可释放技能（r285 真机 60 秒零 C2S_111 的最后一环）。
 */
export function vocationSkillIds(vocation: number): string[] {
  return skillsOf(Number(vocation) || 0);
}

/** MonsterMsg：客户端只读 tId（查 MonsterData）/ monsterName，其余按「有值就发」补齐 */
export function mzBossRow(mapId: string, lv: number): Record<string, unknown> {
  const def: MonsterDef | undefined = getMonster(MZ_BOSS_ID);
  const hp = Number(def?.maxHp ?? 100000000) || 100000000;
  return {
    id: 'mz-boss-' + String(mapId || 'm1001'),
    tId: MZ_BOSS_ID,
    x: 100,
    y: 100,
    dir: 4,
    moveSpeed: 100,
    lv: Math.max(1, lv),
    death: 0,
    canRelive: 0,
    curHp: String(hp),
    maxHp: String(hp),
    reliveTime: 0,
    canSeenPlayerIds: [],
    buffs: [],
    monsterName: String(def?.name ?? '首领木桩'),
    group: '',
    belongTo: '',
    points: [],
  };
}

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

/** 客户端按空格切 zhandouTime 取第二段显示，故必须是 "YYYY-MM-DD HH:mm:ss" */
function timeText(ms: number): string {
  const d = new Date(ms);
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
    + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
}

interface HarmPlayer {
  view: Record<string, unknown>;
  vocation: number;
  lv: number;
  skillIdx: number;
}

function harmPlayersOf(p: PlayerRecord, tm: { playerInfo?: Record<string, unknown>[] }): HarmPlayer[] {
  const list = Array.isArray(tm.playerInfo) && tm.playerInfo.length ? tm.playerInfo : [];
  const out: HarmPlayer[] = [];
  for (const v of list) {
    const msg = (v as any)?.playerMsg ?? {};
    const voc = Number(msg.vocation ?? 0);
    out.push({
      view: v,
      vocation: voc >= 1 && voc <= 10 ? voc : 1,
      lv: Math.max(1, Number(msg.lv ?? p.lv) || p.lv),
      skillIdx: Math.max(0, Number((v as any)?.currSkillIndex ?? 0) || 0),
    });
  }
  return out;
}

/** 单个玩家的伤害明细：数值由 id+回合 哈希推导，保持多次请求一致 */
function playerHarmRow(h: HarmPlayer, roundSeed: number, total: number): Record<string, unknown> {
  const msg = (h.view as any)?.playerMsg ?? {};
  const pid = String(msg.id ?? 'self');
  const hh = hash32(pid + '|' + roundSeed);
  const zhanli = Number(msg.zhanli ?? 0) || 1000 + h.lv * 20;
  const sum = Math.round(zhanli * 12 * (0.8 + (hh % 60) / 100));
  const second = Math.round(sum * (0.18 + ((hh >> 7) % 25) / 100));
  const bili = total > 0 ? Math.round((sum / total) * 10000) / 100 : 0;
  const skillIds = skillsOf(h.vocation);
  const skills = skillIds.map((sid, i) => {
    const sh = hash32(pid + '|' + roundSeed + '|' + sid);
    const part = Math.round(sum * (i === 0 ? 0.5 : i === 1 ? 0.3 : 0.2));
    return {
      skillId: String(sid),
      skillTriggerCount: 1 + (sh % 9),
      skillTriggerBili: String(Math.round((part / Math.max(1, sum)) * 10000) / 100),
      skillSumHarm: String(part),
      skillSecondHarm: String(Math.round(part * 0.2)),
    };
  });
  return {
    playerInfo: { ...h.view, currSkillIndex: h.skillIdx },
    playerSumHarm: String(sum),
    playerSecondHarm: String(second),
    playerHarmBili: String(bili),
    mzPlayerSkillHarmList: skills,
  };
}

function harmRow(p: PlayerRecord, roundSeed: number, ms: number, players: HarmPlayer[], mzId: string): Record<string, unknown> {
  const rows = players.length ? players : [];
  const raw = rows.map((h, i) => playerHarmRow(h, roundSeed + i, 1));
  const totals = raw.map((r) => Number(r.playerSumHarm) || 0);
  const all = totals.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < raw.length; i++) {
    raw[i].playerHarmBili = String(Math.round((totals[i] / all) * 10000) / 100);
  }
  const second = raw.reduce((a, r) => a + (Number(r.playerSecondHarm) || 0), 0);
  return {
    zhandouJilu: roundSeed + 1,
    zhandouTime: timeText(ms),
    bossInfo: mzBossRow(mzId, players[0]?.lv ?? p.lv),
    zhandouShichang: 90 + (roundSeed % 5) * 30,
    mzPlayerHarmList: raw,
    allPlayerSumHarm: String(all),
    allPlayerSecondHarm: String(second),
  };
}

/** MzHarmInfo：mzHarmList 至少 1 行（空 repeated 在 defaults:false 下会被省略，客户端会崩） */
export function mzStatPayload(p: PlayerRecord, now = Date.now()): Record<string, unknown> {
  const tm = mzTeamPayload(p) as { playerInfo?: Record<string, unknown>[]; mzId?: string };
  const mzId = String(tm.mzId ?? '');
  const players = harmPlayersOf(p, tm);
  const list: Record<string, unknown>[] = [];
  for (let i = 0; i < MZ_HARM_ROWS; i++) {
    list.push(harmRow(p, i, now - i * 3600_000, players, mzId));
  }
  return { mzHarmList: list };
}
