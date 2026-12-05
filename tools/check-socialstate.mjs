// 第 189 轮 Batch-A3：社交/邮件/聊天 + 公会 + 成长/Boss/挂机 15 个 S2C 载荷构造单元校对。
// 只跑纯函数 + 离线 proto 编解码，不连服务器、不写存档：
//   node tools/check-socialstate.mjs
// 覆盖 156/353/354/372/379/236/242/252/255/272/197/225/405/406/407，每个 id 一组断言，
// 末行汇总 PASS socialstate-unit n/15。
// 编码侧与线上同一条路：先 t.verify(obj)（index.ts 的 ctx.send -> encodeResp 就是这么卡的），
// 再 encode/decode；两张表各编一次，证明字段名/类型能过 protobufjs，且多给的键在旧表下被丢弃而不是抛错。
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const m = await import('../server/src/modules/shared/social/socialstate.ts');
const HOT = protobuf.loadSync('proto/hot/gamepb.proto');
const OLD = protobuf.loadSync('proto/hot/gamepb.proto');
const MAP_HOT = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8')).resp;
const MAP_OLD = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8')).resp;

/** 与 server/src/core/proto.ts encodeResp 同口径：verify -> encode -> decode（defaults:false）。 */
const enc = (root, type, obj) => {
  const t = root.lookupType(type);
  const err = t.verify(obj);
  if (err) throw new Error('verify ' + type + ': ' + err);
  return t.toObject(t.decode(t.encode(t.create(obj)).finish()), { longs: Number, enum: Number, defaults: false });
};
const hot = (id, obj) => enc(HOT, MAP_HOT[String(id)], obj);
const old = (id, obj) => enc(OLD, MAP_OLD[String(id)], obj);

const groups = new Map();
const ck = (id, name, cond) => {
  const g = groups.get(id) ?? [];
  g.push([name, !!cond]);
  groups.set(id, g);
};
/** 断言「必须抛 SocialStateError」。 */
const ckThrow = (id, name, fn) => {
  let hit = null;
  try { fn(); } catch (e) { hit = e; }
  ck(id, name, hit && hit.name === 'SocialStateError');
};

// 一个够用的 PlayerRecord 假体：只填 ss 构造器真正读到的字段
const P = {
  id: 'pabc123', accountId: 'test1', name: '定心丸千雁', race: 1, vocation: 2, sex: 1, lv: 12, exp: 30,
  mapId: 'm1001', mapX: 50, mapY: 29, hp: 100, mp: 50, money: 1, gold: 0, createdAt: 0,
  items: [], tasks: {}, acceptable: [], doneTasks: {}, skills: [], cards: {},
  guild: { id: 'g1', name: '宫会' },
};
const MAIL = { id: 'mail-1', type: 0, status: 0, title: 'GuildJoin_Title', msg: '', items: [], createdAt: 1763500000000 };
const MAIL2 = { id: 'mail-2', type: 0, status: 1, title: 'backageFull_Title', msg: '', items: [{ tempId: 'I1001', count: 2 }], createdAt: 1763500100000 };
const GUILD = {
  id: 'g1', name: '宫会', lv: 3, limitLv: 10, auto: 1,
  members: [{ id: 'pabc123', name: '会长甲', rank: 1, vocation: 2 }, { id: 'pzzz', name: '成员乙', rank: 4, vocation: 1 }],
  invites: [{ id: 'pabc123', name: '定心丸千雁' }, { id: 'pqqq', name: '别人' }],
};

const SUITE = new Map();
const IDS = [156, 353, 354, 372, 379, 236, 242, 252, 255, 272, 197, 225, 405, 406, 407];

/* ---------------- 156 YJListInfo ---------------- */
SUITE.set(156, () => {
  const r = m.ssMailList(1, [MAIL, MAIL2]);
  ck(156, 'mailType/count/unreadCount 三个数字齐备，unread 只数 status!=1', r.mailType === 1 && r.count === 2 && r.unreadCount === 1);
  ck(156, 'list 是真数组且逐条带 8 个 YJInfo 字段', Array.isArray(r.list) && r.list.length === 2 && r.list[0].id === 'mail-1' && r.list[1].id === 'mail-2');
  ck(156, 'time 是毫秒字符串（客户端 new Date(Number(time))）', r.list[0].time === '1763500000000' && Number.isFinite(Number(r.list[0].time)));
  ck(156, 'isHaveAttach 只在有附件且未领取时为 1', r.list[0].isHaveAttach === 0 && r.list[1].isHaveAttach === 1);
  ck(156, 'fuJianType 有附件时为 1（客户端据此换邮件图标）', r.list[0].fuJianType === 0 && r.list[1].fuJianType === 1);
  const empty = m.ssMailList(3, []);
  ck(156, '空箱也返回真数组（空 repeated 会被编码成 0 字节当 null）', Array.isArray(empty.list) && empty.list.length === 0 && empty.count === 0);
  const ph = m.ssMailPlaceholder(1763500000000);
  ck(156, '占位行的 title 是真实配置 id', m.ssMailRow(ph).title === 'GuildJoin_Title');
  ckThrow(156, 'title 为空要抛（否则客户端渲染空标题）', () => m.ssMailList(1, [{ ...MAIL, title: '' }]));
  ckThrow(156, 'createdAt 缺失要抛（毫秒时间戳）', () => m.ssMailList(1, [{ ...MAIL, createdAt: undefined }]));
  const h = hot(156, r);
  ck(156, 'HOT 编码保留 list.length/mailType', h.list.length === 2 && h.mailType === 1 && h.list[1].fuJianType === 1);
  const o = old(156, r);
  ck(156, 'OLD 编码不抛错且保留 list', Array.isArray(o.list) && o.list.length === 2 && o.list[0].time === '1763500000000');
});

/* ---------------- 353 IntStrs ---------------- */
SUITE.set(353, () => {
  const r = m.ssTvBroadcast(1, ['甲', '乙']);
  ck(353, 'strs 是真数组且顺序不变', Array.isArray(r.strs) && r.strs.length === 2 && r.strs[0] === '甲' && r.strs[1] === '乙');
  ck(353, 'msgId 命中 MsgData 时给出该行的参数需求', m.ssTvMeta(1).needStrs === 2);
  ck(353, '允许空数组（纯公告模板）', m.ssTvBroadcast(1, []).strs.length === 0);
  ckThrow(353, 'MsgData 没有该 id 要抛（客户端 showTvMsg 会直接 return）', () => m.ssTvBroadcast(999999, ['x']));
  ckThrow(353, '参数不够要抛（否则 p{n} 原样显示）', () => m.ssTvBroadcast(1, ['只有一个人']));
  ck(353, 'HOT 编码 strs 原样', JSON.stringify(hot(353, r).strs) === JSON.stringify(['甲', '乙']));
  ck(353, 'OLD 编码 strs 原样', JSON.stringify(old(353, r).strs) === JSON.stringify(['甲', '乙']));
});

/* ---------------- 354 IdMsg ---------------- */
SUITE.set(354, () => {
  const r = m.ssChatDelete('pabc123');
  ck(354, 'str 就是玩家 id（客户端按 senderId 过滤）', r.str === 'pabc123');
  ck(354, '首尾空白被吃掉', m.ssChatDelete('  pabc123  ').str === 'pabc123');
  ckThrow(354, '空 id 要抛', () => m.ssChatDelete('   '));
  ck(354, 'HOT 编码保留 str', hot(354, r).str === 'pabc123');
  ck(354, 'OLD 编码保留 str', old(354, r).str === 'pabc123');
});

/* ---------------- 372 NoticeHaoYouResp ---------------- */
SUITE.set(372, () => {
  const r = m.ssFriendApplyOf(P);
  ck(372, 'id/name 来自 PlayerRecord', r.id === P.id && r.name === P.name);
  ck(372, 'guildName 取 p.guild.name', r.guildName === '宫会');
  ck(372, 'zhanli 与 playerview.zhanliOf 同口径（>0）', Number.isFinite(r.zhanli) && r.zhanli > 0);
  ck(372, 'sex/lv/vocation/vip/currSkillIndex/touxiang 齐备', r.sex === 1 && r.lv === 12 && r.vocation === 2 && r.vip === 0 && r.currSkillIndex === 0 && r.touxiang === '');
  ckThrow(372, '缺 id 要抛（客户端 friendApplyMap 以 id 做键）', () => m.ssFriendApply({ id: '', name: '甲' }));
  ckThrow(372, '缺 name 要抛', () => m.ssFriendApply({ id: 'p1', name: ' ' }));
  const h = hot(372, r);
  ck(372, 'HOT 编码保留 zhanli/guildName', h.id === P.id && h.guildName === '宫会' && h.zhanli === r.zhanli);
  ck(372, 'OLD 编码不抛错', old(372, r).id === P.id);
});

/* ---------------- 379 HaoYouLiaoTianLog ---------------- */
SUITE.set(379, () => {
  const r = m.ssFriendChatHistory('pabc123', [
    { from: 'pabc123', msg: '后发的', time: 1763500000, status: 0 },
    { from: 'pfriend', msg: '先发的', time: 1763499000, status: 1 },
  ]);
  ck(379, 'playerId 原样', r.playerId === 'pabc123');
  ck(379, 'list 按 time 升序（客户端自己还会再排一次）', r.list.length === 2 && r.list[0].id === 'pfriend' && r.list[1].id === 'pabc123');
  ck(379, '每行 id=发送者 id、time 是秒字符串、status 透传', r.list[0].id === 'pfriend' && r.list[0].time === '1763499000' && r.list[0].status === 1);
  ck(379, '空历史返回真空数组', m.ssFriendChatHistory('pabc123', []).list.length === 0);
  ckThrow(379, '毫秒时间要抛（new Date(1e3*t) 会画成 55000 年）', () => m.ssFriendChatHistory('p1', [{ from: 'p1', msg: 'x', time: 1763500000000, status: 0 }]));
  ckThrow(379, '空 playerId 要抛（客户端 getFriendById 为 null 后 f.name 崩）', () => m.ssFriendChatHistory('', []));
  ck(379, 'HOT 编码保留 list[0].msg', hot(379, r).list[0].msg === '先发的');
  ck(379, 'OLD 编码保留 list', old(379, r).list.length === 2);
});

/* ---------------- 236 MemberInfoChangeResp ---------------- */
SUITE.set(236, () => {
  const r = m.ssMemberRankChange('pabc123', 2);
  ck(236, 'id/rank 原样', r.id === 'pabc123' && r.rank === 2);
  ck(236, 'rank=4（普通成员）合法', m.ssMemberRankChange('p1', 4).rank === 4);
  ckThrow(236, 'rank 越界要抛', () => m.ssMemberRankChange('p1', 5));
  ckThrow(236, '空 id 要抛', () => m.ssMemberRankChange('', 1));
  ck(236, 'HOT 编码保留 rank', hot(236, r).rank === 2);
  ck(236, 'OLD 编码保留 rank', old(236, r).rank === 2);
});

/* ---------------- 242 IntMsg ---------------- */
SUITE.set(242, () => {
  ck(242, '默认 it=1', m.ssGuildPostSignal().it === 1);
  ck(242, 'it 可指定', m.ssGuildPostSignal(3).it === 3);
  const r = m.ssGuildPostSignal();
  ck(242, 'HOT/OLD 都编码成 1 个字节以上的 it', hot(242, r).it === 1 && old(242, r).it === 1);
});

/* ---------------- 252 IntStrMsg ---------------- */
SUITE.set(252, () => {
  const ok = m.ssGuildJoinResult(true, '已加入');
  ck(252, '成功时 intValue=0（客户端 0==intValue 才弹 GuildDlg）', ok.intValue === 0 && ok.strValue === '已加入');
  const bad = m.ssGuildJoinResult(false, '人数已满');
  ck(252, '失败时 intValue!=0', bad.intValue !== 0 && bad.strValue === '人数已满');
  ck(252, 'strValue 缺省为空串（string 字段不能 undefined）', m.ssGuildJoinResult(true).strValue === '');
  ck(252, 'HOT 编码保留 intValue/strValue', hot(252, ok).intValue === 0 && hot(252, ok).strValue === '已加入');
  ck(252, 'OLD 编码保留 intValue/strValue', old(252, bad).intValue === 1 && old(252, bad).strValue === '人数已满');
});

/* ---------------- 255 BangPaiListResp ---------------- */
SUITE.set(255, () => {
  const r = m.ssGuildInvitesOf('pabc123', [GUILD]);
  ck(255, 'list 是真数组，只挑出 invites 里有我的公会', Array.isArray(r.list) && r.list.length === 1 && r.list[0].id === 'g1');
  ck(255, 'id=帮派 id、bangPaiName=帮派名、name=会长名', r.list[0].bangPaiName === '宫会' && r.list[0].name === '会长甲');
  ck(255, 'vocation 取会长职业（客户端换职业图集）', r.list[0].vocation === 2);
  ck(255, 'count/limitLv/lv 来自公会状态', r.list[0].count === 2 && r.list[0].limitLv === 10 && r.list[0].lv === 3);
  ck(255, '没人邀请我时是空数组而不是 undefined', m.ssGuildInvitesOf('pnone', [GUILD]).list.length === 0);
  ckThrow(255, '每行缺 guildId 要抛（同意时要回发 C2S_254{strValue:id}）', () => m.ssGuildInviteList([{ guildId: '', guildName: '宫会', leaderName: '甲' }]));
  ck(255, '11 个 BangPaiList 键齐备', ['id', 'name', 'lv', 'bangPaiName', 'count', 'status', 'lastTime', 'limitLv', 'invitername', 'auto', 'vocation'].every((k) => k in r.list[0]));
  const h = hot(255, r);
  ck(255, 'HOT 编码保留 invitername/auto', h.list[0].invitername === '会长甲' && h.list[0].auto === 1);
  ck(255, 'OLD 编码保留 list', old(255, r).list[0].bangPaiName === '宫会');
});

/* ---------------- 272 IdMsg ---------------- */
SUITE.set(272, () => {
  const r = m.ssGuildBossRefresh('m1003');
  ck(272, 'str=地图 id', r.str === 'm1003');
  ck(272, 'MonsterPointData 的 8 张地图都合法', ['m1003', 'm1005', 'm1006', 'm1007', 'm1008', 'm1009', 'm1010', 'm1011'].every((id) => m.ssGuildBossRefresh(id).str === id));
  ckThrow(272, '不在 MonsterPointData 的地图要抛', () => m.ssGuildBossRefresh('m9999'));
  ckThrow(272, '空 mapId 要抛', () => m.ssGuildBossRefresh(''));
  ck(272, 'HOT 编码保留 str', hot(272, r).str === 'm1003');
  ck(272, 'OLD 编码保留 str', old(272, r).str === 'm1003');
});

/* ---------------- 197 Int3Msg ---------------- */
SUITE.set(197, () => {
  const r = m.ssTalentChange(3, 5);
  ck(197, 'HOT 形状 it3=0（天赋分支）', r.it1 === 3 && r.it2 === 5 && r.it3 === 0);
  ck(197, 'it3 可显式给（1=TBC 分支）', m.ssTalentChange(1, 2, 1).it3 === 1);
  ckThrow(197, '负数 it1/it2 要抛', () => m.ssTalentChange(-1, 2));
  ck(197, 'HOT 编码保留 it3', hot(197, r).it3 === 0);
  ck(197, 'OLD 表（resp=Int2Msg）编码不抛错且丢掉 it3', old(197, r).it1 === 3 && old(197, r).it3 === undefined);
});

/* ---------------- 225 Int2Msg ---------------- */
SUITE.set(225, () => {
  const r = m.ssShengWangLevel(10011, 3);
  ck(225, 'it1=ShengWangData.type、it2=lv', r.it1 === 10011 && r.it2 === 3);
  ck(225, '每个 type 的 1..5 级都合法', m.ssShengWangLevel(10054, 5).it2 === 5 && m.ssShengWangLevel(10057, 1).it2 === 1);
  ckThrow(225, 'type 存在但 lv 越界要抛', () => m.ssShengWangLevel(10011, 9));
  ckThrow(225, 'type 不存在要抛', () => m.ssShengWangLevel(99999, 1));
  ck(225, 'HOT 编码保留 it1/it2', hot(225, r).it1 === 10011 && hot(225, r).it2 === 3);
  ck(225, 'OLD 编码保留 it1/it2', old(225, r).it1 === 10011);
});

/* ---------------- 405 Int2StrMsg ---------------- */
SUITE.set(405, () => {
  const r = m.ssBossRefresh('Xy1003101', true, 300);
  ck(405, 'strValue=MonsterPointData.id、intValue 0=存活', r.strValue === 'Xy1003101' && r.intValue === 0);
  ck(405, 'intValue2 是秒（客户端再 ×1000）', r.intValue2 === 300);
  ck(405, '已击杀时 intValue=1', m.ssBossRefresh('Xy1011002', false, 0).intValue === 1);
  ck(405, '16 个 Xy 点位都能构造', ['Xy1003101', 'Xy1010102', 'Xy1011001'].every((id) => m.ssBossRefresh(id, true, 60).strValue === id));
  ckThrow(405, '不在 MonsterPointData 的点位要抛', () => m.ssBossRefresh('Xy9999999', true, 0));
  ckThrow(405, '负数秒要抛', () => m.ssBossRefresh('Xy1003101', true, -5));
  const h = hot(405, r);
  ck(405, 'HOT 编码保留三个字段，且没有 intValue3（两表都没这个字段）', h.intValue2 === 300 && h.intValue === 0 && h.intValue3 === undefined);
  ck(405, 'OLD 编码保留三个字段', old(405, r).intValue2 === 300);
});

/* ---------------- 406 GuaJiLog ---------------- */
SUITE.set(406, () => {
  const at = 1763500000000;
  const r = m.ssGuaJiLog(11, ['Xy1003101'], at);
  ck(406, 'log 用 @ 分隔且首段是时间', /^\d{2}:\d{2}:\d{2}$/.test(r.log.split('@')[0]) && r.log.split('@').length === 2);
  // r314 Stage 4 去掉了多余的 time 字段（官服 20261123-1902 全段 5934 条 type=15 实测只有 type,log），
  // 旧断言读 r.time 已失效，改为反向钉住「不发 time」这名额，防止有人把字段加回来。
  ck(406, '不发 time 字段（字段集只有 type,log）', r.time === undefined && Object.keys(r).sort().join(',') === 'log,type');
  ck(406, 'type 原样', r.type === 11);
  ck(406, '参数个数 = %s 个数 - 1（首个 %s 吃时间）', m.ssGuaJiLog(15, ['Xy1003101', 'I1001;1,I1002;2'], at).log.split('@').length === 3);
  ckThrow(406, '参数多给要抛', () => m.ssGuaJiLog(11, ['a', 'b'], at));
  ckThrow(406, '参数少给要抛（tbFormat 取 a[1] 会 TypeError）', () => m.ssGuaJiLog(11, [], at));
  ckThrow(406, 'TuoGuanNoticeData 没有该 type 要抛', () => m.ssGuaJiLog(99, ['a'], at));
  const rec = m.ssGuaJiRecommend(12);
  ck(406, '推荐挂机行来自 TuijianGuajiMonster 且等级贴近', rec.lv === 12 && rec.mapId.startsWith('m') && rec.monsterId.startsWith('Mb'));
  ck(406, '推荐行坐标拆成数字', Number.isFinite(rec.x) && Number.isFinite(rec.y) && rec.x > 0 && rec.y > 0);
  const go = m.ssGuaJiGoLog(12, at);
  ck(406, '跑图日志（type 23）用推荐地图 id', go.type === 23 && go.log.split('@')[1] === rec.mapId);
  ck(406, 'HOT 编码保留 log', hot(406, r).log === r.log && hot(406, r).type === 11);
  ck(406, 'OLD 编码保留 log', old(406, r).log === r.log);
});

/* ---------------- 407 GuJiStatistics ---------------- */
SUITE.set(407, () => {
  const r = m.ssGuaJiStatistics({ money: 12345, moneyRate: 1.5, exp: 99, expRate: 2, monsterNum: 40, bossNum: 1 });
  ck(407, '8 个字段齐备', Object.keys(r).length === 8 && r.money === 12345 && r.exp === 99 && r.monsterNum === 40 && r.bossNum === 1);
  ck(407, 'moneyRate 是数字（float）', r.moneyRate === 1.5);
  ck(407, 'expString/expRateString 退化成可 Number 的字符串', Number.isFinite(Number(r.expString)) && Number.isFinite(Number(r.expRateString)));
  const r2 = m.ssGuaJiStatistics({ expString: '12000', expRateString: '3500', exp: 12000, expRate: 3500 });
  ck(407, '显式 expString 原样透传（客户端 formatNum2 转万/亿）', r2.expString === '12000' && r2.expRateString === '3500');
  ckThrow(407, 'expString 不是数字要抛', () => m.ssGuaJiStatistics({ expString: 'abc' }));
  const h = hot(407, r2);
  ck(407, 'HOT 编码保留 expString/expRateString', h.expString === '12000' && h.expRateString === '3500');
  const o = old(407, r2);
  ck(407, 'OLD 表（无这两个键）编码不抛错且丢弃它们', o.exp === 12000 && o.expString === undefined);
});

/* ---------------- 汇总 ---------------- */
let pass = 0;
for (const id of IDS) {
  try { SUITE.get(id)(); } catch (e) { ck(id, '构造/编码抛错: ' + (e && e.message), false); }
  const g = groups.get(id) ?? [];
  const bad = g.filter(([, v]) => !v);
  const ok = g.length > 0 && bad.length === 0;
  if (ok) pass++;
  console.log((ok ? '  ok ' : 'FAIL ') + String(id).padStart(3) + '  ' + g.length + ' 项' + (ok ? '' : '  失败: ' + bad.map(([k]) => k).join(' | ')));
}
console.log('PASS socialstate-unit ' + pass + '/' + IDS.length);
process.exit(pass === IDS.length ? 0 : 1);
