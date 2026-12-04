/**
 * 第 114 轮：国庆寻宝 ElevenXunBaoView 族（1441 / 1442 / 1443 / 1444 / 1445）
 *
 * 五号共用 XunBaoInfo 回包，与第 112 轮 AprilFools 寻宝（909/910/912/913/914）同构。
 * 全部只读占位、无存档：
 *   1441 (bodyless) 面板刷新 -> XunBaoInfo
 *   1442 IdMsg{str:配置id} 累计箱领取（占位不落档） -> XunBaoInfo
 *   1443 Int2Msg{it1:1|10,it2:skipFlag} 抽取（占位） -> XunBaoInfo
 *   1444 IntMsg{it} 九宫格格子 -> XunBaoInfo
 *   1445 (bodyless) 继续 -> XunBaoInfo
 *
 * 配置表：
 *   ElevenZhuanPanData.txt (id`count`item) 生成 leijiReward 档位 id；
 *   ElevenConstData.txt (geZiCountMax=9) 生成 xunBaoNineGridInfo 行数。
 *
 * 载荷不变量（protobufjs defaults:false）：
 *  1. leijiReward (IntStrMsg[]) 必须 >=5 行且每行 intValue != 2：客户端
 *     ElevenXunBaoView.onShowAward 用 leijiReward.slice(0,5).every(x=>2==x.intValue) 判满档，
 *     且 renderItem 用 find(x=>x.strValue==cfg.id) 匹配配置 id。
 *  2. xunBaoNineGridInfo (IntStrMsg[]) 必须 >=1 行（geZiCountMax=9 给 9 行）：
 *     ElevenDrawAwardView.refresh 用 filter/find/setData，空数组渲染不出九宫格。
 *  3. items (ItemInfo[]) 留空数组：客户端 items&&items.length>0 才弹 ShowRewardView。
 *  4. 1441/1445 是 bodyless（msgmap 无 req），handler 收 _d。
 *  5. 五号 resp 均为 XunBaoInfo，统一 ctx.send(id,payload,0,uuid)，code 必须 0。
 */
import { readFileSync } from 'node:fs';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

/** 累计箱档位 id（ElevenZhuanPanData.id，恒 >=5 行，intValue 恒 !=2 表示未满档）。 */
function leijiRows() {
  const all = readTable('ElevenZhuanPanData');
  const ids = all.length
    ? all.map((r) => String(r.id ?? '')).filter((x) => x !== '')
    : ['1', '2', '3', '4', '5'];
  const src = ids.length >= 5 ? ids : ['1', '2', '3', '4', '5'];
  return src.slice(0, 10).map((id) => ({ intValue: 0, strValue: id }));
}

/** 九宫格行数（ElevenConstData.geZiCountMax=9），恒 >=1 行。 */
function gridRows() {
  const cfg = readTable('ElevenConstData').find((r) => String(r.key ?? '') === 'geZiCountMax');
  const n = Math.max(1, Math.min(81, Number(cfg?.value ?? 9) || 9));
  const rows = [];
  for (let i = 0; i < n; i++) rows.push({ intValue: i, strValue: '' });
  return rows;
}

/** 1441/1442/1443/1444/1445 共用的 XunBaoInfo 只读占位回包。 */
export function xunBaoPayload() {
  return {
    xunBaoSumCount: 0,
    leijiReward: leijiRows(),
    xunBaoState: 0,
    baoXiangCount: 0,
    baoXiangQuality: 0,
    xunBaoDouble: 0,
    xunBaoNineGridInfo: gridRows(),
    items: [],
    starLv: 0,
    starNum: 0,
    freeCount: 3,
  };
}
