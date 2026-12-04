// 第 121 轮：跨服公会战 GuildMoTa 后续只读族（1410 / 1425 / 1423）载荷
// 1410 → GuildMoTaLog（RiZhiDlg：singleLog[0].guildHramRank 必须含 id===客户端 guildId 的本公会行）
// 1425/1423 直接复用第 120 轮 builder：motaHarmPlayerRankPayload / motaSettlePayload。
import { motaHarmGuildRankPayload } from './guildmotarank.ts';

function serverTag(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s) return 's1';
  return /^s\d+$/.test(s) ? s : 's' + s;
}

/** 1410 GuildMoTaLog：单条日志足够 RiZhiDlg 打开，且本公会行 id 必须等于玩家 guild.id。 */
export function guildMoTaLogPayload(p: any, views: any[]) {
  const guildPayload = motaHarmGuildRankPayload(p, views);
  const gid = String(p?.guild?.id ?? '');
  const selfRow = {
    id: gid || String(guildPayload.guildHramRank?.[0]?.id ?? ''),
    name: String(p?.guild?.name ?? guildPayload.myGuilName ?? ''),
    serverId: serverTag(p?.serverId ?? guildPayload.myServerId),
    score: Number(guildPayload.myScore ?? 0),
    rank: Number(guildPayload.myRank ?? 1),
    ceng: Number((p as any)?.mota?.ceng ?? 1),
  };
  const rows = (guildPayload.guildHramRank ?? []).filter((r: any) => String(r?.id ?? '') !== selfRow.id);
  rows.unshift(selfRow);
  const playerRows = (guildPayload.players ?? []).slice(0, 3).map((v: any, i: number) => {
    const m = v?.playerMsg ?? {};
    return {
      id: String(m.id ?? ('motolog-p-' + i)),
      name: String(m.name ?? '魔塔勇士'),
      lv: Number(m.lv ?? 1),
      fight: Number(m.zhanli ?? 1000 + i),
      score: 1000 - i * 50,
      rank: i + 1,
      curTouxinag: String(m.touxiangId ?? ''),
      serverId: serverTag(m.serverId),
      kill: 0,
      vocation: Number(m.vocation ?? 0),
      curTouXiangKuang: String(m.touxiangKuangId ?? ''),
      ascriptionSerId: serverTag(m.serverId),
    };
  });
  return {
    singleLog: [{
      guildHramRank: rows,
      guildMoTaHarmRankPlayer: playerRows,
      timestamp: String(Date.now()),
    }],
  };
}
