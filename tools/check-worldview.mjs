// 第 189 轮 Batch-A1：世界视图与角色状态 11 个 S2C 载荷构造单元校对。
// 只跑纯函数 + 离线 proto 编解码，不连服务器、不写存档：
//   node tools/check-worldview.mjs
// 覆盖 14/16/19/21/24/28/31/32/33/34/37，每个 id 一组断言，末行汇总 PASS wv-unit n/11。
// 编码侧与线上同一条路：先 t.verify(obj)（index.ts 的 ctx.send -> encodeResp 就是这么卡的），
// 再 encode/decode；两张表各编一次，证明字段名/类型能过 protobufjs，
// 且多给的 HOT 独有字段在 OLD 表下被丢弃而不是抛错（verify 不看未知键，encode 直接忽略）。
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const m = await import('../server/src/modules/shared/combat/worldview.ts');
const EQ = await import('../server/src/modules/shared/equip/equips.ts');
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

// 一个够用的 PlayerRecord 假体：只填 viewPlayerOf / playerMsgOf 真正读到的字段
const P = {
  id: 'pabc123', accountId: 'test1', name: '定心丸千雁', race: 1, vocation: 2, sex: 1, lv: 12, exp: 30,
  mapId: 'm1001', mapX: 50, mapY: 29, hp: 100, mp: 50, money: 1, gold: 0, createdAt: 0,
  items: [], tasks: {}, acceptable: [], doneTasks: {}, skills: [],
  waiGuan: { using: { '1': 'CH_9', '2': 'PF_3' } },
  qsHuanHua: { unlocked: [], using: 'HH_7' },
  guild: { id: 'g1', name: '宫会' }, mountShowId: 'MT_1', maJiuLv: 2, cards: {},
};

const SUITE = new Map();
const IDS = [14, 16, 19, 21, 24, 28, 31, 32, 33, 34, 37];

/* ---------------- 14 MoveReq ---------------- */
SUITE.set(14, () => {
  const r = m.wvMoveReq('pabc123', 'm1001', [{ x: 51, y: 30, px: 12, py: -8 }]);
  ck(14, 'points 有 1 行且坐标原样下发', r.points.length === 1 && r.points[0].x === 51 && r.points[0].y === 30 && r.points[0].px === 12 && r.points[0].py === -8);
  const empty = m.wvMoveReq('pabc123', 'm1001', [], { x: 50, y: 29 });
  ck(14, 'points 为空时退回 from（仍 >=1 行，不把人拽到 0,0）', empty.points.length === 1 && empty.points[0].x === 50 && empty.points[0].y === 29);
  ck(14, 'x/y 是 uint32：负值被夹到 0', m.wvMoveReq('pabc123', 'm1001', [{ x: -5, y: -1 }]).points[0].x === 0);
  ck(14, 'HOT 编码 points[0] 保留 px/py', hot(14, r).points[0].px === 12);
  ck(14, 'OLD 编码不抛错', old(14, r).points.length === 1);
});

/* ---------------- 16 AroundPlayer ---------------- */
SUITE.set(16, () => {
  const v = m.wvViewPlayer(P, { x: 55, y: 31 });
  ck(16, 'playerMsg.id = PlayerRecord.id', v.playerMsg.id === P.id);
  ck(16, 'playerMsg.serverId 是 sN 形态', /^s\d+$/.test(v.playerMsg.serverId));
  ck(16, '位置用传入的实时坐标覆盖存档坐标', v.playerMsg.x === 55 && v.playerMsg.y === 31);
  ck(16, '带 attrs/equipList/skillList（客户端 parseEyeUserData 要用）', Array.isArray(v.attrs) && Array.isArray(v.equipList) && Array.isArray(v.skillList));
  const p = m.wvAroundPlayer([v, { playerMsg: { id: '' } }, null]);
  ck(16, 'players 是真数组且剔掉空 id 行', Array.isArray(p.players) && p.players.length === 1);
  ck(16, 'HOT 编码 players[0].playerMsg.id 保留', hot(16, p).players[0].playerMsg.id === P.id);
  const o = old(16, p);
  ck(16, 'OLD 编码不抛错且保留 players', Array.isArray(o.players) && o.players[0].playerMsg.id === P.id);
});

/* ---------------- 19 PositionResp ---------------- */
SUITE.set(19, () => {
  const r = m.wvPositionResp(P.id, 60, 33, 4);
  ck(19, 'id/x/y/dir 原样', r.id === P.id && r.x === 60 && r.y === 33 && r.dir === 4);
  ck(19, 'x/y 是 uint32：负值被夹到 0', m.wvPositionResp(P.id, -3, -9, 0).x === 0);
  ck(19, 'HOT 编码 id 仍是字符串', hot(19, r).id === P.id);
  ck(19, 'OLD 编码同形', old(19, r).dir === 4 && old(19, r).x === 60);
});

/* ---------------- 21 IdsMsg ---------------- */
SUITE.set(21, () => {
  const r = m.wvIdsMsg(['p1', '', 'p2', 'p1', '  p3  ']);
  ck(21, 'strs 是 thing id 数组且去重剔空', JSON.stringify(r.strs) === JSON.stringify(['p1', 'p2', 'p3']));
  ck(21, 'strs 不是 sN 服号（是 PlayerMsg.id）', r.strs.every((s) => !/^s\d+$/.test(s)));
  ck(21, '空输入给空数组（调用方别发）', m.wvIdsMsg([]).strs.length === 0);
  ck(21, 'HOT 编码 strs 保序', JSON.stringify(hot(21, r).strs) === JSON.stringify(['p1', 'p2', 'p3']));
  ck(21, 'OLD 编码不抛错', old(21, r).strs.length === 3);
});

/* ---------------- 24 ParamChangeResp ---------------- */
SUITE.set(24, () => {
  const r = m.wvParamChangeResp(P.id, [{ key: 20000, value: 12 }, { key: 0, value: '9' }, { key: -1, value: '9' }, { key: 24, value: 100 }]);
  ck(24, 'attrs 是 {key,value} 且剔掉 key<=0', r.attrs.length === 2 && r.attrs[0].key === 20000);
  ck(24, 'key 是正整数', r.attrs.every((a) => Number.isInteger(a.key) && a.key > 0));
  ck(24, 'value 一律字符串（客户端统一 Number()）', r.attrs.every((a) => typeof a.value === 'string') && r.attrs[1].value === '100');
  ck(24, 'id 缺省空串合法（= 当自己的属性）', m.wvParamChangeResp('', [{ key: 24, value: 1 }]).id === '');
  ck(24, 'HOT 编码 attrs 保留', hot(24, r).attrs[0].key === 20000 && hot(24, r).attrs[0].value === '12');
  ck(24, 'OLD 编码不抛错', old(24, r).attrs.length === 2);
});

/* ---------------- 28 IdMsg ---------------- */
SUITE.set(28, () => {
  const now = 1763500000123;
  ck(28, 'str 是 13 位毫秒字符串', m.wvIdMsg(now).str === '1763500000123');
  ck(28, '默认取 Date.now() 且是毫秒量级', Math.abs(Number(m.wvIdMsg().str) - Date.now()) < 5000);
  ck(28, '小数被截断成整数毫秒', m.wvIdMsg(1234.7).str === '1234');
  ck(28, 'HOT 编码 str 保留', hot(28, m.wvIdMsg(now)).str === '1763500000123');
  ck(28, 'OLD 编码不抛错', old(28, m.wvIdMsg(now)).str === '1763500000123');
});

/* ---------------- 31 AroundTrap ---------------- */
SUITE.set(31, () => {
  ck(31, 'TrapData 有模板行（>100）', m.wvTrapTemplateCount() > 100);
  const r = m.wvAroundTrap([{ templateId: 'trap2002100', x: 44, y: 55, lefttime: 90 }], 'pabc123');
  ck(31, 'trapList >=1 行（有效模板）', r.trapList.length === 1);
  const row = r.trapList[0];
  ck(31, 'templateId/ownerId/x/y 落位', row.templateId === 'trap2002100' && row.ownerId === 'pabc123' && row.x === 44 && row.y === 55);
  ck(31, 'lefttime 是字符串（客户端 Number(a.lefttime)）', typeof row.lefttime === 'string' && row.lefttime === '90');
  ck(31, 'lefttime 缺省取模板 delayTime', m.wvAroundTrap([{ templateId: 'trap2002100' }]).trapList[0].lefttime !== '90');
  ck(31, 'dir 缺省 0 = DIR_UP（客户端 a.dir || DIR_UP，ThingConst 里 DIR_UP=0）', row.dir === 0);
  ck(31, 'visibleList 是真数组', Array.isArray(row.visibleList));
  ck(31, 'id 默认按 模板#x,y 唯一', row.id === 'trap2002100#44,55');
  ck(31, '未知模板被剔除（客户端会 continue，不发空壳）', m.wvAroundTrap([{ templateId: 'trapNOPE', x: 1, y: 2 }]).trapList.length === 0);
  ck(31, '空输入给空 trapList', m.wvAroundTrap([]).trapList.length === 0);
  ck(31, 'HOT 编码保留 lefttime/dir', hot(31, r).trapList[0].lefttime === '90' && hot(31, m.wvAroundTrap([{ templateId: 'trap2002100', x: 1, y: 2, dir: 3 }])).trapList[0].dir === 3);
  const o = old(31, r);
  ck(31, 'OLD 编码不抛错且丢弃 lefttime/dir（旧表无这两个字段）', Array.isArray(o.trapList) && o.trapList[0].lefttime === undefined && o.trapList[0].dir === undefined);
});

/* ---------------- 32 ItemsResp ---------------- */
SUITE.set(32, () => {
  const r = m.wvItemsResp([{ tempId: 'A1001', count: 3 }, { tempId: '' }, { tempId: 'A1002' }], 2);
  ck(32, 'items >=1 行且剔掉空 tempId', r.items.length === 2 && r.items[0].tempId === 'A1001');
  ck(32, 'count 缺失按 1 补', r.items[1].count === 1);
  ck(32, 'weidu 透传', r.weidu === 2);
  ck(32, 'mainAttr 是真数组（客户端裸下标读）', Array.isArray(r.items[0].mainAttr));
  ck(32, '空输入给空 items', m.wvItemsResp([]).items.length === 0);
  ck(32, 'HOT 编码 items 保留 tempId/count', hot(32, r).items[0].tempId === 'A1001' && hot(32, r).items[0].count === 3);
  ck(32, 'OLD 编码不抛错', old(32, r).items.length === 2);
});

/* ---------------- 33 Int2Msg ---------------- */
SUITE.set(33, () => {
  const r = m.wvInt2Msg(0, 5);
  ck(33, 'it1/it2 是整数', Number.isInteger(r.it1) && Number.isInteger(r.it2));
  // r381 Batch 19Y：33 的 it2 是「获得经验值」（客户端 SCRIPTFANYI000036 = 经验X），不是物品数量。
  ck(33, 'it2 是经验值（客户端拼「经验X」文案）', r.it2 === 5);
  ck(33, 'HOT 编码 it2 保留', hot(33, r).it2 === 5);
  ck(33, 'OLD 编码不抛错', old(33, r).it2 === 5);
});

/* ---------------- 34 PlayerStyle ---------------- */
SUITE.set(34, () => {
  const r = m.wvPlayerStyle(P);
  ck(34, 'id 恒有且等于 PlayerRecord.id', typeof r.id === 'string' && r.id === P.id);
  ck(34, 'piFuId 取 waiGuan.using["2"]（皮肤位）', r.piFuId === 'PF_3');
  ck(34, 'ChengHaoId 取 waiGuan.using["1"]（称号位）', r.ChengHaoId === 'CH_9');
  ck(34, 'qsHuanHuaId 取 qsHuanHua.using', r.qsHuanHuaId === 'HH_7');
  const e = m.wvPlayerStyle({ id: 'px1' });
  ck(34, '缺外观字段时给空串而不是 undefined', e.piFuId === '' && e.ChengHaoId === '' && e.chongwu === '' && e.zhuWeapon === '' && e.fuWeapon === '');
  // 客户端 getEquipConfigById / ZhaoHuanWuData 查不到会 TypeError，所以脏 id 必须退空
  const dirty = m.wvPlayerStyle(P, { zhuWeapon: 'W_SUPER_FAKE', fuWeapon: 'W_FAKE', chongwu: 'PET_FAKE', hide: 1 });
  ck(34, '脏武器/宠物 id 退空串（防客户端 TypeError）', dirty.zhuWeapon === '' && dirty.fuWeapon === '' && dirty.chongwu === '');
  ck(34, 'hide 透传（潜行半透明，仅盗贼用）', dirty.hide === 1);
  const realW = EQ.allEquips()[0] && EQ.allEquips()[0].tempId;
  const w2 = m.wvPlayerStyle(P, { zhuWeapon: realW, fuWeapon: realW });
  ck(34, '真实装备 id 原样保留（' + realW + '）', !!realW && w2.zhuWeapon === realW && w2.fuWeapon === realW);
  ck(34, 'HOT 编码保留 chongwu/qsHuanHuaId', hot(34, r).qsHuanHuaId === 'HH_7' && hot(34, r).chongwu === '');
  const o = old(34, r);
  ck(34, 'OLD 编码不抛错且丢弃 chongwu/qsHuanHuaId（旧表无这两个字段）', o.id === P.id && o.chongwu === undefined && o.qsHuanHuaId === undefined);
});

/* ---------------- 37 MapChangeRes ---------------- */
SUITE.set(37, () => {
  const r = m.wvMapChangeRes();
  ck(37, '包体恒为空对象', Object.keys(r).length === 0);
  const t = HOT.lookupType(MAP_HOT['37']);
  ck(37, 'HOT 编码 0 字节（纯信号，语义在 code）', t.encode(t.create(r)).finish().length === 0);
  const t2 = OLD.lookupType(MAP_OLD['37']);
  ck(37, 'OLD 编码 0 字节', t2.encode(t2.create(r)).finish().length === 0);
});

/* ---------------- 汇总 ---------------- */
let pass = 0;
for (const id of IDS) {
  const g = groups.get(id) ?? [];
  try { SUITE.get(id)(); } catch (e) { ck(id, '构造/编码抛错: ' + (e && e.message), false); }
  const g2 = groups.get(id) ?? [];
  const bad = g2.filter(([, v]) => !v);
  const ok = g2.length > 0 && bad.length === 0;
  if (ok) pass++;
  console.log((ok ? '  ok ' : 'FAIL ') + String(id).padStart(2) + '  ' + g2.length + ' 项' + (ok ? '' : '  失败: ' + bad.map(([k]) => k).join(' | ')));
}
console.log('PASS wv-unit ' + pass + '/' + IDS.length);
process.exit(pass === IDS.length ? 0 : 1);
