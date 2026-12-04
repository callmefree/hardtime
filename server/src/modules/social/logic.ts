/** 社交：好友/黑名单只存真实玩家 id；HaoYouBuilder 一律从 PlayerRecord 现算（第 223 轮去假数据）。 */
import type { PlayerRecord } from '../../core/store.ts';
import { zhanliOf } from '../../core/playerview.ts';

export type PlayerResolver = (id: string) => PlayerRecord | undefined;
export type OnlineIds = () => Set<string>;

let resolveHook: PlayerResolver | null = null;
let onlineHook: OnlineIds | null = null;

/** index.ts 启动时绑定 world.byId 与 liveCtxs；单元测试可不绑定（此时不按「玩家是否存在」过滤）。 */
export function bindSocial(resolve: PlayerResolver, online: OnlineIds): void {
  resolveHook = resolve;
  onlineHook = online;
}

export function resolvePlayer(id: string): PlayerRecord | undefined {
  return resolveHook ? resolveHook(id) : undefined;
}

export function onlineIds(): Set<string> {
  return onlineHook ? onlineHook() : new Set<string>();
}

/** 兼容旧存档：friends 曾是 FriendRecord[]，现在只存 id。 */
function idOf(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (v && typeof v === 'object') {
    const id = (v as { id?: unknown }).id;
    if (typeof id === 'string') return id.trim();
  }
  return '';
}

/** 第 218-221 轮的演示/探针 id；真实玩家 id 不会命中这些前缀。 */
const LEGACY_FAKE = /^(?:f-npc-|f-demo-|g-apply-)/;
export function isLegacyFakeId(id: string): boolean { return LEGACY_FAKE.test(id); }

/** 第 224 轮：好友申请入向台账与 friends/blacklist 同构（只存真实玩家 id）。 */
export type SocialKey = 'friends' | 'blacklist' | 'friendApplyIn';

function rawList(p: PlayerRecord, key: SocialKey): unknown {
  return (p as unknown as Record<string, unknown>)[key];
}

function normalizeWithChange(p: PlayerRecord, key: SocialKey): { ids: string[]; changed: boolean } {
  const raw = rawList(p, key);
  const arr = Array.isArray(raw) ? raw : [];
  const out: string[] = [];
  const seen = new Set<string>();
  let changed = raw !== undefined && !Array.isArray(raw);
  for (const item of arr) {
    const id = idOf(item);
    if (typeof item !== 'string' || id !== item) changed = true;
    if (!id || id === p.id || isLegacyFakeId(id) || seen.has(id)) { changed = true; continue; }
    if (resolveHook && !resolveHook(id)) { changed = true; continue; }
    seen.add(id);
    out.push(id);
  }
  if (arr.length !== out.length) changed = true;
  if (changed) (p as unknown as Record<string, unknown>)[key] = out;
  return { ids: out, changed };
}

/** 把 p[key] 归一成真实、去重、非自己的玩家 id；旧对象数组/假 id 会在这里被清掉。 */
export function normalize(p: PlayerRecord, key: SocialKey): string[] {
  return normalizeWithChange(p, key).ids;
}

export function friendIds(p: PlayerRecord): string[] { return normalize(p, 'friends'); }
export function blacklistIds(p: PlayerRecord): string[] { return normalize(p, 'blacklist'); }
/** 入向申请：把 p 加为好友的人（按申请时间先后，去重、剔除自己/假 id/已删玩家）。 */
export function friendApplyIds(p: PlayerRecord): string[] { return normalize(p, 'friendApplyIn'); }

/**
 * 371 记一条入向申请到 target 的台账（幂等）。
 * 返回 true 表示台账真的变了，调用方据此 world.save()；已是好友/自己/重复 一律 false。
 */
export function pushFriendApply(target: PlayerRecord, fromId: string): boolean {
  const from = String(fromId ?? '').trim();
  if (!from || from === target.id) return false;
  if (friendIds(target).includes(from)) return false;
  const list = friendApplyIds(target);
  if (list.includes(from)) return false;
  list.push(from);
  (target as unknown as Record<string, unknown>).friendApplyIn = list;
  return true;
}

/** 375 处理完一条申请后从台账移除（同意/拒绝都算处理）；返回台账里是否真有这条。 */
export function takeFriendApply(p: PlayerRecord, fromId: string): boolean {
  const from = String(fromId ?? '').trim();
  if (!from) return false;
  const list = friendApplyIds(p);
  const i = list.indexOf(from);
  if (i < 0) return false;
  list.splice(i, 1);
  (p as unknown as Record<string, unknown>).friendApplyIn = list;
  return true;
}

function idsOfRaw(p: PlayerRecord, key: SocialKey): string[] {
  const raw = rawList(p, key);
  return Array.isArray(raw) ? raw.map(idOf).filter(Boolean) : [];
}

/**
 * 惰性、幂等清洗：不遍历世界、不启动迁移；调用方在登录时调用一次，changed 才 world.save()。
 * removed 只用于日志（假 id、指向已删玩家的 id、重复项等）。
 */
export function cleanupSocial(p: PlayerRecord): { changed: boolean; removed: string[] } {
  const before = [...idsOfRaw(p, 'friends'), ...idsOfRaw(p, 'blacklist'), ...idsOfRaw(p, 'friendApplyIn')];
  const f = normalizeWithChange(p, 'friends');
  const b = normalizeWithChange(p, 'blacklist');
  const a = normalizeWithChange(p, 'friendApplyIn');
  const keep = new Set([...f.ids, ...b.ids, ...a.ids]);
  const removed = [...new Set(before.filter((id) => !keep.has(id)))];
  return { changed: f.changed || b.changed || a.changed, removed };
}

/** HaoYouBuilder 的 10 个字段；全部来自真实 PlayerRecord，没有快照/默认假名。 */
export function friendPayloadOf(t: PlayerRecord, online: Set<string>) {
  return {
    id: t.id,
    name: t.name,
    lv: t.lv,
    guildName: t.guild?.name ?? '',
    vocation: t.vocation,
    isOnLine: online.has(t.id) ? 1 : 0,
    serverId: '1',
    currSkillIndex: 0,
    zhanli: zhanliOf(t),
    touxiang: '',
  };
}

/** 按 id 现查；玩家不存在返回 null（调用方 flatMap 跳过，绝不补假档案）。 */
export function buildBuilder(id: string, online: Set<string> = onlineIds()) {
  const t = resolvePlayer(id);
  return t ? friendPayloadOf(t, online) : null;
}
