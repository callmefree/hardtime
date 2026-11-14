/** 社交：好友列表（单机模式下的演示数据 + 玩家添加/删除） */
import type { FriendRecord, PlayerRecord } from './store.ts';

/** 单机演示好友：没有真实玩家在线，用固定档案让 UI 有内容可渲染 */
export const DEMO_FRIENDS: FriendRecord[] = [
  { id: 'f-npc-1', name: '夜风行者', lv: 12, vocation: 1, isOnLine: 1, serverId: '1', zhanli: 860 },
  { id: 'f-npc-2', name: '月下独酌', lv: 23, vocation: 2, isOnLine: 0, serverId: '1', zhanli: 2410 },
];

export function ensureFriends(p: PlayerRecord): FriendRecord[] {
  if (!p.friends) p.friends = DEMO_FRIENDS.map((f) => ({ ...f }));
  return p.friends;
}

/** HaoYouBuilder{id,name,lv,guildName,vocation,isOnLine,serverId,currSkillIndex,zhanli,touxiang} */
export function friendPayload(f: FriendRecord) {
  return {
    id: f.id,
    name: f.name,
    lv: f.lv,
    guildName: '',
    vocation: f.vocation,
    isOnLine: f.isOnLine,
    serverId: f.serverId || '1',
    currSkillIndex: 0,
    zhanli: f.zhanli,
    touxiang: '',
  };
}

export function makeFriend(id: string): FriendRecord {
  const known = DEMO_FRIENDS.find((f) => f.id === id);
  if (known) return { ...known };
  return { id, name: `玩家${id.slice(-4)}`, lv: 1, vocation: 1, isOnLine: 1, serverId: '1', zhanli: 100 };
}
