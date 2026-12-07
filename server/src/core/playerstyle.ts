/** S2C_34 PlayerStyle 的取值与下发（官服口径：换装后必发、登录进图后补发，且**必须发给自己**）。
 *
 * r369 Batch 19E（P0，19A 主因）：客户端场景里的武器只认 `net_weapon` 一个属性，而全客户端只有两处写它
 * （client-hot/ThingManager.ts `updatePlayerStyle → updateWeaponType`、NetDataManager `createByEyeUser`），
 * 前者**只由 S2C_34 触发**。我方旧实现：
 *   · 全仓唯一 `send(34, ...)` 在 bag_equip 的 pushWaiGuan 里，`wvPlayerStyle(p)` 不传 opt ⇒ zhuWeapon 恒空串；
 *   · 扇出用 `mpTargetsOf`（core/multiplayer.ts 明确排除自己）⇒ 本人永远收不到；
 *   · 穿/脱/换装（C2S_52/51/58）与登录都不发 ⇒ 人物身上永远没有武器，换武器也不刷新。
 * 官服抓包（6 份合计 151 帧）：每份只有 1 个 id 且都等于本人，`zhuWeapon` 恒等于已穿页 bag3/slot0 的 tempId，
 * `fuWeapon` 在本样本里恒空；换装后 S2C_10 紧跟 S2C_34（1902 seq4756 +425ms，c1 12 次换装 65~460ms 全部命中）。
 *
 * 槽位口径：客户端 ItemConst.BodyEquipParts{ZHUSHOU:0, FUSHOU:1, ...}，已穿页 = createplayer.WORN_BAG(3)。
 */
import type { Ctx } from './types.ts';
import type { PlayerRecord } from './store.ts';
import { wornEquipBag } from './playerview.ts';
import { wvPlayerStyle } from '../modules/shared/combat/worldview.ts';
import { mpTargetsOf } from './multiplayer.ts';

/** 主手/副手槽位号（client-hot/ItemConst.ts BodyEquipParts.ZHUSHOU / FUSHOU）。 */
export const WEAPON_SLOT_MAIN = 0;
export const WEAPON_SLOT_OFF = 1;

/** 已穿页 slot0/slot1 的 tempId（没有就空串 —— 客户端 updateWeaponType 收到空串 = 清空武器槽，安全值）。 */
export function wornWeaponsOf(p: PlayerRecord): { zhuWeapon: string; fuWeapon: string } {
  const bag = wornEquipBag(p);
  const at = (slot: number) => {
    const it = (p.items ?? []).find((x) => Number(x.bag) === bag && Number(x.slot) === slot);
    return String(it?.tempId ?? '');
  };
  return { zhuWeapon: at(WEAPON_SLOT_MAIN), fuWeapon: at(WEAPON_SLOT_OFF) };
}

/** S2C_34 载荷：外观字段（皮肤/称号/宠物）走 wvPlayerStyle 的既有校验，武器按已穿页真实槽位给。 */
export function styleOf(p: PlayerRecord): Record<string, unknown> {
  const w = wornWeaponsOf(p);
  return wvPlayerStyle(p, { zhuWeapon: w.zhuWeapon, fuWeapon: w.fuWeapon });
}

/** 给自己 + 同场景视野内的人补发 S2C_34（官服是「发给自己」，别人的模型由 ViewPlayer/AOI 维护）。
 *
 * 调用点（19A §8 P0-a）：登录批（S2C_4 之后）、进图（S2C_201 之后）、C2S_52/51/58（穿/脱/切页）。
 * 进图那一帧是必须的：客户端 `updateWeaponType` 先 `getThing(id)` 再写 net_weapon，
 * 登录早期场景实体还没建时收到会被静默丢弃（不是报错），所以要等 201 之后再补一次。
 */
export function pushPlayerStyle(ctx: Ctx, p: PlayerRecord): void {
  const body = styleOf(p);
  ctx.send(34, body, 0, 0);
  for (const q of mpTargetsOf(p.id)) q.send(34, body, 0, 0);
}
