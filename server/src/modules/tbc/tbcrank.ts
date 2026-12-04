/** 第 119 轮：TBC 轮制排行榜 1662（归纳榜）/ 1665（钓鱼榜）。
 *  两个号共用响应 GuiNaRankInfo，直接复用 server/src/mt.ts 的 mtFavorRank
 *  （self + 4 名确定性合成对手，rank>=1、diaoyuRank>=1，rankplayer 非空）。
 *  仅在未登录（ctx.player 为空）时给一条同构占位，避免客户端 .setData/.length 崩溃。 */
import { mtFavorRank } from '../shared/activity/mt.ts';
import type { PlayerRecord } from '../../core/store.ts';

const FALLBACK = () => ({
  rankplayer: [{
    id: 'tbc-rank-1', rank: 1, name: '玩家', lv: 1,
    curTouxiang: '', vocation: 1, time: '0', touXiangKuang: '',
  }],
  diaoyuRank: 1,
  diaoyuSorce: 0,
});

export function tbcGuiNaRankPayload(p: PlayerRecord | null | undefined) {
  return p ? mtFavorRank(p, '', '1') : FALLBACK();
}
