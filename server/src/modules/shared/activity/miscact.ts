// 第 189 轮 / Batch-C3：零散活动协议族纯逻辑层（1011 / 2095 / 2097 / 571–574 / 611 / 612 / 543）。
//
// 本文件只做「读表 + 校验 + 状态台账 + 生成回包载荷对象」，不引用 index.ts、不持有 ws/world，
// 所有副作用由调用方（index.ts 的 handler）完成。所有配置表均惰性加载并缓存；
// 表缺失 / 列不存在时返回 null / [] / 安全默认值，并在函数名旁注明「配置缺列」。
//
// 客户端硬约束（逐字来自 client-hot 源码）：
//  1. S2C_1011（YongbingRecruitDlg.updateCollectData）：code 必须为 0，body.strValue = teamId、
//     body.intValue = isCollect(0/1)；C2S 侧 TeamRecruitDlg 收藏/取消收藏同一条队伍。
//  2. 2097（HJZCHuoBanItem.onSkillProgramsClick）：IntStrMsg{intValue:方案序号,strValue:伙伴id}；
//     2095（onBtnJoinClick）：IntStr2Msg{intValue:方案序号,strValue:伙伴id,strValue2:副本id}；
//     两者都无 resp 类型，只能 ackCode；方案序号复用 partnerslot 台账。
//  3. 571（BonFireDlg.onClickUpgrade）：IntMsg{it:0 经典/1 TBC}，回 GouHuoMsg；
//     572/573/574 是篝火增量推送，客户端 BonfireManager.updateBonFireData 按 verNum / skillId 匹配。
//     gouhuoSkill 必须至少 1 行（defaults:false 下空 repeated 会被省略 → 客户端 n.length 崩）。
//  4. 611（MaoXainDlgUI 领奖）：IdMsg{str:任务配置id}；612 推送 Accepttask{id,status,list:[{it1,it2}]}，
//     list[0].it2 是进度；maoxianInfo 由登录 S2C_4.changeParam.maoxianInfo 灌入。
//  5. 543（SkillControl.breakCollect）：IdMsg{str:thingId}，无回调、无 body 消费 → 只做采集态校验 ack。
//
// 双表要点：1011/2095/2097 仅 HOT 表有类型（OLD 通道 ack 早退）；571/611 两表都有 resp；
// 572/573/574/612 都只有 resp（push-only）；573 在 OLD 是 IntMsg、HOT 是 Int2Msg。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96); // 配置表用反引号分隔，不是竖线

interface Table { head: string[]; rows: string[][] }
const tableCache = new Map<string, Table | null>();

/** 惰性读表：首行列名、第二行类型行、其余数据行；文件不存在缓存 null（配置缺列时调用方返回空）。 */
function table(name: string): Table | null {
  if (tableCache.has(name)) return tableCache.get(name) ?? null;
  try {
    const raw = readFileSync(new URL('../../../../data/config/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = raw.split('\n').filter((l) => l.length > 0);
    const t: Table = { head: (lines[0] ?? '').split(SEP), rows: lines.slice(2).map((l) => l.split(SEP)) };
    tableCache.set(name, t);
    return t;
  } catch {
    tableCache.set(name, null);
    return null;
  }
}
function col(head: string[], row: string[], name: string, fallback = ''): string {
  const i = head.indexOf(name);
  if (i < 0) return fallback; // 配置缺列
  const v = row[i];
  return v === undefined || v === null || v === '' ? fallback : String(v);
}
function int(v: string, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
function strId(v: unknown): string {
  if (typeof v === 'number' && Number.isInteger(v)) return String(v);
  if (typeof v !== 'string') return '';
  return v.trim();
}
function normVer(v: unknown): number {
  const n = Number(v);
  return n === 1 ? 1 : 0; // 客户端只有 ver 0/1 两页
}

// ---------------------------------------------------------------------------
// 1011 收藏：纯内存台账（参考 mota.ts 的 roster 写法），key = teamId，值为已收藏的玩家 id 集合
// ---------------------------------------------------------------------------
const collectRoster = new Map<string, Set<string>>();

/** 队伍合法 id：必须非空（调用方与 1010 招募池对齐）。 */
export function trValidTeamId(teamId: unknown): boolean {
  return strId(teamId) !== '';
}
/** 1011 body 解析：intValue=1 收藏 / 0 取消；strValue=teamId，strValue2=serverId，strValue3=佣兵 id。 */
export function trParse(d: unknown): { ok: boolean; teamId: string; serverId: string; yongbingId: string; collect: number; reason: string } {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
  const teamId = strId(o.strValue);
  const serverId = strId(o.strValue2);
  const yongbingId = strId(o.strValue3);
  const raw = o.intValue;
  const collect = raw === 1 || raw === '1' ? 1 : raw === 0 || raw === '0' ? 0 : -1;
  if (!teamId) return { ok: false, teamId, serverId, yongbingId, collect, reason: 'missing-teamId' };
  if (collect < 0) return { ok: false, teamId, serverId, yongbingId, collect, reason: 'bad-intValue' };
  return { ok: true, teamId, serverId, yongbingId, collect, reason: '' };
}
/** 收藏/取消收藏（幂等）。返回实际状态与是否变化；无需玩家在线，仅内存台账。 */
export function trSetCollect(teamId: string, playerId: string, collect: number): { ok: boolean; collect: number; changed: boolean } {
  const key = strId(teamId);
  const pid = strId(playerId);
  if (!key || !pid || (collect !== 0 && collect !== 1)) return { ok: false, collect: 0, changed: false };
  let set = collectRoster.get(key);
  if (!set) { set = new Set<string>(); collectRoster.set(key, set); }
  const had = set.has(pid);
  if (collect === 1) set.add(pid); else set.delete(pid);
  return { ok: true, collect, changed: had !== (collect === 1) };
}
/** S2C_1011 回写载荷（IntStr3Msg）：strValue=teamId、intValue=isCollect，strValue2/3 原样回显。 */
export function trPayload(teamId: string, collect: number, serverId = '', yongbingId = '') {
  return { strValue: strId(teamId), strValue2: strId(serverId), strValue3: strId(yongbingId), intValue: collect === 1 ? 1 : 0 };
}
/**
 * 该玩家是否收藏了该队：1010 的 SoldierRecruitInfo.isCollect 必须按「当前玩家」回填
 * （yongbing.ts 的 ybRecruitPayload 里 isCollect 写死 0，接线时要用本函数覆盖那一行）。
 */
export function trIsCollected(teamId: string, playerId: string): boolean {
  const set = collectRoster.get(strId(teamId));
  return !!set && set.has(strId(playerId));
}
/** 读取某队收藏玩家数（探针/排障快照）。 */
export function trRosterSize(teamId: string): number {
  return collectRoster.get(strId(teamId))?.size ?? 0;
}
/** 清空内存台账（仅供单测隔离，不用于生产运行时）。 */
export function trReset(): void { collectRoster.clear(); }

// ---------------------------------------------------------------------------
// 2095 / 2097 HJZC 伙伴方案（复用 server/src/partnerslot.ts 的 psSet/psGet 语义，
// 这里只做纯逻辑校验，真正写入仍由 index.ts 调用 psSet 完成）
// ---------------------------------------------------------------------------
export const HJ_SLAN_MAX = 9; // 方案序号 0..9（与 partnerslot.PS_MAX_IDX 对齐）
/** 2097 解析：{intValue:方案序号, strValue:伙伴id}。 */
export function hjParseProgram(d: unknown): { ok: boolean; idx: number; partnerId: string; reason: string } {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
  const idx = Number(o.intValue);
  const partnerId = strId(o.strValue);
  if (!partnerId) return { ok: false, idx, partnerId, reason: 'missing-partner' };
  if (!Number.isInteger(idx) || idx < 0 || idx > HJ_SLAN_MAX) return { ok: false, idx, partnerId, reason: 'bad-idx' };
  return { ok: true, idx, partnerId, reason: '' };
}
/** 2095 解析：{intValue:方案序号, strValue:伙伴id, strValue2:副本id}。 */
export function hjParseJoin(d: unknown): { ok: boolean; idx: number; partnerId: string; mapId: string; reason: string } {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
  const p = hjParseProgram(o);
  const mapId = strId(o.strValue2);
  if (!p.ok) return { ok: false, idx: p.idx, partnerId: p.partnerId, mapId, reason: p.reason };
  if (!mapId) return { ok: false, idx: p.idx, partnerId: p.partnerId, mapId, reason: 'missing-map' };
  return { ok: true, idx: p.idx, partnerId: p.partnerId, mapId, reason: '' };
}
/** 幻境地图 id 粗校验：fhjzc 开头（与 hjzc.HJ_MAP_PREFIX 一致）。 */
export function hjValidMap(mapId: unknown): boolean {
  return strId(mapId).startsWith('fhjzc');
}
/**
 * 2097 的回显载荷（Int2StrMsg{intValue, intValue2:scene, strValue}）场景号写 0。
 * 客户端把 body 直接赋给 setProgramsIndex，只关心 body.intValue 能读出来；旧表无 resp → ackCode 早退。
 */
export function hjProgramBody(idx: number, partnerId: string, scene = 0) {
  return { intValue: idx, intValue2: scene, strValue: strId(partnerId) };
}

// ---------------------------------------------------------------------------
// 571–574 篝火（配置表 gouHuoData.txt / gouHuoData2.txt）
// ---------------------------------------------------------------------------
interface GhouRow { lv: number; exper: number; skIds: string[]; skillLvs: number[]; ver: number }
interface GhouSkill { tempId: string; skillId: string; type: number; ver: number; effect: string; skillAttr: string; skillAttrPars: string; lv: number }

function gouRows(ver: number): GhouRow[] {
  const t = table('gouHuoData.txt');
  if (!t || t.head.indexOf('lv') < 0 || t.head.indexOf('exper') < 0 || t.head.indexOf('skId') < 0 || t.head.indexOf('skillLv') < 0 || t.head.indexOf('verNum') < 0) return []; // 配置缺列
  const out: GhouRow[] = [];
  for (const row of t.rows) {
    if (int(col(t.head, row, 'verNum')) !== ver) continue;
    out.push({
      lv: int(col(t.head, row, 'lv')),
      exper: int(col(t.head, row, 'exper')),
      skIds: col(t.head, row, 'skId').split(',').filter(Boolean),
      skillLvs: col(t.head, row, 'skillLv').split(',').filter(Boolean).map((x) => int(x)),
      ver,
    });
  }
  out.sort((a, b) => a.lv - b.lv);
  return out;
}
function gouSkillMap(): Map<string, GhouSkill> {
  const t = table('gouHuoData2.txt');
  const m = new Map<string, GhouSkill>();
  if (!t || t.head.indexOf('id') < 0) return m; // 配置缺列
  for (const row of t.rows) {
    const id = col(t.head, row, 'id');
    if (!id || m.has(id)) continue; // 同 id 多 lv：保留最低 lv 的元数据（type/verNum 与 lv 无关）
    m.set(id, {
      tempId: col(t.head, row, 'tempId'),
      skillId: id,
      type: int(col(t.head, row, 'type'), 1),
      ver: int(col(t.head, row, 'verNum')),
      effect: col(t.head, row, 'effect'),
      skillAttr: col(t.head, row, 'skillAttr'),
      skillAttrPars: col(t.head, row, 'skillAttrPars'),
      lv: int(col(t.head, row, 'lv')),
    });
  }
  return m;
}

/** 篝火台账宿主：真玩家传 PlayerRecord（落存档）；纯逻辑单测可继续只传 id 字符串（进程内 Map）。 */
export interface GouOwner { id: string; lv?: number; gouHuo?: Record<string, { lv: number; exp: number; loot?: Record<string, number> }> }
/** 篝火状态（两页：0 经典 / 1 TBC）。 */
export interface GouState { lv: number; exp: number; loot: Record<string, number> }
const gouStates = new Map<string, Map<number, GouState>>();

/** AC-011：按 (skillId, skillLv) 查 gouHuoData2 行（缺表/缺行回 null）。 */
function gouSkillRow(skillId: string, skillLv: number): { effect: string; skillAttr: string; pars: string[]; type: number } | null {
  const t = table('gouHuoData2.txt');
  if (!t || t.head.indexOf('id') < 0) return null;
  for (const row of t.rows) {
    if (col(t.head, row, 'id') !== skillId) continue;
    if (int(col(t.head, row, 'lv')) !== Math.trunc(skillLv)) continue;
    return { effect: col(t.head, row, 'effect'), skillAttr: col(t.head, row, 'skillAttr'), pars: col(t.head, row, 'skillAttrPars').split(',').filter((x) => x !== ''), type: int(col(t.head, row, 'type'), 1) };
  }
  return null;
}
/** AC-011：当前篝火页下某技能的生效等级（读 gouHuoData 当前 lv 行的 skillLv 数组；缺行回 0）。 */
function gouSkillLvOf(owner: string | GouOwner, ver: number, skillId: string): number {
  const st = gouStateOf(owner).get(ver);
  if (!st) return 0;
  const row = gouRows(ver).find((r) => r.lv === st.lv);
  if (!row) return 0;
  const i = row.skIds.indexOf(skillId);
  return i < 0 ? 0 : Math.max(0, Math.trunc(row.skillLvs[i] ?? 0));
}
/**
 * AC-011 消费端①：篝火经验倍率（gouHuoData2 skillId=10000 exp 技能 promteRate）。
 * 表义：desc 明示「击杀野外怪物获得经验提高 s%（差距越大效果越好），仅帕拉迪大陆生效」，
 * skillAttrPars lv1=0.005 逐级 +0.005——按字面率值接线（1+pars）；「差距越大效果越好」系数无表源，登记不做。 */
export function gouExpRate(owner: string | GouOwner, ver = 0): number {
  const lv = gouSkillLvOf(owner, normVer(ver), '10000');
  if (lv <= 0) return 1;
  const row = gouSkillRow('10000', lv);
  if (!row) return 1;
  const par = Number(row.pars[0] ?? 0);
  return Number.isFinite(par) && par > 0 ? 1 + par : 1;
}
/**
 * AC-011 消费端②：promoteLimit 日上限（20000 系绑金/材料技能）。
 * 表义：skillAttrPars='18000,0.01' = desc「每日掉落上限（首参绝对值）+s%」+「掉落时 1% 几率翻倍（次参）」。
 * 按 tempId 序取该物在当前 skillLv 的行；无命中回 null（调用方按无上限处理，登记见台账）。 */
export function gouLootLimit(owner: string | GouOwner, tempId: string, ver = 0): { limit: number; doubleChance: number; skillId: string } | null {
  const map = gouSkillMap();
  for (const meta of map.values()) {
    if (meta.ver !== normVer(ver) || meta.effect !== 'promoteLimit' || meta.skillAttr !== tempId) continue;
    const lv = gouSkillLvOf(owner, normVer(ver), meta.skillId);
    if (lv <= 0) continue;
    const row = gouSkillRow(meta.skillId, lv);
    if (!row) continue;
    const limit = Math.max(0, Math.floor(Number(row.pars[0] ?? 0) || 0));
    const dbl = Number(row.pars[1] ?? 0);
    return { limit, doubleChance: Number.isFinite(dbl) && dbl > 0 ? dbl : 0, skillId: meta.skillId };
  }
  return null;
}
/**
 * 每级篝火经验（ConstantData.fireExp，官服值 5）。
 * 官服证据：captures/official 六样本 S2C_49.gouHuoInfo 的 gouHuoExp 全是 5 的整数倍
 * （newbie 70 / s1 260 / 1948 240 / c1 260），且客户端篝火经验来源文案 SCRIPTFANYI000355
 * 写明「角色升级、日常任务、每 10 钻石 topup」。
 */
export function gouFireExp(): number {
  const t = table('ConstantData.txt');
  if (!t || t.head.indexOf('key') < 0 || t.head.indexOf('value') < 0) return 5; // 配置缺列：用官服常量
  for (const row of t.rows) {
    if (col(t.head, row, 'key') !== 'fireExp') continue;
    const n = int(col(t.head, row, 'value'), 5);
    return n > 0 ? n : 5;
  }
  return 5;
}

/** 取玩家两页篝火状态（不存在则惰性建：lv=1、exp=回填、无 loot）。 */
export function gouStateOf(owner: string | GouOwner): Map<number, GouState> {
  if (typeof owner === 'string') {
    const key = strId(owner) || '_';
    let m = gouStates.get(key);
    if (!m) { m = new Map<number, GouState>([[0, { lv: 1, exp: 0, loot: {} }], [1, { lv: 1, exp: 0, loot: {} }]]); gouStates.set(key, m); }
    return m;
  }
  const rec = owner.gouHuo ?? (owner.gouHuo = {});
  const m = new Map<number, GouState>();
  for (const ver of [0, 1]) {
    let st = rec[String(ver)];
    if (!st) {
      // 老档接管回填：官服 gouHuoExp 随等级涨（newbie 70 = lv15 的 14 次升级 x fireExp 5），
      // 我方历史上从没发过篝火经验，不补的话老号永远 0/80、升级按钮恒灰。TBC 页官服实测恒 0，不回填。
      st = { lv: 1, exp: ver === 0 ? Math.max(0, (Number(owner.lv) || 1) - 1) * gouFireExp() : 0, loot: {} };
      rec[String(ver)] = st;
    }
    if (!st.loot) st.loot = {};
    m.set(ver, st as GouState);
  }
  return m;
}

/**
 * 玩家升级发篝火经验（经典页）：exp += gained x fireExp，返回累计后的绝对值（573 客户端是覆盖赋值）。
 * 不入账时返回 -1（调用方据此不发帧）。
 */
export function gouAddLevelExp(owner: GouOwner, gained: number): number {
  const n = Math.trunc(Number(gained) || 0);
  if (n <= 0) return -1;
  const st = gouStateOf(owner).get(0)!;
  st.exp += n * gouFireExp();
  return st.exp;
}
/** 清空篝火内存台账（仅供单测隔离）。 */
export function gouReset(): void { gouStates.clear(); }

/** 客户端点击升级按钮：只带 verNum（0/1），返回是否合法。 */
export function gouParseUpgrade(d: unknown): { ok: boolean; ver: number } {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
  const raw = o.it;
  if (raw !== 0 && raw !== 1 && raw !== '0' && raw !== '1') return { ok: false, ver: 0 };
  return { ok: true, ver: normVer(raw) };
}
/** 消耗经验升一级并领取该级解锁的技能（返回升级后的状态与本次技能变动）。 */
export function gouUpgrade(owner: string | GouOwner, ver: number): { ok: boolean; reason: string; state: GouState; unlocked: Array<{ skillId: string; skillLv: number; loot: number }> } {
  if (ver !== 0 && ver !== 1) return { ok: false, reason: 'bad-ver', state: { lv: 0, exp: 0, loot: {} }, unlocked: [] };
  const rows = gouRows(ver);
  if (rows.length === 0) return { ok: false, reason: 'no-config', state: { lv: 0, exp: 0, loot: {} }, unlocked: [] };
  const st = gouStateOf(owner).get(ver)!;
  const cur = rows.find((r) => r.lv === st.lv);
  if (!cur) return { ok: false, reason: 'bad-level', state: st, unlocked: [] };
  if (st.exp < cur.exper) return { ok: false, reason: 'not-enough-exp', state: st, unlocked: [] };
  st.exp -= cur.exper;
  st.lv += 1;
  const unlocked: Array<{ skillId: string; skillLv: number; loot: number }> = [];
  const next = rows.find((r) => r.lv === st.lv);
  if (next) {
    const sm = gouSkillMap();
    for (let i = 0; i < Math.min(next.skIds.length, next.skillLvs.length); i++) {
      const skillId = next.skIds[i];
      const meta = sm.get(skillId);
      if (!meta) continue; // 配置缺行：跳过
      const loot = st.loot[skillId] ?? 0;
      st.loot[skillId] = loot;
      unlocked.push({ skillId, skillLv: next.skillLvs[i], loot });
    }
  }
  return { ok: true, reason: '', state: st, unlocked };
}
/**
 * S2C_571 的 GouHuoMsg 全量载荷（两表都有 resp，可 ctx.send）。
 * players 至少 1 行、gouhuoSkill 至少 1 行（defaults:false 下空 repeated 会 undefined）。
 */
export function gouPayload(owner: string | GouOwner, ver: number) {
  const st = gouStateOf(owner).get(ver) ?? { lv: 1, exp: 0, loot: {} };
  const rows = gouRows(ver);
  const cur = rows.find((r) => r.lv === st.lv);
  const skills = cur ? cur.skIds.map((id, i) => ({ skillId: id, skillLv: cur.skillLvs[i] ?? 1, loot: st.loot[id] ?? 0, verNum: ver })) : [];
  // 官服 gouHuoData2.txt 中存在同版本扩展技能（如 ver=0 的 70000/80000/90000），合并进初始技能列表
  const seen = new Set(skills.map((s) => s.skillId));
  for (const [id, meta] of gouSkillMap()) {
    if (meta.ver !== ver || seen.has(id)) continue;
    seen.add(id);
    skills.push({ skillId: id, skillLv: cur && cur.skIds.includes(id) ? (cur.skillLvs[cur.skIds.indexOf(id)] ?? 1) : 1, loot: st.loot[id] ?? 0, verNum: ver });
  }
  if (skills.length === 0) skills.push({ skillId: '', skillLv: 0, loot: 0, verNum: ver }); // 占位
  return { players: [{}], gouhuoLv: st.lv, gouhuoSkill: skills, gouHuoExp: st.exp, verNum: ver };
}
/** S2C_572 的 Int2StrMsg 载荷：strValue=技能id、intValue2=verNum、intValue=loot（掉率增量）。 */
export function gouLootPayload(skillId: string, loot: number, ver: number) {
  return { strValue: strId(skillId), intValue2: normVer(ver), intValue: Number.isFinite(loot) ? Math.max(0, Math.trunc(loot)) : 0 };
}
/** S2C_573 的 Int2Msg 载荷：it1=经验增量、it2=verNum；HOT 表 resp 为 Int2Msg。 */
export function gouExpPayload(expDelta: number, ver: number) {
  return { it1: Number.isFinite(expDelta) ? Math.trunc(expDelta) : 0, it2: normVer(ver) };
}
/** S2C_574 的 SkillInfo 载荷：skillId/skillLv/loot/verNum（客户端按 skillId 匹配改 skillLv/loot）。 */
export function gouSkillPayload(skillId: string, skillLv: number, loot: number, ver: number) {
  return { skillId: strId(skillId), skillLv: Number.isFinite(skillLv) ? Math.max(0, Math.trunc(skillLv)) : 0, loot: Number.isFinite(loot) ? Math.max(0, Math.trunc(loot)) : 0, verNum: normVer(ver) };
}

// ---------------------------------------------------------------------------
// 611 / 612 冒险（配置表 maoXianData.txt / maoXianDataBuLuo.txt）
// ---------------------------------------------------------------------------
interface MxRow { id: string; group: number; affiliation: string; awards: string; finishCondition: string; finishConditionPars: string; type: number }
function mxRows(file: string): MxRow[] {
  const t = table(file);
  if (!t || t.head.indexOf('id') < 0 || t.head.indexOf('group') < 0 || t.head.indexOf('affiliation') < 0 || t.head.indexOf('type') < 0) return []; // 配置缺列
  return t.rows.map((row) => ({
    id: col(t.head, row, 'id'),
    group: int(col(t.head, row, 'group')),
    affiliation: col(t.head, row, 'affiliation'),
    awards: col(t.head, row, 'awards'),
    finishCondition: col(t.head, row, 'finishCondition'),
    finishConditionPars: col(t.head, row, 'finishConditionPars'),
    type: int(col(t.head, row, 'type'), 1),
  })).filter((r) => r.id !== '');
}
/** 经典阵营任务表（配置缺列/缺文件返回 []）。 */
export function mxConfigRows(): MxRow[] { return mxRows('maoXianData.txt'); }
/** 部落阵营任务表（配置缺列/缺文件返回 []）。 */
export function mxBuLuoConfigRows(): MxRow[] { return mxRows('maoXianDataBuLuo.txt'); }
/** 任务是否属于给定地图（affiliation 列），配置缺失时返回 false。 */
export function mxTaskInMap(taskId: string, mapId: string): boolean {
  const id = strId(taskId), map = strId(mapId);
  if (!id || !map) return false;
  return [...mxRows('maoXianData.txt'), ...mxRows('maoXianDataBuLuo.txt')].some((r) => r.id === id && r.affiliation === map);
}
/** 完成目标：finishConditionPars 第二个数（如 "1003,10" → 10；单值 "80" → 80）。配置缺列返回 0。 */
export function mxTarget(taskId: string): number {
  const r = [...mxConfigRows(), ...mxBuLuoConfigRows()].find((x) => x.id === strId(taskId));
  if (!r) return 0;
  const p = r.finishConditionPars.split(',');
  return int(p.length > 1 ? p[1] : p[0]);
}
/** 解析 awards 列（"10002,2000;I0020004,32" → [{tempId, count}]）。配置缺列返回 []。 */
export function mxAwardList(taskId: string): Array<{ tempId: string; count: number }> {
  const r = [...mxConfigRows(), ...mxBuLuoConfigRows()].find((x) => x.id === strId(taskId));
  if (!r || !r.awards) return [];
  const out: Array<{ tempId: string; count: number }> = [];
  for (const seg of r.awards.split(';')) {
    const v = seg.split(',');
    if (v.length < 2 || !v[0]) continue;
    out.push({ tempId: v[0].trim(), count: int(v[1]) });
  }
  return out;
}
/** 内存冒险进度台账：key = playerId + ':' + taskId → {progress, status}；status 1=可去 2=可领 3=已完成。 */
const mxProgress = new Map<string, { progress: number; status: number }>();
function mxKey(playerId: string, taskId: string): string { return strId(playerId) + ':' + strId(taskId); }
/** 读进度（未记录 → status=1 可去、progress=0）。 */
export function mxStateOf(playerId: string, taskId: string): { progress: number; status: number } {
  return mxProgress.get(mxKey(playerId, taskId)) ?? { progress: 0, status: 1 };
}
/** 推进进度到 target：未达标 status=1、达标 status=2；调用方可据此推 S2C_612。 */
export function mxAdvance(playerId: string, taskId: string, target: number, progress = 1): { ok: boolean; status: number; progress: number } {
  const key = mxKey(playerId, taskId);
  const dest = Number.isFinite(target) && target > 0 ? target : 0;
  if (!key || !strId(taskId)) return { ok: false, status: 1, progress: 0 };
  const st = mxProgress.get(key) ?? { progress: 0, status: 1 };
  if (st.status === 3) return { ok: true, status: 3, progress: st.progress };
  st.progress = Math.min(dest, st.progress + (Number.isFinite(progress) ? Math.max(0, Math.trunc(progress)) : 0));
  st.status = dest > 0 && st.progress >= dest ? 2 : 1;
  mxProgress.set(key, st);
  return { ok: true, status: st.status, progress: st.progress };
}
/** 611 领奖请求校验：任务存在、状态=2(可领)；成功置 status=3 并返回奖励。 */
export function mxClaim(playerId: string, taskId: string): { ok: boolean; code: number; awards: Array<{ tempId: string; count: number }> } {
  const id = strId(taskId);
  const known = mxConfigRows().some((r) => r.id === id) || mxBuLuoConfigRows().some((r) => r.id === id);
  if (!id || !known) return { ok: false, code: -1, awards: [] };
  const key = mxKey(playerId, id);
  const st = mxProgress.get(key) ?? { progress: 0, status: 1 };
  if (st.status !== 2) return { ok: false, code: -2, awards: [] };
  st.status = 3;
  mxProgress.set(key, st);
  return { ok: true, code: 0, awards: mxAwardList(id) };
}
/** S2C_612 载荷（Accepttask）：list[0].it1 = 已完成标记(3→1 否则 0)，it2 = 进度。list 恒 1 行。 */
export function mxTaskPayload(taskId: string, status: number, progress: number) {
  return { id: strId(taskId), status: Number.isFinite(status) ? Math.trunc(status) : 1, list: [{ it1: status === 3 ? 1 : 0, it2: Number.isFinite(progress) ? Math.max(0, Math.trunc(progress)) : 0 }] };
}
/** 批量构造登录 S2C_4.changeParam.maoxianInfo 快照（客户端 initData 用数组 forEach set(id,obj)）。 */
export function mxSnapshotPayload(playerId: string, taskIds: string[]) {
  return taskIds.map((id) => {
    const st = mxStateOf(playerId, id);
    return mxTaskPayload(id, st.status, st.progress);
  });
}
/** 清空冒险内存台账（仅供单测隔离）。 */
export function mxReset(): void { mxProgress.clear(); }

// ---------------------------------------------------------------------------
// 543 打断采集（纯校验，无 resp 处理逻辑）
// ---------------------------------------------------------------------------
/** C2S_543 载荷校验：必须带非空 thingId；返回是否合法与 id。 */
export function bcParse(d: unknown): { ok: boolean; thingId: string } {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>;
  const thingId = strId(o.str);
  return { ok: thingId !== '', thingId };
}
