/**
 * 第 171 轮：伙伴「技能方案 / 魔核方案」上场（C2S_199 / C2S_1300 → S2C_199 / S2C_1300）。
 *
 * 客户端契约（client-hot/SkillPartnerOptionsView.ts / MagicPartnerOptionsView.ts）：
 *   - 选中某个方案时发 C2S_199 {intValue: 方案序号, intValue2: scene, strValue: roleId(伙伴 id)}；
 *     魔核页签同理发 C2S_1300（字段完全一致，Int2StrMsg）。
 *   - addEvent(S2C_199) 的 onSkillSetUsed(code, body)：只有 code==0 且 body 存在、
 *     body.intValue2==this._scene 且 body.strValue==this._roleId 时才认，然后把
 *     _usedIdx = body.intValue 并刷新面板。S2C_1300 的 onMoNengUsed 同构。
 *   - 队友侧消费者（FubenHuobanView.onHuobanSkillUse / ArenaSignUpDlg / WorldBossSubView 等）
 *     用 strValue 反查自己的 HuoBanSetInfoMap，写入 skillIdx；所以服务端必须把
 *     「谁的哪个伙伴用了哪个方案」按 scene 回显给同场景的所有连接。
 *
 * 服务端语义（诚实边界）：
 *   - 只记录「玩家 p 在 scene 里给伙伴 partnerId 选中了第 idx 号方案」，不重建真实技能数据；
 *     技能方案内容仍由 S2C_200 SkillYuSheList / S2C_327 partners 的静态载荷提供。
 *   - 技能方案（kind=skill）会同步写进 fubenroom 的 programIndex 台账，保证随后的
 *     S2C_200 查询能读到同一个方案序号；魔核方案（kind=moneng）只有本台账（本地无魔核表）。
 *   - 伙伴 id 必须属于 rooms.partnerCatalog()（S2C_327/974 下发的就是这批 id）。
 */
import { partnerCatalog } from '../room/rooms.ts';
import { setProgramIndex } from '../../fuben_room/fubenroom.ts';
import type { PlayerRecord } from '../../../core/store.ts';

/** 方案序号上限：客户端 fanganList 目前 2 条（1/2），跨服竞技场 645/973 收 1..9，这里统一放宽到 0..9。 */
export const PS_MAX_IDX = 9;

export type PsKind = 'skill' | 'moneng';

export function psPartnerIds(owner?: PlayerRecord | string): string[] {
  return partnerCatalog(owner).map((r) => String(r.gid));
}

export function psIsPartnerId(id: string, owner?: PlayerRecord | string): boolean {
  const v = String(id ?? '');
  return v !== '' && psPartnerIds(owner).includes(v);
}

export function psValidIdx(idx: number): boolean {
  return Number.isInteger(idx) && idx >= 0 && idx <= PS_MAX_IDX;
}

/** S2C_199 / S2C_1300 的 Int2StrMsg 载荷（原样回显 scene 与伙伴 id，客户端据此匹配自己的面板）。 */
export function psPayload(idx: number, scene: number, partnerId: string) {
  return { intValue: idx, intValue2: scene, strValue: String(partnerId ?? '') };
}

function keyOf(kind: PsKind, scene: number, partnerId: string): string {
  return kind + ':' + scene + ':' + partnerId;
}

/** 读台账：没记录时返回 -1（区别于合法序号 0）。 */
export function psGet(
  p: { partnerSlot?: Record<string, number> } | null | undefined,
  kind: PsKind,
  scene: number,
  partnerId: string,
): number {
  const v = p?.partnerSlot?.[keyOf(kind, scene, partnerId)];
  return typeof v === 'number' ? v : -1;
}

/**
 * 写台账。技能方案同时同步 fubenroom 的 programIndex（S2C_200 读它）。
 * 返回 false 表示参数不合法（未知伙伴 id 或序号越界），调用方回 code=-1。
 */
export function psSet(
  p: PlayerRecord | null | undefined,
  kind: PsKind,
  scene: number,
  partnerId: string,
  idx: number,
): boolean {
  if (!p) return false;
  const id = String(partnerId ?? '');
  if (!psIsPartnerId(id, p)) return false;
  if (!psValidIdx(idx)) return false;
  const slot = (p.partnerSlot ??= {});
  slot[keyOf(kind, Number(scene) || 0, id)] = idx;
  if (kind === 'skill') setProgramIndex(String(p.id), id, idx);
  return true;
}

/** 台账快照（探针 unit 断言用；返回新数组，不暴露内部对象）。 */
export function psListOf(
  p: { partnerSlot?: Record<string, number> } | null | undefined,
  kind: PsKind,
): { scene: number; partnerId: string; idx: number }[] {
  const out: { scene: number; partnerId: string; idx: number }[] = [];
  const slot = p?.partnerSlot ?? {};
  for (const k of Object.keys(slot)) {
    const parts = k.split(':');
    if (parts.length < 3) continue;
    if (parts[0] !== kind) continue;
    out.push({ scene: Number(parts[1]), partnerId: parts.slice(2).join(':'), idx: Number(slot[k]) });
  }
  return out;
}
