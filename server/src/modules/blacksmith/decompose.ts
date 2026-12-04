// 第 164 轮：装备分解 Decompose 族 59 / 60 / 66（铁匠铺 DecomposeDlg / DecomposeGoodsPreDlg）
//   59 DecomposeReq{repeated string items}  -> 无 resp（客户端 sendMsg，不回调）：确认分解
//   60 DecomposeSet{qualityInfo,isHigtScore,isBind,isUnlockedHuanhuaEquip,isMonengEquip} -> 无 resp：保存自动分解设置
//   66 DecomposeReq{items} -> IntStrMsgList{repeated IntStrMsg list, hdEndTime}：分解材料预览
// 旧表（proto/msgmap.json）59/60 只有 req 类型、66 连 req/resp 都没有，因此 66 在旧表只回空 ack。
// 材料来自 EquipsData.txt 的 decompose 列（形如 `I0100001,1`，多段用 ; 分隔）。
// 客户端 DecomposeGoodsPreDlg.updateView 对 t.list 直接读 .length，空 repeated 会 TypeError，
// 所以预览为空时回 code=-1（客户端回调有 0==e 守卫），成功时 list 至少 1 行。
import { readFileSync } from 'node:fs';

const SEP = '\u0060';

export interface DecRow {
  tempId: string;
  name: string;
  quality: number;
  /** [[材料 id, 数量], ...] */
  materials: [string, number][];
}

const cache = new Map<string, DecRow | null>();
let loaded = false;
let index: Map<string, { quality: number; materials: [string, number][] }> | null = null;

function parseMaterials(raw: string): [string, number][] {
  const out: [string, number][] = [];
  for (const seg of raw.split(';')) {
    const t = seg.trim();
    if (!t) continue;
    const parts = t.split(',');
    const id = (parts[0] ?? '').trim();
    const n = Number(parts[1] ?? 0) || 0;
    if (!id || n <= 0) continue;
    out.push([id, n]);
  }
  return out;
}

function loadIndex(): Map<string, { quality: number; materials: [string, number][] }> {
  if (index) return index;
  index = new Map();
  try {
    const txt = readFileSync(new URL('../../../data/config/EquipsData.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n');
    const head = (lines[0] ?? '').split(SEP);
    const iTemp = head.indexOf('tempId');
    const iQual = head.indexOf('quality');
    const iDec = head.indexOf('decompose');
    if (iTemp < 0 || iDec < 0) return index;
    for (let i = 2; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const cols = line.split(SEP);
      const tempId = cols[iTemp] ?? '';
      if (!tempId) continue;
      const materials = parseMaterials(cols[iDec] ?? '');
      if (materials.length === 0) continue;
      index.set(tempId, { quality: Number(cols[iQual] ?? 0) || 0, materials });
    }
  } catch {
    /* 缺表时按不可分解处理 */
  }
  loaded = true;
  return index;
}

/** 某件装备的分解产出；不可分解返回 null（结果按 tempId 缓存）。 */
export function decOf(tempId: string): DecRow | null {
  if (!loaded || cache.size === 0) loadIndex();
  if (cache.has(tempId)) return cache.get(tempId) ?? null;
  const hit = loadIndex().get(tempId);
  if (!hit) {
    cache.set(tempId, null);
    return null;
  }
  const row: DecRow = { tempId, name: tempId, quality: hit.quality, materials: hit.materials };
  cache.set(tempId, row);
  return row;
}

/** 聚合一组装备的分解产出（按材料 id 累加，顺序稳定）。 */
export function decAggregate(tempIds: string[]): { strValue: string; intValue: number }[] {
  const sum = new Map<string, number>();
  for (const tid of tempIds) {
    const row = decOf(tid);
    if (!row) continue;
    for (const [id, n] of row.materials) sum.set(id, (sum.get(id) ?? 0) + n);
  }
  return [...sum.entries()].map(([id, n]) => ({ strValue: id, intValue: n }));
}

/** 66：分解材料预览载荷（IntStrMsgList）。 */
export function decPreviewPayload(tempIds: string[]) {
  return { list: decAggregate(tempIds), hdEndTime: '' };
}

/**
 * r322 Stage 1（P0-6）：分解守卫（纯函数，便于单测）。
 *
 * 客户端只按「自动分解设置」在本地筛一遍，**服务端必须自己挡**：装备一旦分解成材料不可恢复，
 * 而 `C2S_59` 的 items 是客户端自由填的 uuid 数组（改包 / 旧版客户端 / 连点都能越过本地筛选）。
 * 四类禁分解：
 *   ① `worn`   —— 已穿（bag 2 bodyEquip1 / 3 bodyEquip2）
 *   ② `locked` —— 上锁（ItemRecord.lock>0，客户端锁图标）
 *   ③ `gem`    —— 镶过宝石（宝石台账 `p.baoshi` 里出现过该 uuid）
 *   ④ `forge`  —— 精造过（stone>0）或升过星（star>0），拆了等于白烧材料
 * 返回 null = 可以分解；否则返回原因码（调用方只跳过该件，其余照分解）。
 */
export function decGuardReason(
  it: { uuid: string; bag?: number; lock?: number; stone?: number; star?: number },
  gemLedger = '',
): 'worn' | 'locked' | 'gem' | 'forge' | null {
  const bag = Number(it.bag ?? 0);
  if (bag === 2 || bag === 3) return 'worn';
  if (Number(it.lock ?? 0) > 0) return 'locked';
  if (gemLedger && gemLedger.includes(String(it.uuid))) return 'gem';
  if (Number(it.stone ?? 0) > 0 || Number(it.star ?? 0) > 0) return 'forge';
  return null;
}

export interface DecCommitResult {
  ok: boolean;
  removed: string[];
  materials: { strValue: string; intValue: number }[];
  reason?: string;
}

/**
 * 59：确认分解。items 是客户端选中的装备 uuid；只处理本人背包里真实存在、且 EquipsData 有 decompose 行的装备。
 * 返回被移除的装备与其材料产出，调用方负责入包与回执。
 */
export function decCommit(
  items: { uuid: string; tempId: string }[],
  uuids: string[],
): DecCommitResult {
  const removed: string[] = [];
  const tempIds: string[] = [];
  for (const uuid of uuids) {
    const it = items.find((x) => x.uuid === uuid);
    if (!it) continue;
    if (!decOf(it.tempId)) continue;
    if (removed.includes(uuid)) continue;
    removed.push(uuid);
    tempIds.push(it.tempId);
  }
  if (removed.length === 0) return { ok: false, removed, materials: [], reason: 'no-item' };
  return { ok: true, removed, materials: decAggregate(tempIds) };
}