/**
 * 技能升级消耗（SkillData.txt）—— r322 Stage 2
 *
 * 客户端 `SkillInfoDlgUI.onSkillUpBtnClick()` / `TBCSkillInfoDlgUI.onSkillUpBtnClick()`：
 *   ① `skillModel.model.roleLv` 为 undefined ⇒ 只弹 skill_tips_1（不可升）；
 *   ② `playerData.level < skillModel.model.roleLv` ⇒ 弹 skill_tips_5（等级不够）；
 *   ③ 否则发 `C2S_182 IdMsg{str: String(skillModel.id)}`（req 表无 resp 字段）。
 * `skillModel.model` = `getSkillCfgByLvId(id, 当前技能等级)` ⇒ roleLv 取的是**当前等级行**。
 *
 * 消耗在 `SkillData` 的「每技能 × 每级一行」里：行 `lv = 当前等级` 描述「升到 lv+1」的花费
 * （`lv=1 → 250`、`lv=2 → 500`、`lv=3 → 500` …），字段 `lvUpCost` 是货币类型名，
 * `lvUpCostPars` 是 `"10002,250"`（货币 id,数量）。`maxLv` 是该技能上限（10004 = 10）。
 *
 * 货币映射：本仓 `p.money` 同时承载 10001/10002（见 progress.attrsOf / pushMoneyAll），
 * `p.gold` 承载 10003/10004 ⇒ 10002 扣 p.money、10003/10004 扣 p.gold，其余类型视为不支持。
 */

import { readFileSync } from 'node:fs';

export type SkillRow = {
  realId: string;
  id: string;
  lv: number;
  maxLv: number;
  roleLv: number;
  lvUpCost: string;
  lvUpCostPars: string;
};

let _byKey: Map<string, SkillRow> | null = null;

function rows(): Map<string, SkillRow> {
  if (_byKey) return _byKey;
  // CRLF：表头字段名会带尾部 `\r`，先洗掉再按名取列。
  const text = readFileSync(new URL('../../../data/config/SkillData.txt', import.meta.url).pathname, 'utf8').replace(/\r/g, '');
  const lines = text.split('\n').filter((l) => l.trim());
  const head = (lines[0] ?? '').replace(/^\uFEFF/, '').split('`');
  const ix = (k: string) => head.indexOf(k);
  const map = new Map<string, SkillRow>();
  for (const line of lines.slice(2)) {
    const r = line.split('`');
    const id = String(r[ix('id')] ?? '').trim();
    if (!id) continue;
    const lv = Number(r[ix('lv')]) || 0;
    map.set(`${id}:${lv}`, {
      realId: String(r[ix('realId')] ?? ''),
      id,
      lv,
      maxLv: Number(r[ix('maxLv')]) || 0,
      roleLv: Number(r[ix('roleLv')]) || 0,
      lvUpCost: String(r[ix('lvUpCost')] ?? '').trim(),
      lvUpCostPars: String(r[ix('lvUpCostPars')] ?? '').trim(),
    });
  }
  _byKey = map;
  return map;
}

export function skillRowAt(id: string, lv: number): SkillRow | undefined {
  return rows().get(`${id}:${lv}`);
}

export type SkillUpPlan =
  | { ok: true; nextLv: number; currency: number; amount: number }
  | { ok: false; reason: string };

/** 升一级的可行性 + 真实花费（curLv = 当前技能等级）。 */
export function skillUpPlan(id: string, curLv: number, playerLv: number): SkillUpPlan {
  const cur = skillRowAt(id, curLv);
  if (!cur) return { ok: false, reason: 'no-row' };
  if (cur.maxLv > 0 && curLv >= cur.maxLv) return { ok: false, reason: 'max-level' };
  if (!skillRowAt(id, curLv + 1)) return { ok: false, reason: 'no-next-row' };
  if (cur.roleLv > 0 && Number(playerLv) < cur.roleLv) return { ok: false, reason: 'role-lv' };
  const [curIdRaw, amtRaw] = cur.lvUpCostPars.split(',');
  const currency = Number(curIdRaw) || 0;
  const amount = Number(amtRaw) || 0;
  if (!currency || amount <= 0) return { ok: false, reason: 'no-cost' };
  return { ok: true, nextLv: curLv + 1, currency, amount };
}
