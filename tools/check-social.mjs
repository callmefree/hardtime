// tools/check-social.mjs —— 好友/黑名单去假数据的离线单元探针（第 223 轮）
// 只测 server/src/modules/social/logic.ts 的纯逻辑：旧对象数组兼容、假 id 过滤、去重、幂等清洗、真实资料拼装。
import { bindSocial, blacklistIds, buildBuilder, cleanupSocial, friendIds, friendPayloadOf, isLegacyFakeId, normalize } from '../server/src/modules/social/logic.ts';

let pass = 0; const fails = [];
const ck = (name, cond) => { if (cond) { pass++; console.log('ok  ' + name); } else { fails.push(name); console.log('FAIL ' + name); } };
const p = (id, extra = {}) => ({ id, name: 'N' + id, lv: 10, vocation: 1, sex: 0, ...extra });

// 1. 未绑定 resolveHook：只做格式归一，不做存在性过滤
const a = p('a');
ck('undefined -> []', friendIds(a).length === 0);
ck('undefined 不创建字段', !('friends' in a));
const b = p('b');
b.friends = [{ id: 'x1' }, { id: 'x2' }, 'x1', 'b', 'f-npc-1', 'f-demo-y', '  x3  ', ''];
const ids = friendIds(b);
ck('旧对象数组转 id', ids.includes('x1') && ids.includes('x2') && ids.includes('x3'));
ck('去重/去自己/去假 id/去空串', ids.length === 3 && !ids.includes('b') && !ids.includes('f-npc-1') && !ids.includes('f-demo-y') && !ids.includes(''));
ck('trim 后写回', Array.isArray(b.friends) && b.friends.every((x) => typeof x === 'string'));
ck('cleanup 幂等（第二次 changed=false）', cleanupSocial(b).changed === false);

// 2. 绑定 resolveHook 后：指向已删玩家的 id 被过滤
const known = { x1: p('x1'), x2: p('x2') };
bindSocial((id) => known[id], () => new Set(['x1']));
const c = p('c');
c.friends = ['x1', 'x2', 'ghost'];
// 必须先 cleanup 再读 friendIds：读路径自己会归一化，会把 ghost 提前清掉、removed 就看不到了
const cleaned = cleanupSocial(c);
const cids = friendIds(c);
ck('存在性过滤：只留 world.byId 命中的', cids.length === 2 && cids.includes('x1') && cids.includes('x2') && !cids.includes('ghost'));
ck('cleanup 报告 removed 含 ghost', cleaned.removed.includes('ghost'));
ck('cleanup 第二次 changed=false', cleanupSocial(c).changed === false);

// 3. 黑名单同构 + 黑名单不清好友
const d = p('d');
d.friends = ['x1'];
d.blacklist = ['x2', 'f-npc-9'];
ck('blacklist 归一', JSON.stringify(blacklistIds(d)) === JSON.stringify(['x2']));
ck('blacklist 不影响 friends', friendIds(d).includes('x1'));
const eBad = p('e');
eBad.friends = 'bad';
ck('非数组 friends -> []', friendIds(eBad).length === 0);

// 4. 资料拼装只用真实字段
const me = p('me', { lv: 52, guild: { name: 'G' } });
const pay = friendPayloadOf(me, new Set(['me']));
ck('id/name/lv 来自 PlayerRecord', pay.id === 'me' && pay.name === 'Nme' && pay.lv === 52);
ck('zhanli = 1000 + lv*20', pay.zhanli === 1000 + 52 * 20);
ck('guildName 来自 guild.name', pay.guildName === 'G');
ck('isOnLine 来自在线集', pay.isOnLine === 1 && friendPayloadOf(me, new Set()).isOnLine === 0);
ck('serverId 固定 1 且头像空串（无真实来源，不编造）', pay.serverId === '1' && pay.touxiang === '');
ck('buildBuilder 未知 id 返回 null', buildBuilder('ghost', new Set()) === null);
ck('buildBuilder 命中返回真实资料', buildBuilder('x1', new Set(['x1']))?.id === 'x1');
ck('isLegacyFakeId 只命中旧前缀', isLegacyFakeId('f-npc-1') && isLegacyFakeId('f-demo-y') && isLegacyFakeId('g-apply-1') && !isLegacyFakeId('pm3test2'));

console.log(fails.length ? 'SOCIAL_PROBE FAIL ' + fails.join(' | ') : 'SOCIAL_PROBE OK pass=' + pass + ' fail=0');
process.exit(fails.length ? 1 : 0);
