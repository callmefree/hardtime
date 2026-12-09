// 藏品（图鉴）表：CangPinData.txt 是静态卡表，CangPinLvData.txt 是升级消耗/成长。
// 客户端把 CardInfo.uuid 当「卡 id」用（CangPinJihuoDlg: getData(CangPinData, cardData.uuid)）。
import { readFileSync } from 'node:fs';

export interface CardDef {
  id: string;
  name: string;
  type: number;
  quality: number;
  playerLv: number;
  iconId: string;
  equipId: string;
  /** 词条 key 列表，如 ['quanNengVal','hpVal'] */
  attrs: string[];
  attrPars: number[];
  maxVal: number;
}

let cached: { all: CardDef[]; byId: Map<string, CardDef>; byEquipId: Map<string, CardDef> } | null = null;
const url = (name: string) => new URL(`../../../data/config/${name}`, import.meta.url).pathname;

function splitRows(file: string): { cols: Map<string, number>; rows: string[][] } {
  const lines = readFileSync(url(file), 'utf8').split('\n');
  const cols = new Map<string, number>();
  lines[0].split('`').forEach((h, i) => cols.set(h.trim(), i));
  const rows: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    const f = lines[i].split('`');
    if (f[0]) rows.push(f);
  }
  return { cols, rows };
}

export function loadCards(): { all: CardDef[]; byId: Map<string, CardDef>; byEquipId: Map<string, CardDef> } {
  if (cached) return cached;
  const { cols, rows } = splitRows('CangPinData.txt');
  const at = (f: string[], k: string) => f[cols.get(k) ?? -1] ?? '';
  const all: CardDef[] = [];
  for (const f of rows) {
    const attrs = at(f, 'magicAttrs1').split(';').filter(Boolean);
    const pars = at(f, 'magicAttrsPars1').split(';').map((x) => Number(x) || 0);
    all.push({
      id: at(f, 'id'),
      name: at(f, 'name'),
      type: Number(at(f, 'type')) || 0,
      quality: Number(at(f, 'quality')) || 0,
      playerLv: Number(at(f, 'playerLv')) || 0,
      iconId: at(f, 'iconId'),
      equipId: at(f, 'Equipid'),
      attrs,
      attrPars: pars,
      maxVal: Number(at(f, 'maxVal').split(';')[0]) || 0,
    });
  }
  const byId = new Map(all.map((c) => [c.id, c]));
  // r377 Batch 19K：Equipid → 卡 的反查索引。入包路径手里只有道具 tempId（I0110101），
  // 要补推 S2C_84 必须先反查卡 id；CangPinData 的 Equipid 全表无重复（1229/1229 唯一）。
  const byEquipId = new Map(all.filter((c) => c.equipId).map((c) => [c.equipId, c]));
  cached = { all, byId, byEquipId };
  return cached;
}

export function getCard(id: string): CardDef | null {
  return loadCards().byId.get(id) ?? null;
}

/** 按藏品道具 tempId（CangPinData.Equipid）反查卡定义；不是藏品道具则 null。 */
export function getCardByEquipId(equipId: string): CardDef | null {
  return loadCards().byEquipId.get(equipId) ?? null;
}

/**
 * r377 Batch 19K：组装增量下发用的 S2C_84 CardInfo（uuid = 卡 id）。
 *
 * **只发 uuid/status/lv/star/verNum 五个字段**，与官服 20261124-s1 seq 3494 帧
 * `0a0531303030381001180020003800`（uuid=10008 status=1 lv=0 star=0 verNum=0）逐字节一致。
 * CardInfo 的 num(5)/sum(6) 是 string，官服帧里根本不出现：多发会让编码多出
 * `2a00`/`3200` 两段空串，与样本不符；客户端 CardInfo 的消费点（NetClient S2C_84 →
 * CangManager.getCangpinByTempId）也只读 uuid/status/lv/star/verNum，不读这两个字段。
 *
 * verNum 恒发 0：客户端 NetClient 的 S2C_84 用 `t.verNum` 当 cangPinMap 的桶键，
 * 读取侧 getCangpinByTempId 默认用 cangpinVerNum（经典页 = 0），发 0 才与登录时
 * S2C_49 灌进 bucket 0 的那份快照同桶。
 */
export function cardInfoOf(
  cardId: string,
  status: number,
  lv: number,
  star: number,
  verNum = 0,
): { uuid: string; status: number; lv: number; star: number; verNum: number } {
  return { uuid: cardId, status, lv, star, verNum };
}

/** 组装下发给 S2C_4 的 CardInfo 列表（uuid 用卡 id）。
 * status 语义：0 未获得 / 1 可激活（背包里有对应藏品道具 IE…）/ 2 已激活。
 * `owned` 是背包里所有道具的 tempId 集合，用来推断 status 1。 */
export function cardsPayload(
  state: Record<string, { status?: number; lv?: number; star?: number; num?: number }>,
  owned?: Set<string>,
) {
  const { all } = loadCards();
  return all.map((c) => {
    const s = state[c.id];
    const status = s?.status === 2 ? 2 : owned?.has(c.equipId) ? 1 : 0;
    return {
      uuid: c.id,
      status,
      lv: s?.lv ?? 0,
      star: s?.star ?? 0,
      ...(s?.num ? { num: String(s.num) } : {}),
    };
  });
}

/** 藏品升级消耗：CangPinLvData 里 (id, lv) 唯一，`costItem` 形如 `I0030001,20`，`costCurrency` 形如 `10002,300`。 */
export interface LvCost {
  items: { tempId: string; count: number }[];
  currencies: { id: number; count: number }[];
  attrs: { key: string; vals: number[] }[];
}
let lvCache: Map<string, LvCost> | null = null;

export function lvCostOf(cardId: string, lv: number): LvCost | null {
  if (!lvCache) {
    lvCache = new Map();
    const { cols, rows } = splitRows('CangPinLvData.txt');
    const at = (f: string[], k: string) => f[cols.get(k) ?? -1] ?? '';
    for (const f of rows) {
      const key = `${at(f, 'id')}@${Number(at(f, 'lv')) || 0}`;
      const items = at(f, 'costItem').split(',').filter(Boolean);
      const cur = at(f, 'costCurrency').split(',').filter(Boolean);
      const keys = at(f, 'mainMagic').split(';').filter(Boolean);
      const v0 = at(f, 'mainMagicVal').split(';').map(Number);
      const v1 = at(f, 'mainMagicVal1').split(';').map(Number);
      lvCache.set(key, {
        items: items.length >= 2 ? [{ tempId: items[0], count: Number(items[1]) || 0 }] : [],
        currencies: cur.length >= 2 ? [{ id: Number(cur[0]), count: Number(cur[1]) || 0 }] : [],
        attrs: keys.map((k, i) => ({ key: k, vals: [v0[i] || 0, v1[i] || 0] })),
      });
    }
  }
  return lvCache.get(`${cardId}@${lv}`) ?? null;
}

/** 藏品升星消耗：CangPinXingData 里 (id, star, verNum)，costEquip 形如 IE02000001,1;I0030007,20。 */
export interface StarCost {
  items: { tempId: string; count: number }[];
  currencies: { id: number; count: number }[];
}
let starCache: Map<string, StarCost> | null = null;

function parsePairs(raw: string): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const part of String(raw ?? '').split(';')) {
    const seg = part.trim().split(',');
    if (seg.length < 2) continue;
    const id = seg[0].trim();
    const n = Number(seg[1]) || 0;
    if (id && n > 0) out.push([id, n]);
  }
  return out;
}

export function starCostOf(cardId: string, star: number, verNum = 0): StarCost | null {
  if (!starCache) {
    starCache = new Map();
    const { cols, rows } = splitRows('CangPinXingData.txt');
    const at = (f: string[], k: string) => f[cols.get(k) ?? -1] ?? '';
    for (const f of rows) {
      const id = at(f, 'id').trim();
      const s = Number(at(f, 'star')) || 0;
      const ver = Number(at(f, 'verNum')) || 0;
      if (!id) continue;
      const items = parsePairs(at(f, 'costEquip')).map(([tempId, count]) => ({ tempId, count }));
      const currencies = parsePairs(at(f, 'costCurrency')).map(([cid, count]) => ({ id: Number(cid) || 0, count })).filter((x) => x.id > 0);
      starCache.set(`${id}@${s}@${ver}`, { items, currencies });
    }
  }
  const hit = starCache.get(`${cardId}@${star}@${verNum}`);
  if (hit) return hit;
  return verNum !== 0 ? (starCache.get(`${cardId}@${star}@0`) ?? null) : null;
}
