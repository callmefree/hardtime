/**
 * 第 194 轮 M1-a：120 curCdChanged 的技能 CD 台账。
 *
 * 协议：
 *   S2C_120 IntStrMsg{strValue: 技能 realId, intValue: 剩余毫秒}（旧表没有 resp，只能 HOT 下发）
 *   S2C_193 SkillInfo.cdTime：登录时按台账填真实剩余毫秒（原来恒发 0）
 *   C2S_111 ReleaseSkill.skillId 就是 realId（客户端 formatStr('%s%s', id, pad3(lv))）
 *
 * 口径：
 *   SkillData.cd 实测是毫秒（普通攻击 1000 = 1 秒）。
 *   本模型只记账 + 推送，不做施法拦截：服务端原本不校验 CD，突然拒绝会改变既有可玩性。
 */
import { readFileSync } from 'node:fs';
import { talentSkillModOf } from '../../core/bonus.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

export interface SkillCdRow {
  realId: string;
  id: string;
  name: string;
  cd: number;
}

let rows: Map<string, SkillCdRow> | null = null;

function load(): Map<string, SkillCdRow> {
  const m = new Map<string, SkillCdRow>();
  try {
    const text = readFileSync(new URL('../../../data/config/SkillData.txt', import.meta.url), 'utf8');
    const lines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
    if (lines.length < 3) return m;
    const head = lines[0].split(SEP).map((s) => s.trim());
    const iReal = head.indexOf('realId');
    const iId = head.indexOf('id');
    const iName = head.indexOf('name');
    const iCd = head.indexOf('cd');
    if (iReal < 0 || iCd < 0) return m;
    for (let i = 2; i < lines.length; i++) {
      const r = lines[i].split(SEP);
      const realId = String(r[iReal] ?? '').trim();
      if (!realId) continue;
      const id = iId >= 0 ? String(r[iId] ?? '').trim() : '';
      const cd = Math.max(0, Math.trunc(Number(r[iCd] ?? 0)) || 0);
      m.set(realId, { realId, id, name: iName >= 0 ? String(r[iName] ?? '') : '', cd });
    }
  } catch {
    // 表缺失 ⇒ 空表：scOnCast 恒 0，登录 cdTime 恒 0，不阻塞。
  }
  return m;
}

function cfg(): Map<string, SkillCdRow> {
  return (rows ??= load());
}

export function scRow(realId: unknown): SkillCdRow | null {
  return cfg().get(String(realId ?? '').trim()) ?? null;
}

/** 根据技能 realId（如 10010001）反查 SkillData.id（如 10010）。 */
export function skillBaseId(realId: unknown): string {
  const raw = String(realId ?? '').trim();
  if (!raw) return '';
  const row = scRow(raw);
  if (row?.id) return row.id;
  return raw.length >= 8 ? raw.slice(0, -3) : raw;
}

/** 客户端同款 realId 规则：id<1e6 时拼 3 位等级（10004 + 001 = 10004001）。 */
export function scRealId(id: unknown, lv: unknown): string {
  const raw = String(id ?? '').trim();
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return raw;
  return n < 1_000_000 ? raw + String(Math.trunc(Number(lv) || 1)).padStart(3, '0') : raw;
}

function prune(p: PlayerRecord, now: number): Record<string, number> {
  const m = (p.skillCd ??= {});
  for (const k of Object.keys(m)) {
    const until = Math.trunc(Number(m[k]) || 0);
    if (!(until > now)) delete m[k];
  }
  return m;
}

/** 登录下发的剩余 CD（毫秒）；已学会技能的 id/lv 由调用方给。 */
export function scRemaining(p: PlayerRecord | null | undefined, id: unknown, lv: unknown, now = Date.now()): number {
  if (!p) return 0;
  const realId = scRealId(id, lv);
  if (!realId) return 0;
  const m = prune(p, now);
  const until = Math.trunc(Number(m[realId]) || 0);
  return until > now ? until - now : 0;
}

/** 施法落账；返回本次 CD 时长（毫秒）。非技能/无 CD 返回 0。 */
export function scOnCast(p: PlayerRecord | null | undefined, realId: unknown, now = Date.now()): number {
  if (!p) return 0;
  const id = String(realId ?? '').trim();
  if (!id) return 0;
  const row = scRow(id);
  const baseCd = Math.max(0, Math.trunc(Number(row?.cd ?? 0)) || 0);
  const mod = baseCd > 0 ? talentSkillModOf(p, row?.id || skillBaseId(id)) : null;
  const cd = Math.max(0, baseCd + Math.trunc(mod?.cdDeltaMs ?? 0));
  if (!(cd > 0)) return 0;
  const m = prune(p, now);
  m[id] = now + cd;
  return cd;
}

/** GM cdSet：把某技能剩余 CD 设为毫秒（测试用）；技能不在 SkillData 里返回 null。 */
export function scSet(p: PlayerRecord | null | undefined, id: unknown, lv: unknown, ms: unknown, now = Date.now()): { realId: string; until: number } | null {
  if (!p) return null;
  const realId = scRealId(id, lv);
  if (!realId || !scRow(realId)) return null;
  const m = prune(p, now);
  const left = Math.max(0, Math.trunc(Number(ms) || 0));
  if (!(left > 0)) {
    delete m[realId];
    return { realId, until: now };
  }
  m[realId] = now + left;
  return { realId, until: now + left };
}

/** 26C (TC-005)：按基础技能 id（如 `60021`）清空其所有等级条目的冷却台账，返回被清理的 realId 列表。 */
export function scClearByBaseId(p: PlayerRecord | null | undefined, baseId: unknown): string[] {
  const target = String(baseId ?? '').trim();
  if (!p || !target || !p.skillCd) return [];
  const cleared: string[] = [];
  for (const rid of Object.keys(p.skillCd)) {
    if (skillBaseId(rid) === target) {
      delete p.skillCd[rid];
      cleared.push(rid);
    }
  }
  return cleared;
}

/** GM cdReset：清空整张 CD 台账，返回被清掉的条数。 */
export function scReset(p: PlayerRecord | null | undefined): number {
  if (!p) return 0;
  const n = Object.keys(p.skillCd ?? {}).length;
  p.skillCd = {};
  return n;
}
