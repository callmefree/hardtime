// 第 115 轮：春节活动巅峰榜 SpringPeakRankSubView 族 2042/2044/2047（只读）。
//
// 客户端 client-hot/SpringPeakRankSubView.ts：
//   2042 {str:rankId} -> DianFengRankInfo，rankId 必须是 hd_chongqian / hd_costgold 原样回显；
//   2044 {str:taskId} 领任务奖 -> 空回包，客户端只认 code==0 再重发 2042；
//   2047 {str:rankId} 礼包按钮 -> 空回包，客户端只认 code==0 再发 2046 + dayUpdate。
// 2044/2047 在 HOT 表里只有 req(IdMsg) 没有 resp，必须走 ctx.push(id,null) 才能
// 既发出 code=0 的空帧（客户端消费）又被 coverage-hot.mjs 计入 s2cSent。
//
// 配置表：SpringLiBaoData / SpringHuodongRankData / SpringHuodongTaskData /
// activityOpenTimeData(chunjie_huodong)。closeTime 必须是毫秒字符串，
// 客户端其它榜单视图用 Number(closeTime) - 1000*getSvrTimeSecond() 做倒计时。
// 榜单行必须非空（SpringManager.dealMsg_2042 直接遍历 n.rankList）；
// topData 必须非空（refreshTopThree 会 .find + 读 playerMsg.name）。
import fs from 'node:fs';

const SEP = '\u0060';
const tableCache: Record<string, string[][]> = {};

function readTable(name: string): string[][] {
  if (tableCache[name]) return tableCache[name];
  const url = new URL('../data/config/' + name + '.txt', import.meta.url);
  const text = fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
  const rows = text.split('\n').filter((l) => l.length > 0).slice(2).map((l) => l.split(SEP));
  tableCache[name] = rows;
  return rows;
}

const RANK_IDS = ['hd_chongqian', 'hd_costgold'];

function normRankId(raw: unknown): string {
  const s = String(raw ?? '');
  return RANK_IDS.includes(s) ? s : RANK_IDS[0];
}

/** SpringHuodongRankData：index/hdId/rank/num/rewards，rank 形如 "1,1" 或 "10,20"。 */
function springBands(rankId: string): Array<{ lo: number; hi: number; num: number }> {
  const out: Array<{ lo: number; hi: number; num: number }> = [];
  for (const r of readTable('SpringHuodongRankData')) {
    if (String(r[1] ?? '') !== rankId) continue;
    const parts = String(r[2] ?? '').split(',').map((x) => Number(x));
    const lo = parts[0];
    const hi = parts.length > 1 ? parts[1] : lo;
    if (!Number.isInteger(lo) || !Number.isInteger(hi)) continue;
    out.push({ lo, hi, num: Number(r[3] ?? 0) || 0 });
  }
  out.sort((a, b) => a.lo - b.lo);
  return out;
}

/** SpringHuodongTaskData 首个任务 id；客户端 showTaskAward 用 taskId 直接 getData。 */
function springTaskId(rankId: string): string {
  for (const r of readTable('SpringHuodongTaskData')) {
    if (String(r[1] ?? '') === rankId && String(r[0] ?? '')) return String(r[0]);
  }
  return '';
}

/** 春节活动结束时间（秒 -> 毫秒）。 */
function springCloseMs(now: number): string {
  for (const r of readTable('activityOpenTimeData')) {
    if (String(r[0] ?? '') === 'chunjie_huodong') {
      const sec = Number(r[3] ?? 0);
      if (Number.isFinite(sec) && sec > 0) return String(sec * 1000);
    }
  }
  return String(now + 86400000);
}

/** DianFengRankInfo：全部只读，领取状态/我的排名都保持未领取、未上榜。 */
export function springRankPayload(rawRankId: unknown, now = Date.now()) {
  const rankId = normRankId(rawRankId);
  const bands = springBands(rankId);
  const rankList = bands.map((b, i) => ({
    rank: b.lo,
    name: '',
    score: String(b.num),
    touxiang: '',
    touxiangKuangId: '',
    id: 'sp-rank-' + rankId + '-' + i + '-' + b.lo,
  }));
  // 真机榜单未上榜时 topData 仍需要有占位，客户端 refreshTopThree 会 .find 并读 playerMsg.name。
  const topData = [1, 2, 3].map((rank) => ({
    rank,
    playerMsg: {
      lv: 1,
      id: 'sp-top-' + rankId + '-' + rank,
      name: '玩家' + rank,
      touxiangId: '',
      touxiangKuangId: '',
      serverId: '1',
    },
  }));
  return {
    topData,
    closeTime: springCloseMs(now),
    nextRankId: '',
    myUpRank: 0,
    myUpRankName: '',
    myUpRankScore: '',
    myRank: -1,
    myScore: '0',
    taskId: springTaskId(rankId),
    taskScore: '0',
    rankList,
    rankId,
    taskStatus: 0,
  };
}
