/**
 * 第 112 轮：愚人节寻宝 AprilFoolsXunBaoView 族（909 / 910 / 912 / 913 / 914）
 *
 * 五个号共用 XunBaoInfo 回包，结构与服务端先例 server/src/activities.ts actXunBaoPayload (1851) 同构。
 * 全部只读占位、无存档：
 *   909 (bodyless) 面板刷新 -> XunBaoInfo
 *   910 IdMsg{str:配置id} 累计箱领取（占位不落档） -> XunBaoInfo
 *   912 Int2Msg{it1:1|10,it2:skipFlag} 抽取（占位） -> XunBaoInfo
 *   913 IntMsg{it} 九宫格继续抽 -> XunBaoInfo
 *   914 (bodyless) 继续 -> XunBaoInfo
 *
 * 配置表：
 *   AprilFoolsXunBaoData.txt (id/count/item/verNum) 生成 leijiReward 档位 id；
 *   AprilFoolsConstData.txt (geZiCountMax=9) 生成 xunBaoNineGridInfo 行数。
 *
 * 载荷不变量（protobufjs defaults:false）：
 *  1. leijiReward (IntStrMsg[]) 必须 >=5 行且每行 intValue != 2：客户端
 *     AprilFoolsXunBaoView.onShowAward 用 leijiReward.slice(0,5).every(x=>2==x.intValue) 判满档，
 *     且 renderItem 用 find(x=>x.strValue==cfg.id) 匹配配置 id。
 *  2. xunBaoNineGridInfo (IntStrMsg[]) 必须 >=1 行（geZiCountMax=9 给 9 行）：
 *     AprilFoolsDrawAwardView.refresh 用 filter/find/setData，空数组渲染不出九宫格。
 *  3. items (ItemInfo[]) 留空数组：客户端 items&&items.length>0 才弹 ShowRewardView，
 *     空数组让流程停在抽卡面板（且 protobufjs defaults:false 下解码为 undefined，守卫已存在）。
 *  4. 909/914 是 bodyless（msgmap 无 req），handler 收 _d，不臆造请求字段。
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
    const txt = readFileSync(new URL('../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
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

/** 累计箱档位 id（AprilFoolsXunBaoData.verNum=0 的 10 档），恒 >=5 行。 */
function leijiRows() {
  const all = readTable('AprilFoolsXunBaoData');
  const zero = all.filter((r) => String(r.verNum ?? '') === '0');
  const src = zero.length >= 5 ? zero : (all.length >= 5 ? all : []);
  const ids = src.length ? src.map((r) => String(r.id ?? '')) : ['1', '2', '3', '4', '5'];
  return ids.slice(0, 10).map((id) => ({ intValue: 0, strValue: id }));
}

/** 九宫格行数（AprilFoolsConstData.geZiCountMax=9），恒 >=1 行。 */
function gridRows() {
  const cfg = readTable('AprilFoolsConstData').find((r) => String(r.key ?? '') === 'geZiCountMax');
  const n = Math.max(1, Math.min(81, Number(cfg?.value ?? 9) || 9));
  const rows = [];
  for (let i = 0; i < n; i++) rows.push({ intValue: i, strValue: '' });
  return rows;
}

/** 909/910/912/913/914 共用的 XunBaoInfo 只读占位回包。 */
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
