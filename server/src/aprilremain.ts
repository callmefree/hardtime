// 第 149 轮：愚人节活动剩余族 902/904/906/908/911/1862/1863/1865 的只读载荷。
// 与 server/src/activities.ts（901/903/905/907/1851/1856/1861）同族同风格：
// 全部按真实配置表组装、重复字段强制 >=1 行（protobufjs defaults:false 下空 repeated 解码为
// undefined，客户端直接 sort()/setData()/.length 会 TypeError）。不写玩家存档、不直接发奖。
// 全部 HOT-only：OLD 表 msgmap 无这些号，handler 侧统一 ackCode 空帧。

import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96); // 反引号

type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../data/config/' + name + '.txt', import.meta.url), 'utf8')
      .split(String.fromCharCode(13) + String.fromCharCode(10)).join(String.fromCharCode(10));
    const lines = txt.split(String.fromCharCode(10)).filter((l) => l.length > 0);
    if (lines.length >= 3) {
      const cols = lines[0].split(SEP);
      rows = lines.slice(2).map((line) => {
        const cells = line.split(SEP);
        const row: Row = {};
        cols.forEach((c, i) => { row[c] = cells[i] ?? ''; });
        return row;
      });
    }
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

function idsOf(name: string, filter?: (r: Row) => boolean): string[] {
  return readTable(name).filter(filter ?? (() => true)).map((r) => String(r.id ?? '')).filter((s) => s !== '');
}

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** 902 签到奖励领取回执：strs 必须是 AprilFoolsSignedData 的真实 id。 */
export function afSignedStrs(idRaw: string | number | undefined): { id: number; strs: string[] } {
  const all = idsOf('AprilFoolsSignedData', (r) => String(r.verNum ?? '0') === '0');
  const want = String(idRaw ?? '');
  const strs = all.includes(want) ? [want] : (all.length ? all.slice(0, 5) : ['1']);
  return { id: Number(want) || 1, strs };
}

/** 904 通行证/基金奖励：id=0 普通档、id=1 超级档；strs 取对应档次的真实配置 id。 */
export function afPassStrs(it1Raw: number | undefined, it2Raw: number | undefined): { id: number; strs: string[] } {
  const superTier = Number(it1Raw) === 1 || Number(it2Raw) === 1;
  const rows = readTable('AprilFoolsPassData').filter((r) => String(r.verNum ?? '0') === '0');
  const ids = rows.map((r) => String(r.id ?? '')).filter((s) => s !== '');
  return { id: superTier ? 1 : 0, strs: ids.length ? ids : ['1'] };
}

/** 906 礼包购买回执：返回已购次数（只读口径恒 0），回 IntMsg{it}。 */
export function afGiftAck(_typeRaw: number | undefined, _idRaw: string | undefined): { it: number } {
  return { it: 0 };
}

/** 908 兑换是否合法（无 resp，仅判 code）。 */
export function afExchangeValid(idRaw: string | undefined): boolean {
  const id = String(idRaw ?? '');
  return idsOf('AprilFoolsExchangeData').includes(id);
}

/** 1862 砸蛋：按次数从 AprilFoolsEggsData 真实 id 中确定性抽取，strs 必非空。 */
export function afEggsDraw(itRaw: number | undefined): { strs: string[] } {
  const ids = idsOf('AprilFoolsEggsData');
  const n = Math.max(1, Math.min(10, Number(itRaw) || 1));
  if (!ids.length) return { strs: ['1'] };
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(ids[hash32('egg-' + String(itRaw) + '-' + i) % ids.length]);
  return { strs: out };
}

/** 1863 砸蛋累计记录：list 每项对应一个 AprilFoolsEggsData id，intValue 为确定性累计次数。 */
export function afEggsRecord(): { list: { intValue: number; strValue: string }[]; str: string } {
  const ids = idsOf('AprilFoolsEggsData');
  const list = (ids.length ? ids : ['1']).map((id) => ({ intValue: hash32('rec-' + id) % 20, strValue: id }));
  return { list, str: String(list.reduce((n, r) => n + r.intValue, 0)) };
}

/** 1865 源晶礼包回执：回显 id 与「是否流通」标记。 */
export function afYuanJingGift(idRaw: string | undefined, circulateRaw: number | undefined): { intValue: number; strValue: string } {
  return { intValue: Number(circulateRaw) === 1 ? 1 : 0, strValue: String(idRaw ?? '') };
}
