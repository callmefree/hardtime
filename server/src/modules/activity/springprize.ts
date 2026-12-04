/**
 * 第 113 轮：春节转盘 SpringPrizeDrawDlg 族（738 / 740 / 741 / 742）
 *
 * 四个号都是 hot-only，由 client-hot/SpringPrizeDrawDlg.ts 单点消费：
 *   738 (bodyless) 面板刷新 -> ZhuanPanInfo（prize 盘面 + 大奖 id + 轮次）
 *   740 IdMsg{str:大奖id} 换大奖动作 -> IdMsg（客户端 sendMsg 不读响应，仅占位回包）
 *   741 (bodyless) 重置/清盘动作 -> IntMsg{it}（S2C_741 有 addEvent 消费，触发 onResetZhuanPan）
 *   742 IntMsg{it:格子pos} 抽奖动作 -> IdMsg{str:奖励id}（sendMsgCallBack 回调读 str）
 *
 * 全部只读占位、无存档：转盘结果/大奖状态不落 p，仅回合法结构让客户端渲染不崩。
 * 配置表：SpringZhuanPanData.txt (id/pos/type/weight/award/verNum) 提供 pos 集合；
 *         activityOpenTimeData.chunjie_huodong.endtime 提供 hdEndTime（秒，客户端读表自行倒计时）。
 *
 * 载荷不变量（protobufjs defaults:false）：
 *  1. prize.list (IntStrMsg[]) 必须 >=1 行：onSetPrizeInfo 直接 for(const e of t) 建 Map，
 *     空数组解码为 undefined 会抛 TypeError。用 verNum=0 的盘面 pos 生成行，
 *     strValue 一律留空（未开奖态），使 isAllDraw=prizeCfg.every(awardId!="") 恒 false。
 *  2. bigRewardId=""：onShowZhuanPan 有 if(i.bigRewardId) 守卫，空串走「加奖项」态，
 *     不会拿空 id 去查 SpringZhuanPanPrizeData 后取 award[0] 崩掉。
 *  3. 742 必须回带 str 字段的 IdMsg（不能只回 code）：回调 code==0 分支读 t.str 当奖励 id；
 *     回空串时 onShowPrize 的 getData("") 返回 null，有 t&&i.init 守卫，安全。
 *  4. 738/741 是 bodyless（msgmap 无 req），handler 收 _d；号在 resp 表内，属合法 handler。
 *  5. 740/742 的 resp 仅在 MessageProto 枚举出现，client-hot 无 S2C_740/S2C_742 业务引用，
 *     不计入「已下发」口径（与第 107 轮 1344、第 108 轮 2145 同理）。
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

/** 春节活动结束时间（秒，字符串）；客户端 getSvrTimeSecond() 比较，无 ms/sec 陷阱。 */
function hdEndTime(): string {
  const row = readTable('activityOpenTimeData').find((r) => String(r.id ?? '') === 'chunjie_huodong');
  return String(row?.endtime ?? '');
}

/** 盘面格子：verNum=0 的 pos 集合，恒 >=1 行；strValue 留空表示未开奖。 */
function prizeRows(): Array<{ intValue: number; strValue: string }> {
  const all = readTable('SpringZhuanPanData');
  const base = all.filter((r) => String(r.verNum ?? '') === '0');
  const src = base.length > 0 ? base : all;
  const rows = src.map((r) => ({ intValue: Number(r.pos ?? 0) || 0, strValue: '' }));
  return rows.length > 0 ? rows : [{ intValue: 1, strValue: '' }];
}

/** 738 面板刷新：ZhuanPanInfo。 */
export function zhuanPanPayload() {
  const end = hdEndTime();
  return {
    prize: { list: prizeRows(), hdEndTime: end },
    bigRewardId: '',
    curLun: 1,
    hdEndTime: end,
  };
}

/** 740 换大奖 / 742 抽奖回包：IdMsg{str}。占位回空串，客户端有 getData 守卫。 */
export function prizeIdPayload(_d: unknown) {
  return { str: '' };
}

/** 741 重置回包：IntMsg{it}。客户端 onResetZhuanPan 忽略 it，仅重置本地 UI。 */
export function zhuanPanResetPayload() {
  return { it: 0 };
}
