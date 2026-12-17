// 迁移自 tools/check-team-fuben.mjs（原探针保留，Batch 7A / P4 第一片）
import { reportUnit } from './_harness.mjs';

const R = await import('../../server/src/modules/shared/room/rooms.ts');
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const leader = { id: 'p1', name: '队长', lv: 10, vocation: 1, sex: 1 };
const app = { id: 'p2', name: '队员', lv: 9, vocation: 2, sex: 1 };
// batch62：伙伴池 = 同一账号其他真实角色（由 index.ts 注入世界态）；单测注入固定角色夹具。
const alt = (id, name) => ({ id, accountId: 'accA', name, lv: 30, vocation: 1, sex: 1, race: 1, items: [], skills: [] });
R.setPartnerPoolProvider(() => [alt('alt-1', '伙伴一'), alt('alt-2', '伙伴二'), alt('alt-3', '伙伴三')]);

const room = R.createRoom('tf1001', R.memberOf(leader), { pwd: '8888', join: 1, teamMode: 1, magnificationCount: 2 });
ck('createRoom 队长入队', room.members.length === 1 && room.leaderId === 'p1');
ck('createRoom 人数上限 5', room.playersNum === 5);
ck('createRoom join/teamMode/magnification 落地', room.join === 1 && room.teamMode === 1 && room.magnificationCount === 2);
ck('createRoom roomId 形如 r<seq><ts>', /^r[0-9a-z]{2,}/.test(room.roomId));

// 704 密码校验
const bad = R.applyToRoom(room, app, { pwd: '0000' });
ck('apply 错密码 -> code -1', bad.code === -1 && bad.reason === 'bad-pwd');
const applied = R.applyToRoom(room, app, { pwd: '8888' });
ck('apply 对密码 + join=1 -> 进申请列表', applied.code === 0 && applied.joined === false && applied.reason === 'applied');
ck('applicantsOf 只回未处理的', R.applicantsOf(room).length === 1 && R.applicantsOf(room)[0].playerMsg.id === 'p2');

// myApplyStatus 按人算：申请者 1、房主 0
const forApp = R.roomPayload(room, 'p2');
const forLeader = R.roomPayload(room, 'p1');
ck('roomPayload myApplyStatus 申请者=1', forApp.myApplyStatus === 1);
ck('roomPayload myApplyStatus 房主=0', forLeader.myApplyStatus === 0);
ck('roomPayload pwd 是位数 + realPwd 明文', forLeader.pwd === 4 && forLeader.realPwd === '8888');
ck('roomPayload playersNum = 当前人数', forLeader.playersNum === 1);
ck('roomPayload ginfoList 一人一组 gid=玩家 id', forLeader.ginfoList.length === 1 && forLeader.ginfoList[0].gid === 'p1' && forLeader.ginfoList[0].isrobot === 0);

// 712 同意
const nAgree = R.dealApplies(room, 'p2', true);
ck('dealApplies 同意 -> 入队 1 人', nAgree === 1 && R.isMember(room, 'p2'));
ck('同意后申请列表清空', R.applicantsOf(room).length === 0);
ck('同意后 ginfoList 2 组', R.roomPayload(room, 'p1').ginfoList.length === 2);
ck('同意后 myApplyStatus 归零', R.roomPayload(room, 'p2').myApplyStatus === 0);

// 705 准备（与 1.0.486 真客户端对齐：type=0 准备 / type=1 取消）
ck('setReadyOf type=0 -> ready', R.setReadyOf(room, 'p2', 0) === true && room.ready.includes('p2'));
ck('setReadyOf type=1 -> 取消', R.setReadyOf(room, 'p2', 1) === false && !room.ready.includes('p2'));
ck('setReadyOf 无 type 取反', R.setReadyOf(room, 'p2') === true && R.setReadyOf(room, 'p2') === false);

// 721/709 开始后拒绝新申请
room.startedAt = Date.now();
ck('开始后 apply -> code -1(started)', R.applyToRoom(room, { id: 'p3', name: 'x', lv: 1, vocation: 1, sex: 1 }, {}).reason === 'started');
ck('开始后 canReady=0', R.roomPayload(room, 'p1').canReady === 0);
room.startedAt = 0;

// 1012 佣兵
ck('partnerCatalog 3 个伙伴', R.partnerCatalog().length === 3);
ck('partnerPlayers 是 ViewPlayer[]', R.partnerPlayers().length === 3 && R.partnerPlayers()[0].playerMsg.id === 'alt-1');
ck('addRobotToRoom 未知 gid 失败', R.addRobotToRoom(room, 'nope') === false);
ck('addRobotToRoom alt-1 成功', R.addRobotToRoom(room, 'alt-1') === true);
const withRobot = R.roomPayload(room, 'p1');
ck('佣兵进 ginfoList 且 isrobot=1', withRobot.ginfoList.length === 3 && withRobot.ginfoList.some((g) => g.gid === 'alt-1' && g.isrobot === 1));
ck('佣兵进 playerInfo', withRobot.playerInfo.length === 3);
ck('setFollow 改 followGid', R.setFollow(room, 'alt-1', 'p2') === true && R.roomPayload(room, 'p1').ginfoList.find((g) => g.gid === 'alt-1').followGid === 'p2');
ck('setFollow 未知 gid 失败', R.setFollow(room, 'nope', 'p1') === false);
ck('groupPlayers 佣兵组只回自己', R.groupPlayers(room, 'alt-1').length === 1);
ck('removeRobotFromRoom 成功', R.removeRobotFromRoom(room, 'alt-1') === true && R.roomPayload(room, 'p1').ginfoList.length === 2);

// 人数上限（佣兵也占位）
for (const g of ['alt-1', 'alt-2', 'alt-3']) R.addRobotToRoom(room, g);
ck('2 人 + 3 佣兵 = 满 5', R.isFull(room) === true);
// 注意校验顺序：密码先于人数（错密码就回 bad-pwd），所以这里要带对密码才测到 full
ck('满员后 apply -> code -1(full)', R.applyToRoom(room, { id: 'p9', name: 'y', lv: 1, vocation: 1, sex: 1 }, { pwd: '8888' }).reason === 'full');

// 706 退出 / 707 踢人 / 房主离队解散
ck('leaveRoom 普通成员 -> 不解散', R.leaveRoom(room, 'p2').dissolved === false && !R.isMember(room, 'p2'));
ck('kickFromRoom 不存在的成员 -> false', R.kickFromRoom(room, 'nobody') === false);
ck('leaveRoom 房主 -> 解散', R.leaveRoom(room, 'p1').dissolved === true);

reportUnit(checks, 'team-fuben');
