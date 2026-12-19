/**
 * 公会全局共享（第 71 轮）。修正旧模型「p.guild 每玩家各自一份独立对象」导致的跨连接不可见：
 * - 进程内 registry 保存每个 guildId 的唯一 canon 对象；
 * - rechainGuilds 在 World load 后把各玩家 p.guild 重链到同一 canon 引用；
 * - 审批真玩家时用 approveIntoGuild 把 world.byId 拿到的 PlayerRecord.guild 指向 canon，
 *   因 enterRole 的 ctx.player 与 world.byId 是同一对象引用，另一条连接立即共享；
 * - world.save() 会把 canon 序列化进每个成员的 guild 字段，重启后 rechain 再合并（内容恒等）。
 * 纯逻辑模块：只依赖 store.ts / guild.ts 的类型与 memberOfPlayer，不 import index.ts，避免循环依赖。
 */
import type { PlayerRecord } from '../../core/store.ts';
import { zhanliOf } from '../../core/playerview.ts';
import { memberOfPlayer, type GuildMember } from './guild.ts';

type PGuild = NonNullable<PlayerRecord['guild']>;
type Apply = { id: string; name: string; lv: number; zhanli: number; vocation: number; touxiang: string };

export interface GuildStateLike extends PGuild {}

const registry = new Map<string, PGuild>();

/** load 后调用：按 guild.id 把各玩家 p.guild 收敛到同一 canon 对象引用。 */
export function rechainGuilds(players: PlayerRecord[]): number {
  let linked = 0;
  for (const p of players) {
    if (!p.guild) continue;
    const canon = registry.get(p.guild.id);
    if (canon) { p.guild = canon; linked += 1; }
    else registry.set(p.guild.id, p.guild);
  }
  return linked;
}

/** 第 221 轮：清掉历史存档里的演示申请者（旧 DEMO_APPLY，id g-apply-1）。
 * 它既可能留在 applies（申请列表），也可能已被 251 批成 members 里的伪成员。返回清理过的帮派数。 */
const LEGACY_DEMO_APPLY_ID = 'g-apply-1';
export function sanitizeLegacyGuilds(players: PlayerRecord[]): number {
  let cleaned = 0;
  for (const p of players) {
    const g = p.guild;
    if (!g) continue;
    let touched = false;
    if (Array.isArray(g.applies)) {
      const keep = g.applies.filter((a) => a?.id !== LEGACY_DEMO_APPLY_ID);
      if (keep.length !== g.applies.length) { g.applies = keep; touched = true; }
    }
    if (Array.isArray(g.members)) {
      const keep = g.members.filter((m) => m?.id !== LEGACY_DEMO_APPLY_ID);
      if (keep.length !== g.members.length) { g.members = keep; touched = true; }
    }
    if (touched) cleaned += 1;
  }
  return cleaned;
}

export function registerGuild(g: PGuild): void { registry.set(g.id, g); }
export function dropGuild(id: string): void { registry.delete(id); }
export function findGuild(id: string): PGuild | undefined { return registry.get(id); }
export function allGuilds(): PGuild[] { return [...registry.values()]; }
export function registrySize(): number { return registry.size; }
export function resetRegistry(): void { registry.clear(); }

export interface GuildPeer {
  connId: number;
  player: PlayerRecord | null;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

/** 收件人：liveCtxs 里 player.guild.id 命中的连接 + extra，按 connId 去重、排除无 player 的连接。 */
export function guildPeers<T extends GuildPeer>(all: Iterable<T>, guildId: string, extra: Iterable<T> = []): T[] {
  const seen = new Set<number>();
  const out: T[] = [];
  for (const c of all) {
    if (!c.player || c.player.guild?.id !== guildId) continue;
    if (seen.has(c.connId)) continue;
    seen.add(c.connId); out.push(c);
  }
  for (const c of extra) {
    if (seen.has(c.connId)) continue;
    seen.add(c.connId); out.push(c);
  }
  return out;
}

/** 真玩家申请入会：写入 canon.applies（去重、已入会或已申请则否）。 */
export function applyToGuild(g: PGuild, applicant: PlayerRecord): boolean {
  if (applicant.guild) return false;
  g.applies ??= [];
  if (g.applies.some((a: Apply) => a.id === applicant.id)) return false;
  if (g.members.some((m: GuildMember) => m.id === applicant.id)) return false;
  // batch63：申请列表战力迁到 zhanliOf（含装备），与成员列表/角色面板同源；旧值 1000+lv*20 漏装备。
  g.applies.push({ id: applicant.id, name: applicant.name, lv: applicant.lv, zhanli: zhanliOf(applicant), vocation: applicant.vocation, touxiang: '' });
  return true;
}

export function cancelApply(g: PGuild, id: string): void {
  g.applies = (g.applies ?? []).filter((a: Apply) => a.id !== id);
}

/** 审批真玩家：移出申请、以真实属性加入成员、把 applicant.guild 指向 canon（跨连接共享的关键）。 */
export function approveIntoGuild(g: PGuild, applicant: PlayerRecord): boolean {
  g.applies = (g.applies ?? []).filter((a: Apply) => a.id !== applicant.id);
  // 新入会的是普通成员（rank 4）；rank 1/2 = 会长/副会长，才拥有报名、布阵、审批等管理权
  if (!g.members.some((m: GuildMember) => m.id === applicant.id))
    g.members.push({ ...memberOfPlayer(applicant), rank: 4 });
  applicant.guild = g;
  return true;
}

/** 退出：从 canon.members 移除、断链；返回是否空会（可 dropGuild）。 */
export function quitGuild(g: PGuild, player: PlayerRecord): boolean {
  g.members = g.members.filter((m: GuildMember) => m.id !== player.id);
  player.guild = undefined;
  return g.members.length === 0;
}

/** BangPaiListResp{list[BangPaiList]}：供 253 公会列表发现。字段 bangPaiName 必须与 proto 一致。 */
export function guildListBody(guilds: PGuild[], nameFilter = '', autoOnly = false) {
  const rows = guilds
    .filter((g) => !autoOnly || (g.auto ?? 1) === 1)
    .filter((g) => !nameFilter || g.name.includes(nameFilter))
    .map((g) => ({
      id: g.id, name: g.name, lv: g.lv, bangPaiName: g.name, count: g.members.length,
      status: 0, lastTime: '', limitLv: g.limitLv ?? 10, invitername: '', auto: g.auto ?? 1, vocation: 0,
    }));
  return { list: rows };
}