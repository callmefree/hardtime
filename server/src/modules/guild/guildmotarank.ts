// 第 120 轮：跨服公会战伤害榜（1405/1406/1407/1408）只读载荷
// 1405/1407 → GuildMoTaHarmPlayerRankInfo；1406/1408 → GuildMoTaHarmRankInfo。
// 客户端 GuildMoTaJinJiDlg / GuildMoTaRankDlg 的 onShowPersonRank / onShowGuildRank 消费：
//   - guildMoTaHarmRankPlayer / guildHramRank 直接 .sort().setData() → 必须非空
//   - serverId 必须 sN（match(/s(\d+)/)[1] 无守卫，JinJi 版 renderGuildItem 直接解引用）
//   - players 必须是真 ViewPlayer（RankDlg.showGuildTop3 → showPlayer）
//   - 字段拼写照抄：curTouxinag（非 touxiang）/ curTouXiangKuang / myGuilName
import { viewPlayerOf } from '../../core/playerview.ts';

function serverTag(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s) return 's1';
  return /^s\d+$/.test(s) ? s : 's' + s;
}

const PLAYER_NAMES = ['剑影无痕', '烈焰狂歌', '幽夜孤星', '青风逐月', '铁血战魂'];

export function motaHarmPlayerRankPayload(p: any, views: any[]) {
  const rows = views.slice(0, 8).map((v, i) => {
    const m = v?.playerMsg ?? {};
    return {
      id: String(m.id ?? ('harm-p-' + i)),
      name: String(m.name ?? PLAYER_NAMES[i % PLAYER_NAMES.length]),
      lv: Number(m.lv ?? 1),
      fight: Number(m.zhanli ?? m.fight ?? 1000 + i * 100),
      score: 1000 - i * 100,
      rank: i + 1,
      curTouxinag: String(m.touxiangId ?? ''),
      serverId: serverTag(m.serverId),
      kill: 0,
      vocation: Number(m.vocation ?? 0),
      curTouXiangKuang: String(m.touxiangKuangId ?? ''),
      ascriptionSerId: serverTag(m.serverId),
    };
  });
  if (!rows.length) {
    rows.push({
      id: String(p?.id ?? 'harm-self'), name: String(p?.name ?? '魔塔勇士'),
      lv: Number(p?.lv ?? 1), fight: 1000, score: 1000, rank: 1,
      curTouxinag: '', serverId: 's1', kill: 0, vocation: Number(p?.vocation ?? 0),
      curTouXiangKuang: '', ascriptionSerId: 's1',
    });
  }
  return { guildMoTaHarmRankPlayer: rows, myRank: 1, myScore: 1000 };
}

export function motaHarmGuildRankPayload(p: any, views: any[]) {
  const selfServer = serverTag(p?.serverId ?? 1);
  const rows = views.slice(0, 5).map((v, i) => {
    const m = v?.playerMsg ?? {};
    return {
      id: String(m.guildId ?? p?.guild?.id ?? ('harm-g-' + i)),
      name: String(m.guildName ?? p?.guild?.name ?? ('公会' + (i + 1))),
      serverId: serverTag(m.serverId ?? selfServer),
      score: 8000 - i * 500,
      rank: i + 1,
      ceng: Number((p as any)?.mota?.ceng ?? 1),
    };
  });
  if (!rows.length) {
    rows.push({
      id: String(p?.guild?.id ?? 'harm-guild'), name: String(p?.guild?.name ?? '魔塔公会'),
      serverId: selfServer, score: 8000, rank: 1, ceng: 1,
    });
  }
  const players = views.slice(0, 3).map((v) => ({
    ...v,
    playerMsg: { ...(v?.playerMsg ?? {}), serverId: serverTag(v?.playerMsg?.serverId) },
  }));
  if (!players.length && p) {
    players.push(viewPlayerOf(p) as unknown as Record<string, unknown>);
  }
  if (!players.length) {
    players.push({
      playerMsg: { id: 'harm-self', name: '魔塔勇士', lv: 1, serverId: selfServer, vocation: 1 },
      attrs: {}, equipList: [], skillList: [], cpEquipList: [], currEquipUse: 2,
      masterName: '', iszhuzhan: 0, reliveTime: 0, skillQuick: [], currSkillIndex: 0,
    });
  }
  return {
    guildHramRank: rows,
    myRank: 1,
    myScore: 8000,
    myGuilName: String(p?.guild?.name ?? '魔塔公会'),
    myServerId: selfServer,
    myCeng: 1,
    players,
  };
}
