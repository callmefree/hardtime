// server/src/guildminehex.ts — 第 122 轮 GuildMine Hex 后半族 2002/2014 payload
// 战报 / 结算面板只读查询：服务端没有 Hex 战场本体（1988–1990 / 2019–2022），
// 这里按当前矿场周期与玩家公会态合成稳定的只读数据，保证客户端四个面板能打开、渲染、无空数组崩溃。
// 第 133 轮起 Hex 战场本体的核心号（1994/2000/2009/2010/2019/2020/2021/2025/2026）由 server/src/hexfield.ts 承担，
// 1988–1990 建筑同步 / 1991 队伍同步 / 1993·1997·1998 行军仍未实现。
import type { PlayerRecord } from '../../core/store.ts';
import { gmGuildRows, type GmCtxView } from './guildmine.ts';

const hash32 = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
};

const sN = (tag: number | string | null | undefined): string => {
  const m = String(tag ?? '').match(/s(\d+)/);
  return m ? 's' + String(Number(m[1])) : 's1';
};

/** S2C_2002 GuildMineBattleList：战报 Hero 需 roleInfo.accountId/serverId 与 teamData.birthSerId */
export function gmBattleLogPayload(c: GmCtxView) {
  const week = c.weekKey;
  const now = c.now;
  const selfId = String(c.p?.id ?? '');
  const selfAccount = String(c.p?.accountId ?? selfId);
  const selfServer = sN((c.p as any)?.serverId ?? 1);
  const logs = [];
  for (let idx = 0; idx < 3; idx++) {
    const battleTime = now - (idx + 1) * 3600_000 + (hash32(week + 't' + idx) % 600_000);
    const mine = idx === 0;
    const roleData = [
      { damageCount: 12000 + (hash32(week + idx + 'a') % 30000), hurtCount: 2000 + (hash32(week + idx + 'b') % 9000), cureCount: 0, playerId: selfId, name: c.p?.name || '矿工', vocation: c.p?.vocation ?? 1, battleScore: 100 + (hash32(week + idx + 'c') % 400) },
      { damageCount: 8000 + (hash32(week + idx + 'd') % 20000), hurtCount: 3000 + (hash32(week + idx + 'e') % 8000), cureCount: 0, playerId: 'gm-foe-0', name: '矿工1号', vocation: 2, battleScore: 60 + (hash32(week + idx + 'f') % 300) },
    ];
    const member = (i: number) => ({
      touXiang: String((c.p as any)?.touXiang ?? ''),
      guildId: c.guild?.id || 'gm-guild',
      guildFlagId: '1',
      guildName: c.guild?.name || '我的公会',
      name: i === 0 ? (c.p?.name || '矿工') : '矿工1号',
      // 客户端 HexRiZhiDlg 用 roleInfo.serverId === playerData.preName 找自己；
      // 登录名是 `.名字`，preName 为空串，因此自己行的 serverId 必须是空串。
      serverId: i === 0 ? '' : 's2',
      playerId: i === 0 ? selfId : 'gm-foe-0',
      accountId: i === 0 ? selfAccount : 'gm-foe-0',
    });
    const teamData = [
      { roleData, win: mine ? 1 : 0, roleInfo: member(0), curAlive: 1, type: 1, birthSerId: selfServer, accountId: selfAccount, isBomb: 0 },
      { roleData: roleData.slice(1), win: mine ? 0 : 1, roleInfo: member(1), curAlive: 0, type: 2, birthSerId: 's2', accountId: 'gm-foe-0', isBomb: 0 },
    ];
    logs.push({ teamData, battleTime, buildingId: 'gm-building-' + String((idx % 3) + 1), id: 'gm-battle-' + week + '-' + String(idx) });
  }
  return { battleLogs: logs };
}

/** S2C_2014 GuildMineEndInfo：结算面板 guildInfo.serverId.match(/s(\d+)/) 无判空 */
export function gmEndPayload(c: GmCtxView) {
  const self = c.guild ? { id: c.guild.id, name: c.guild.name, lv: c.guild.lv } : null;
  const rows = gmGuildRows(self, c.weekKey);
  const mine = (self && rows.find((r) => r.guildId === self.id)) || rows[0];
  return {
    guildInfo: {
      rank: mine.rank, name: mine.name, icon: mine.icon || '', lv: mine.lv, score: mine.score,
      serverId: mine.serverId, guildFlagId: mine.guildFlagId || '1', guildId: mine.guildId, isEliminated: mine.isEliminated,
    },
    count: Math.max(1, c.signCount),
  };
}
