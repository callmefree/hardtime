// tools/check-lookup.mjs - 第 189 轮 Batch-B2：查找/排行族纯逻辑单测（只读、可复跑、不起服务）
// 用法：
//   node tools/check-lookup.mjs --unit
// 覆盖协议（两表同名同形，见 proto/msgmap.json 与 proto/hot/msgmap.json）：
//   355 ChatTargetDlg   req IdMsg{str}            -> resp Str2Msg{strValue2=1, strValue=2}
//   378 FriendView      req IntStrMsg{intValue,strValue} -> resp SearchHaoYouResp{list,type}
//   391 RankManager     req IntMsg{it}            -> resp RankResp{vocation,myRank,rankPlayer}
// 断言依据（client-hot 消费者，证据见 /workspace/.tmp/r189/scout-b2.md:62-87）：
//   ChatTargetDlg  回调 (name, body, code)：code==0 读 body.strValue=玩家 id、body.strValue2=serverId
//   FriendView      updateFindList(code, body)：code==0 && body 才 this.curList = body.list；
//                   curList 为空 setData([]) + emptyTips，不崩
//   RankDlgUI       refreshView：rankPlayer 为空 → rank_no_ranking；myRank<0 也 → rank_no_ranking
const UNIT = process.argv.includes('--unit');

const report = (checks, name) => {
  let pass = 0;
  for (const [, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + name : 'FAIL ' + name);
  process.exit(pass === checks.length ? 0 : 1);
};

if (!UNIT) {
  console.log('usage: node tools/check-lookup.mjs --unit');
  console.log('（本模块是纯逻辑，无服务端探针；端到端由 tools/check-all.mjs 在接线后覆盖）');
  process.exit(0);
}

const M = await import('../server/src/modules/social/lookup.ts');
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);

/* ---------------- 样例玩家：world.json 的两位真人 + 一个前缀重名 ---------------- */
const P = (over) => ({ id: 'x', name: 'x', lv: 1, vocation: 1, ...over });
const P1 = P({ id: 'pmwfpcy8646b', name: '定心丸千雁', lv: 10, vocation: 2 });
const P2 = P({ id: 'pmwfpcy8646c', name: '联机测试二号', lv: 5, vocation: 1 });
const P3 = P({ id: 'pmwfpcy8646d', name: '测试', lv: 3, vocation: 3 });
const P4 = P({ id: 'pmwfpcy8646e', name: '测试二号', lv: 7, vocation: 2 });
const ALL = [P1, P2, P3, P4];

/* ---------------- 表规模 / 常量 ---------------- */
const S = M.lkTableSizes();
ck('lkTableSizes 是纯常量（无配置表）', typeof S === 'object' && S !== null);
ck('friendSearchMax = 20', S.friendSearchMax === 20);
ck('rankMax = 30', S.rankMax === 30);
ck('friendSearchType = 1（SearchHaoYouResp.type）', S.friendSearchType === 1);
ck('chatTargetFields = 2（Str2Msg 两个 string）', S.chatTargetFields === 2);

/* ---------------- 355 ChatTargetDlg：按名字精确定位 ---------------- */
const t1 = M.lkChatTarget(ALL, '联机测试二号');
ck('355 精确命中 ok:true', t1.ok === true);
ck('355 strValue = 玩家 id（客户端拿它当私聊对象 id）', t1.ok && t1.body.strValue === 'pmwfpcy8646c');
ck('355 strValue2 = serverId 缺省 "1"', t1.ok && t1.body.strValue2 === '1');
ck('355 body 只有 strValue/strValue2 两个键', t1.ok && Object.keys(t1.body).length === 2);
ck('355 带首尾空格也能命中（统一 trim）', M.lkChatTarget(ALL, '  定心丸千雁  ').ok === true);
ck('355 名字只做精确匹配，不做前缀（"联机" 不命中）', M.lkChatTarget(ALL, '联机').ok === false);
ck('355 未找到 → ok:false', M.lkChatTarget(ALL, '查无此人').ok === false);
ck('355 空名字 → ok:false', M.lkChatTarget(ALL, '').ok === false);
ck('355 全空格名字 → ok:false', M.lkChatTarget(ALL, '   ').ok === false);
ck('355 空玩家表 → ok:false', M.lkChatTarget([], '测试').ok === false);
ck('355 undefined 玩家表不抛错', (() => { try { return M.lkChatTarget(undefined, '测试').ok === false; } catch { return false; } })());
const dupA = P({ id: 'dup-a', name: '重名者', serverId: '2' });
const dupB = P({ id: 'dup-b', name: '重名者', serverId: '3' });
const dup = M.lkChatTarget([dupA, dupB], '重名者');
ck('355 重名取存档第一个', dup.ok === true && dup.body.strValue === 'dup-a');
ck('355 玩家自带 serverId 优先于缺省值', dup.ok === true && dup.body.strValue2 === '2');
ck('355 空 serverId 回退 "1"', (() => { const r = M.lkChatTarget([P({ id: 'ns', name: '无服', serverId: '' })], '无服'); return r.ok && r.body.strValue2 === '1'; })());
ck('355 空 id 的玩家被跳过', M.lkChatTarget([P({ id: '', name: '空id' })], '空id').ok === false);

/* ---------------- 378 FriendView：查找好友 ---------------- */
const s1 = M.lkSearchFriends(ALL, '测试');
ck('378 type 恒为 1', s1.type === 1);
ck('378 "测试" 前缀命中 2 行（测试 / 测试二号）', s1.list.length === 2);
ck('378 精确命中排在前缀命中之前', s1.list[0].name === '测试' && s1.list[1].name === '测试二号');
ck('378 行字段 id/name/lv/guildName', s1.list[0].id === 'pmwfpcy8646d' && s1.list[0].lv === 3 && s1.list[0].guildName === '');
ck('378 行字段 vocation/isOnLine', s1.list[0].vocation === 3 && s1.list[0].isOnLine === 1);
ck('378 行字段 serverId/zhanli', s1.list[0].serverId === '1' && s1.list[0].zhanli === 1000 + 3 * 20);
ck('378 行字段 currSkillIndex/touxiang', s1.list[0].currSkillIndex === 0 && s1.list[0].touxiang === '');
ck('378 行只有 OLD/HOT 共有的 10 个字段', Object.keys(s1.list[0]).length === 10);
ck('378 HaoYouBuilder 10 键全部就位', ['id', 'name', 'lv', 'guildName', 'vocation', 'isOnLine', 'serverId', 'currSkillIndex', 'zhanli', 'touxiang'].every((k) => k in s1.list[0]));
const s2 = M.lkSearchFriends(ALL, '联机测试二号');
ck('378 全名精确命中 1 行', s2.list.length === 1 && s2.list[0].name === '联机测试二号');
const s3 = M.lkSearchFriends(ALL, '查无此人');
ck('378 未找到 → list:[] 且 type:1（code 走 0，不是 -1）', s3.list.length === 0 && s3.type === 1);
ck('378 未找到时的响应体只有 list/type 两个键', Object.keys(s3).length === 2);
ck('378 空关键字 → list:[]', M.lkSearchFriends(ALL, '').list.length === 0);
ck('378 全空格关键字 → list:[]', M.lkSearchFriends(ALL, '   ').list.length === 0);
ck('378 空玩家表 → list:[]', M.lkSearchFriends([], 'x').list.length === 0);
ck('378 undefined 玩家表不抛错', (() => { try { return M.lkSearchFriends(undefined, 'x').list.length === 0; } catch { return false; } })());
ck('378 isOnLine 可由入参覆盖（接线侧传真实在线态）', M.lkSearchFriends([P({ id: 'off', name: '离线者', isOnLine: 0 })], '离线者').list[0].isOnLine === 0);
ck('378 存档 zhanli 优先于等级派生', M.lkSearchFriends([P({ id: 'z', name: '战力', lv: 1, zhanli: 9999 })], '战力').list[0].zhanli === 9999);
const many = Array.from({ length: 30 }, (_, i) => P({ id: 'm' + i, name: '批量' + i }));
ck('378 结果上限 20 行（FRIEND_SEARCH_MAX）', M.lkSearchFriends(many, '批量').list.length === 20);
ck('378 截断保留存档顺序前 20 条', M.lkSearchFriends(many, '批量').list[19].id === 'm19');

/* ---------------- 391 RankManager：排行榜 ---------------- */
const r1 = M.lkRank(2, ALL);
ck('391 vocation 原样回显请求 subType', r1.vocation === 2);
ck('391 按 zhanli 降序（lv10 在前）', r1.rankPlayer[0].name === '定心丸千雁' && r1.rankPlayer[0].rank === 1);
ck('391 rank 从 1 起连续', r1.rankPlayer.map((x) => x.rank).join(',') === '1,2,3,4');
ck('391 rankPlayer 行数 = 玩家数（未截断）', r1.rankPlayer.length === 4);
ck('391 行字段 rank/name/lv/zhanli/id', r1.rankPlayer[0].id === 'pmwfpcy8646b' && r1.rankPlayer[0].lv === 10 && typeof r1.rankPlayer[0].zhanli === 'number');
ck('391 行 talent 恒 0（服务端无天赋数据，不编造图标号）', r1.rankPlayer.every((x) => x.talent === 0));
ck('391 行 playerInfo 是完整 ViewPlayer（36 键）', Object.keys(r1.rankPlayer[0].playerInfo).length === 36);
ck('391 playerInfo.playerMsg.name 对得上（refreshTopThree 读它）', r1.rankPlayer[0].playerInfo.playerMsg.name === '定心丸千雁');
ck('391 playerInfo.playerMsg.chenghaoId 存在（refreshTopThree 读它）', 'chenghaoId' in r1.rankPlayer[0].playerInfo.playerMsg);
ck('391 playerInfo.playerMsg.zhanli 与行 zhanli 一致', r1.rankPlayer[0].playerInfo.playerMsg.zhanli === r1.rankPlayer[0].zhanli);
ck('391 无 isSelf → myRank = -1（客户端显示 rank_no_ranking）', r1.myRank === -1);
const selfIn = [P1, { ...P2, isSelf: true }, P3];
const r2 = M.lkRank(1, selfIn);
ck('391 有 isSelf → myRank 是真实名次', r2.myRank === 2);
ck('391 isSelf 玩家在榜首时 myRank = 1', M.lkRank(1, [{ ...P1, isSelf: true }, P2]).myRank === 1);
const emptyRank = M.lkRank(1, []);
ck('391 空榜 → rankPlayer:[]', emptyRank.rankPlayer.length === 0);
ck('391 空榜 → myRank = -1', emptyRank.myRank === -1);
ck('391 空榜 → vocation 仍回显', emptyRank.vocation === 1);
ck('391 响应体只有 vocation/myRank/rankPlayer 三个键', Object.keys(emptyRank).length === 3);
ck('391 undefined 玩家表不抛错', (() => { try { return M.lkRank(1, undefined).rankPlayer.length === 0; } catch { return false; } })());
ck('391 subType 缺省回退 1', M.lkRank(0, ALL).vocation === 1);
ck('391 subType NaN 回退 1', M.lkRank('abc', ALL).vocation === 1);
ck('391 不做职业过滤（subType 只是页签序号）', M.lkRank(3, ALL).rankPlayer.length === 4);
ck('391 无 id/name 的脏记录被过滤', M.lkRank(1, [{ id: '', name: '无id' }, P1]).rankPlayer.length === 1);
const sameZ = [P({ id: 'b', name: '同战力B', lv: 5 }), P({ id: 'a', name: '同战力A', lv: 5 })];
ck('391 同战力按 id 升序（稳定排序）', M.lkRank(1, sameZ).rankPlayer.map((x) => x.id).join(',') === 'a,b');
const rMax = M.lkRank(1, Array.from({ length: 35 }, (_, i) => P({ id: 'r' + String(i).padStart(2, '0'), name: '榜' + i, lv: i + 1 })));
ck('391 榜单上限 30 行（RANK_MAX）', rMax.rankPlayer.length === 30);
ck('391 截断后 rank 仍是 1..30', rMax.rankPlayer[29].rank === 30);
ck('391 畸形容档不抛错（playerInfo 走兜底）', (() => { try { const rr = M.lkRank(1, [{ id: 'bad', name: '畸形', lv: 'x' }]); return rr.rankPlayer.length === 1 && !!rr.rankPlayer[0].playerInfo.playerMsg; } catch { return false; } })());

report(checks, 'lookup');
