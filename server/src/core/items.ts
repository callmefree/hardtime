// 道具表（ItemData.txt）解析：只取「使用」相关的列。
// 使用效果靠 cmd + 参数列（basicMP1Id/basicMP1Par）驱动，例如
//   I0060001 初级治疗药水：mainType 10 药水，cmd=ItemRecoveryHp，par=48,80
//   I0050001 硬肉干：mainType 9 食物，cmd=ItemRecoveryHpBuff，par=6000,1000,0,25
import { readFileSync } from 'node:fs';

export interface ItemDef {
  tempId: string;
  name: string;
  mainType: number;
  subType: number;
  needLv: number;
  canUse: number;
  canBatch: number;
  useCD: number;
  /** r369 Batch 19E：使用冷却时长（ms）。客户端 ItemManager.sendUseItem 用 `u.useCDPars`
   *  当 CD 毫秒数（`setCd(u.useCD||u.tempId, u.useCDPars)`），useCD 只是共享 key（0 ⇒ 用 tempId）。
   *  官服口径：I0050001 硬肉干 = 5500，初级治疗药水 = 30000；只有这 13 行有值。 */
  useCDPars: number;
  quality: number;
  packageType: number;
  cmd: string;
  par: string;
  des: string;
}

const file = new URL('../../data/config/ItemData.txt', import.meta.url).pathname;
const table = new Map<string, ItemDef>();
let loaded = false;

function load(): void {
  if (loaded) return;
  loaded = true;
  const lines = readFileSync(file, 'utf8').split('\n');
  if (lines.length < 3) return;
  const idx = new Map<string, number>();
  lines[0].split('`').forEach((h, i) => idx.set(h, i));
  const num = (cols: string[], k: string) => Number(cols[idx.get(k) ?? -1] ?? 0) || 0;
  for (let i = 2; i < lines.length; i++) {
    const cols = lines[i].split('`');
    const tempId = cols[idx.get('tempId')!];
    if (!tempId) continue;
    table.set(tempId, {
      tempId,
      name: cols[idx.get('name')!] ?? '',
      mainType: num(cols, 'mainType'),
      subType: num(cols, 'subType'),
      needLv: num(cols, 'needLv'),
      canUse: num(cols, 'canUse'),
      canBatch: num(cols, 'canBatch'),
      useCD: num(cols, 'useCD'),
      useCDPars: num(cols, 'useCDPars'),
      quality: num(cols, 'quality'),
      packageType: num(cols, 'packageType'),
      // 使用效果：命令名在 basicMP1Id 列，参数在 basicMP1Par 列（cmd 列在多数道具里是空的）
      cmd: cols[idx.get('basicMP1Id')!] ?? '',
      par: cols[idx.get('basicMP1Par')!] ?? '',
      des: cols[idx.get('des')!] ?? '',
    });
  }
}

export function getItem(tempId: string): ItemDef | null {
  load();
  return table.get(tempId) ?? null;
}

/** 返回该道具使用后能恢复的 HP（没有就 0）。`ItemRecoveryHp` 的 par 是 `min,max`。 */
export function healOf(def: ItemDef): number {
  if (def.cmd !== 'ItemRecoveryHp' || !def.par) return 0;
  const [a, b] = def.par.split(',').map((x) => Number(x));
  if (!Number.isFinite(a)) return 0;
  if (!Number.isFinite(b) || b < a) return a;
  return a + Math.floor(Math.random() * (b - a + 1));
}

/** `ItemRecoveryHpBuff` 的 par 是 `duration,interval,?,hpPerTick`，这里折算成即时总量（简化的持续回复）。 */
export function buffHealOf(def: ItemDef): number {
  if (def.cmd !== 'ItemRecoveryHpBuff' || !def.par) return 0;
  const parts = def.par.split(',').map((x) => Number(x));
  const [duration, interval, , per] = parts;
  if (!duration || !interval || !per) return 0;
  return Math.floor(duration / interval) * per;
}
