// tools/check-yongbing.mjs — 第 128 轮 佣兵 Yongbing 族 1001/1002/1003/1004/1005/1006/1007/1009/1010 验证（只读、可复跑）
// 用法：
//   node --experimental-strip-types tools/check-yongbing.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r128/world.json node tools/check-yongbing.mjs
// 注意：WORLD_FILE 必须与测试服 WORLD_FILE 指向同一份存档。1004 的扣费断言拿存档里的
// test1.money 当基准，若两者不一致（例如忘了带 WORLD_FILE 而默认读 server/data/world.json），
// 会稳定报「1004 扣绑金推 S2C_15」而不报其它错——那是基准取错，不是实现错。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const player = (extra) => Object.assign({ id: 'p1', name: '甲', lv: 51, vocation: 1, money: 500000, items: [], skills: [] }, extra || {});
const FIVE = ['rb-tf-1', 'rb-tf-2', 'rb-tf-3', 'rb-tf-4', 'rb-tf-5'];
const slot = (id, i) => ({ intValue: i + 1, strValue: id });

if (UNIT) {
  const m = await import('../server/src/modules/skill_talent/yongbing.ts');
  const R = await import('../server/src/modules/shared/room/rooms.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  // batch62：伙伴池 = 同一账号其他真实角色；单测注入 5 个达标的真实记录夹具
  // （lv80 / 穿 E02030001 itemLv40 / 实例战力 20000 ⇒ 满足 T_f1007 lv40/装等38/战力20000）。
  const alt = (i) => ({
    id: 'alt-' + i, accountId: 'accA', name: '伙伴' + i, lv: 80, vocation: 1, sex: 1, race: 1, skills: [],
    items: [{ uuid: 'u' + i, tempId: 'E02030001', count: 1, bag: 2, slot: 0, random: { zhanli: 20000, mainAttr: [], specificAttr: [], appAttr: [] } }],
  });
  R.setPartnerPoolProvider(() => [alt(1), alt(2), alt(3), alt(4), alt(5)]);
  const UNIT_FIVE = m.ybPartnerRoster(player(), 'T_f1007').map((x) => x.id);

  ck('friendWeekGold=400', m.ybConst('friendWeekGold') === '400');
  ck('weekRecruitTimes=20', m.ybConstNum('weekRecruitTimes', 0) === 20);
  ck('massageLeaveTime=259200000', m.ybConstNum('massageLeaveTime', 0) === 259200000);
  const iv = m.ybZhanliIntervals();
  ck('战力区间 10 段', iv.length === 10);
  ck('区间首尾 0,30 / 70,-1', iv[0].min === 0 && iv[0].max === 30 && iv[9].min === 70 && iv[9].max === -1);
  ck('副本地图 23 张（GuyongbingData 当前 23 行）', m.ybMapRows().length === 23);
  const f1007 = m.ybMapRow('T_f1007');
  ck('T_f1007 lv40/1000 金/5 人/group3', f1007.mapLvRequire === 40 && f1007.loginMoney === 1000 && f1007.teamNumRequire === 5 && f1007.group === 3);
  ck('T_f1021 lv1020', m.ybMapRow('T_f1021').mapLvRequire === 1020);
  ck('未知地图 -> null', m.ybMapRow('T_f9999') === null);
  const ros = m.ybPartnerRoster(player(), 'T_f1007');
  ck('佣兵 5 人且 id 唯一', ros.length === 5 && new Set(ros.map((r) => r.id)).size === 5 && ros[0].id === 'alt-1');
  const gs = m.ybGroupStatusPayload();
  ck('分组态覆盖 6 个 FuWuQiJieDuan', gs.length === 6 && gs.every((g) => m.YB_GROUPS.indexOf(g.intValue) >= 0));
  ck('分组全部已解锁(intValue2!=0 且 strValue=0)', gs.every((g) => g.intValue2 !== 0 && g.strValue === '0'));

  const p1 = player();
  const i1 = m.ybInfoPayload(p1);
  ck('1001 初值 coin0/max400/num0', i1.friendCoin === 0 && i1.friendCoinMax === 400 && i1.recruitNum === 0);
  ck('1001 teamId 形如 yb-<id>', i1.teamId === 'yb-p1' && String(i1.name).length > 0);
  const pp = m.ybPartnersPayload(player(), 'T_f1007');
  ck('1006 伙伴 5 人', pp.players.length === 5);
  ck('1006 skillPrograms 与 players 等长', pp.skillPrograms.length === pp.players.length && pp.skillPrograms.every((s) => s.list.length >= 1));
  ck('1006 playerMsg 是完整 ViewPlayer', pp.players.every((v) => v.playerMsg && String(v.playerMsg.id).length > 0 && Number(v.playerMsg.zhanli) > 0));
  const l0 = m.ybListPayload(p1);
  ck('1003 初值空列表 + 6 分组', l0.list.length === 0 && l0.tuanbenGroupStatus.length === 6);

  const bad1 = m.ybApply(player({ id: 'p2' }), 'T_f1007', [slot(UNIT_FIVE[0], 0), slot(UNIT_FIVE[1], 1)]);
  ck('人数不足被拒', bad1.ok === false && bad1.reason.indexOf('阵容人数') === 0);
  ck('未知地图被拒', m.ybApply(player({ id: 'p3' }), 'T_f9999', UNIT_FIVE.map(slot)).ok === false);
  const bad2 = m.ybApply(player({ id: 'p4' }), 'T_f1007', [slot(UNIT_FIVE[0], 0), slot(UNIT_FIVE[1], 1), slot(UNIT_FIVE[2], 2), slot(UNIT_FIVE[3], 3), slot('alt-x', 4)]);
  ck('未知伙伴被拒', bad2.ok === false && bad2.reason.indexOf('未知伙伴') >= 0);
  ck('重复伙伴被拒', m.ybApply(player({ id: 'p5' }), 'T_f1007', [slot(UNIT_FIVE[0], 0), slot(UNIT_FIVE[0], 1), slot(UNIT_FIVE[1], 2), slot(UNIT_FIVE[2], 3), slot(UNIT_FIVE[3], 4)]).ok === false);
  ck('等级不足被拒(1021 需 1020)', m.ybApply(player({ id: 'p6' }), 'T_f1021', UNIT_FIVE.map(slot)).ok === false);
  ck('绑金不足被拒', m.ybApply(player({ id: 'p7', money: 100 }), 'T_f1007', UNIT_FIVE.map(slot)).ok === false);

  const p8 = player({ id: 'p8' });
  const ok1 = m.ybApply(p8, 'T_f1007', UNIT_FIVE.map(slot));
  ck('出战成功扣 1000 绑金', ok1.ok === true && ok1.cost === 1000 && p8.money === 499000);
  ck('出战列表 1 行且 hireTime>0', ok1.body.list.length === 1 && ok1.body.list[0].id === 'T_f1007' && ok1.body.list[0].hireTime > 0);
  ck('出战列表阵容 5 人', ok1.body.list[0].playerInfo.length === 5 && ok1.body.list[0].serverId === 's1');
  ck('出战次数 +1', m.ybInfoPayload(p8).recruitNum === 1);
  ck('同图重复出战被拒', m.ybApply(p8, 'T_f1007', UNIT_FIVE.map(slot)).ok === false);
  ck('出战中没有可重出战地图', m.ybReRegAll(p8).ok === false);

  p8.yongbing.hires[0].endAt = Date.now() - 1000;
  const swept = m.ybStateOf(p8);
  ck('到期结算好友币 20(0.2*100)', swept.friendCoin === 20);
  ck('到期后 hireTime 归零', m.ybListPayload(p8).list[0].hireTime === 0);
  const rw = m.ybRewardPayload(p8);
  ck('1007 出战日志 1 条且 logTime 毫秒串', rw.logCount === 1 && rw.list.length === 1 && Number(rw.list[0].logTime) > 0 && rw.list[0].mapId === 'T_f1007');
  ck('1007 canReceive* 恒 0(1008 死号)', rw.canReceiveFriendCoin === 0 && rw.canReceiveBindCoin === 0 && rw.canReceiveBindGold === 0);
  const rr = m.ybReRegAll(p8);
  ck('1005 一键重出战成功', rr.ok === true && rr.count === 1 && rr.cost === 1000 && p8.money === 498000);

  const rk = m.ybRankPayload(player({ id: 'p9', friendCoin: 0 }));
  ck('1009 榜 >=5 行', rk.list.length === 6);
  ck('1009 rank 从 1 连续', rk.list.every((r, i) => r.rank === i + 1));
  ck('1009 按好友币降序', rk.list.every((r, i) => i === 0 || rk.list[i - 1].friendCoin >= r.friendCoin));
  ck('1009 playerInfo[0] 是 DreamPlayerInfo', rk.list.every((r) => r.playerInfo.length === 1 && String(r.playerInfo[0].id).length > 0 && String(r.playerInfo[0].serverId).length > 0));

  const rc = m.ybRecruitPayload(player({ id: 'p10' }), 'T_f1007', 0, 0, 0);
  ck('1010 总量 5 / 首页 5 条（真实同账号角色）', rc.totalNum === 5 && rc.list.length === 5);
  ck('1010 countList 10 段且合计 5', rc.countList.length === 10 && rc.countList.reduce((a, b) => a + b.intValue, 0) === 5);
  ck('1010 countList strValue 是区间下界串', rc.countList[0].strValue === '0' && rc.countList[9].strValue === '70');
  ck('1010 招募行带完整 ViewPlayer', rc.list.every((r) => r.playerInfo.length === 1 && r.playerInfo[0].playerMsg && String(r.playerInfo[0].playerMsg.id).length > 0));
  ck('1010 招募行 price=GuyongbingData.requireGold(5)', rc.list.every((r) => Number(r.price) === 5));
  ck('1010 第二页 0 条', m.ybRecruitPayload(player({ id: 'p11' }), 'T_f1007', 1, 0, 0).list.length === 0);
  const rf = m.ybRecruitPayload(player({ id: 'p12' }), 'T_f1007', 0, 20000, 30000);
  ck('1010 战力区间 20000-30000 命中 5', rf.totalNum === 5 && rf.list.length === 5 && rf.leftZhanli === 20000 && rf.rightZhanli === 30000);

  const p13 = player({ id: 'p13' });
  const s13 = m.ybStateOf(p13);
  s13.friendCoin = 100; s13.recruitNum = 5; s13.week = 0;
  const s13b = m.ybStateOf(p13);
  ck('跨周重置好友币与次数', s13b.friendCoin === 0 && s13b.recruitNum === 0 && s13b.week > 0);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS yongbing-unit' : 'FAIL yongbing-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL yongbing (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 15, 20, 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1009, 1010]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1001; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const uuid = b.readUInt16LE(8);
    const code = b.length >= 14 ? b.readInt32LE(10) : 0;
    const body = b.length > 14 ? b.subarray(14) : Buffer.alloc(0);
    let obj = null;
    if (WATCH.has(id) && body.length) { try { obj = dec(id, body); } catch (e) { obj = { __decodeError: String(e) }; } }
    got.push({ id, uuid, code, obj, len: b.length });
  });
  return {
    ws, got,
    open: opened,
    get error() { return netError; },
    send(id, o) { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; },
    close() { try { ws.close(); } catch (e) {} },
  };
}

const waitF = async (c, id, uuid, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = c.got.find((x) => x.id === id && (uuid === undefined || x.uuid === uuid));
    if (f) return f;
    if (c.error) return null;
    await sleep(40);
  }
  return null;
};

const waitFrom = async (c, id, from, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = c.got.slice(from).find((x) => x.id === id);
    if (f) return f;
    if (c.error) return null;
    await sleep(40);
  }
  return null;
};

const moneyOf = (f) => {
  const attrs = (f && f.obj && f.obj.attrs) || [];
  const row = attrs.find((a) => Number(a.key) === 10001);
  return row ? Number(row.value) : null;
};

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const c = client();
await c.open;
if (c.error) { console.log('FAIL yongbing (connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.send(1, { accId: 'test1' });
const auth = await waitF(c, 1, undefined, 8000);
ck('登录鉴权 S2C_1 code=0', auth && auth.code === 0);
c.send(3, { str: hero.id });
const login = await waitF(c, 3, undefined, 8000);
ck('进入角色 S2C_3 code=0', login && login.code === 0);

const p1001 = await waitF(c, 1001, undefined, 8000);
ck('登录补推 1001', !!p1001 && p1001.code === 0);
ck('登录 1001 friendCoinMax=400', p1001 && p1001.obj && Number(p1001.obj.friendCoinMax) === 400);
ck('登录 1001 teamId 非空', p1001 && p1001.obj && String(p1001.obj.teamId || '').length > 0);
const p1003 = await waitF(c, 1003, undefined, 8000);
ck('登录补推 1003 且 6 分组', !!p1003 && p1003.code === 0 && (p1003.obj.tuanbenGroupStatus || []).length === 6);
ck('登录 1003 分组全部解锁', p1003 && (p1003.obj.tuanbenGroupStatus || []).every((g) => Number(g.intValue2) !== 0));
const p1007 = await waitF(c, 1007, undefined, 8000);
ck('登录补推 1007', !!p1007 && p1007.code === 0 && p1007.obj && p1007.obj.canReceiveFriendCoin === 0);

// 前置条件：本探针会写库（1004 扣绑金 + 开出战窗口）。T_f1007 是唯一 lv<=51 可出战图，
// 若库里已有该图出战窗口（上一次运行残留），扣费断言无法复现，必须重置 fixture 后再跑。
const PRE_HIRED = ((p1003 && p1003.obj && p1003.obj.list) || []).some((r) => r.id === 'T_f1007' && Number(r.hireTime) > 0);
if (PRE_HIRED) {
  console.log('FAIL yongbing (T_f1007 already hired in ' + WORLD + ', reset fixture first: /workspace/.tmp/r128/reset.sh)');
  process.exit(1);
}

const u1002 = c.send(1002, { str: '测试佣兵团' });
const r1002 = await waitF(c, 1002, u1002, 6000);
ck('1002 建队改名 code=0', r1002 && r1002.code === 0 && String(r1002.obj.name) === '测试佣兵团');
const u1002b = c.send(1002, { str: '' });
const r1002b = await waitF(c, 1002, u1002b, 6000);
ck('1002 空名被拒 code!=0', r1002b && r1002b.code !== 0);

const u1003 = c.send(1003, null);
const r1003 = await waitF(c, 1003, u1003, 6000);
ck('1003 回包 code=0 且 6 分组', r1003 && r1003.code === 0 && (r1003.obj.tuanbenGroupStatus || []).length === 6);

const u1006 = c.send(1006, { str: 'T_f1007' });
const r1006 = await waitF(c, 1006, u1006, 6000);
const pl1006 = (r1006 && r1006.obj && r1006.obj.players) || [];
const ybIds = pl1006.map((v) => String(v?.playerMsg?.id || '')).filter((x) => x.length > 0);
ck('1006 回包 code=0', r1006 && r1006.code === 0);
ck('1006 伙伴 = 同账号达标其他角色（<=5）', pl1006.length <= 5 && ybIds.length === pl1006.length);
ck('1006 skillPrograms 等长', r1006 && (r1006.obj?.skillPrograms || []).length === pl1006.length);
ck('1006 伙伴带完整 playerMsg（真实战力/装等）', pl1006.every((v) => v.playerMsg && String(v.playerMsg.id || '').length > 0 && Number(v.playerMsg.zhanli) > 0 && Number(v.playerMsg.equiplv) >= 38));

const u1010 = c.send(1010, { strValue: 'T_f1007', intValue: 0, intValue2: 0, intValue3: 0 });
const r1010 = await waitF(c, 1010, u1010, 6000);
ck('1010 回包 code=0', r1010 && r1010.code === 0);
ck('1010 总量 = 1006 同口径伙伴数 / 首页 <=7 条', r1010 && Number(r1010.obj?.totalNum ?? 0) === pl1006.length && (r1010.obj?.list || []).length === Math.min(7, pl1006.length));
ck('1010 countList 10 段合计 = 总量', r1010 && (r1010.obj?.countList || []).length === 10 && r1010.obj.countList.reduce((a, b) => a + Number(b.intValue || 0), 0) === pl1006.length);
ck('1010 行带 ViewPlayer', r1010 && (r1010.obj?.list || []).every((r) => (r.playerInfo || []).length === 1 && r.playerInfo[0].playerMsg && String(r.playerInfo[0].playerMsg.id || '').length > 0));
const u1010b = c.send(1010, { strValue: 'T_f1007', intValue: 0, intValue2: 3000, intValue3: 4000 });
const r1010b = await waitF(c, 1010, u1010b, 6000);
ck('1010 战力区间过滤与真实 power 同源', r1010b && r1010b.code === 0 && Number(r1010b.obj?.totalNum ?? 0) === (r1010.obj?.list || []).filter((x) => Number(x.power) >= 3000 && Number(x.power) <= 4000).length);

const u1009 = c.send(1009, null);
const r1009 = await waitF(c, 1009, u1009, 6000);
const rk1009 = (r1009 && r1009.obj && r1009.obj.list) || [];
ck('1009 回包 code=0', r1009 && r1009.code === 0);
ck('1009 >=5 行且 rank 连续', rk1009.length >= 5 && rk1009.every((r, i) => Number(r.rank) === i + 1));
ck('1009 playerInfo[0] 可用', rk1009.every((r) => (r.playerInfo || []).length === 1 && String(r.playerInfo[0].id || '').length > 0));

const u1004bad = c.send(1004, { mapId: 'T_f1007', partnerIds: ybIds.slice(0, 2).map((id, i) => ({ intValue: i + 1, strValue: id })) });
const r1004bad = await waitF(c, 1004, u1004bad, 6000);
ck('1004 人数不足 code!=0', r1004bad && r1004bad.code !== 0);
const bad20 = await waitF(c, 20, undefined, 6000);
ck('1004 失败推 20 错误码', !!bad20 && Number(bad20.obj.errorNum) === -1);

if (ybIds.length === 5) {
  const mark1004 = c.got.length;
  const u1004 = c.send(1004, { mapId: 'T_f1007', partnerIds: ybIds.map((id, i) => ({ intValue: i + 1, strValue: id })) });
  const r1004 = await waitF(c, 1004, u1004, 6000);
  ck('1004 出战 code=0', r1004 && r1004.code === 0);
  const list1004 = (r1004 && r1004.obj && r1004.obj.list) || [];
  ck('1004 列表含该图且 hireTime>0', list1004.some((r) => r.id === 'T_f1007' && Number(r.hireTime) > 0));
  ck('1004 阵容 5 人', list1004.some((r) => r.id === 'T_f1007' && (r.playerInfo || []).length === 5));
  const f15 = await waitF(c, 15, u1004, 6000);
  ck('1004 扣绑金推 S2C_15', !!f15 && moneyOf(f15) === Number(hero.money) - 1000);
  const p1001b = await waitFrom(c, 1001, mark1004, 6000);
  ck('1004 后补推 1001 recruitNum>0', !!p1001b && Number(p1001b.obj.recruitNum) >= 1);

  const u1004c = c.send(1004, { mapId: 'T_f1007', partnerIds: ybIds.map((id, i) => ({ intValue: i + 1, strValue: id })) });
  const r1004c = await waitF(c, 1004, u1004c, 6000);
  ck('1004 同图重复出战被拒', r1004c && r1004c.code !== 0);
} else {
  const u1004no = c.send(1004, { mapId: 'T_f1007', partnerIds: ['no-such-1', 'no-such-2', 'no-such-3', 'no-such-4', 'no-such-5'].map((id, i) => ({ intValue: i + 1, strValue: id })) });
  const r1004no = await waitF(c, 1004, u1004no, 6000);
  ck('1004 无可用同账号角色时出战被拒', r1004no && r1004no.code !== 0);
}

const u1005 = c.send(1005, null);
const r1005 = await waitF(c, 1005, u1005, 6000);
ck('1005 无包体空跑被拒 code!=0', r1005 && r1005.code !== 0);

const u1007 = c.send(1007, null);
const r1007 = await waitF(c, 1007, u1007, 6000);
ck('1007 回包 code=0 且 canReceive*=0', r1007 && r1007.code === 0 && r1007.obj.canReceiveFriendCoin === 0 && r1007.obj.canReceiveBindCoin === 0 && r1007.obj.canReceiveBindGold === 0);
ck('1007 logCount 与 list 等长', r1007 && Number(r1007.obj.logCount) === (r1007.obj.list || []).length);

c.close();
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS yongbing' : 'FAIL yongbing');
process.exit(pass === checks.length ? 0 : 1);
