// 第 189 轮 Batch-A2：角色状态 / 技能状态推送 15 个 id 的载荷构造单元校对。
// 只跑纯函数 + 离线 proto 编解码，不连服务器、不写存档、不碰 index.ts：
//   node tools/check-charstate.mjs
// 覆盖 46/50/72/85/86/90/113/114/115/116/117/118/119/120/122，每个 id 一组断言，
// 末行汇总 PASS cs-unit n/15（进程退出码 0 才算过）。
//
// 编码侧与线上同一条路：先 t.verify(obj)（index.ts 的 ctx.send -> encodeResp 就是这么卡的），
// 再 encode/decode。decode 用 defaults:false（与 server/src/core/proto.ts 同口径），
// 于是「字段缺席」和「字段值 0」在断言里是可区分的 —— 这一层正是 117/120 这类
// 「客户端按 0==intValue2 分支」的协议最容易踩空的地方：0 必须是显式写进去的键。
// 另外每个 id 都核对 OLD 表的 resp 映射：46/50/72/90/118/119/120/122 在旧表里根本没有映射
// （encodeResp 会抛 no response type），114 在旧表里是另一个形状（Id2Msg），
// 这两类在接线时必须用 isHot() 拦掉，别指望 protobufjs 帮忙。
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const m = await import('../server/src/modules/gm/charstate.ts');
const HOT = protobuf.loadSync('proto/hot/gamepb.proto');
const OLD = protobuf.loadSync('proto/hot/gamepb.proto');
const MAP_HOT = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8')).resp;
const MAP_OLD = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8')).resp;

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
const throws = (fn) => {
  try { fn(); return false; } catch { return true; }
};

const SIZES = m.csTableSizes();
const SUITE = new Map();
const IDS = [46, 50, 72, 85, 86, 90, 113, 114, 115, 116, 117, 118, 119, 120, 122];

/* ---------------- 46 AroundMonster ---------------- */
SUITE.set(46, () => {
  const one = m.csEyePets([{ tId: 'lr_bao1', id: 'p1', x: 3, y: 4, dir: 2, curHp: 5, maxHp: 9, belongTo: 'powner', points: [{ x: 1, y: 1, px: 10, py: -10 }] }]);
  ck(46, 'monsterMsgList 有 1 行', one.monsterMsgList.length === 1);
  const r0 = one.monsterMsgList[0];
  ck(46, 'id/tId/x/y/dir 原样', r0.id === 'p1' && r0.tId === 'lr_bao1' && r0.x === 3 && r0.y === 4 && r0.dir === 2);
  ck(46, 'curHp/maxHp 是字符串（客户端按 string 读血条）', r0.curHp === '5' && r0.maxHp === '9' && typeof r0.curHp === 'string');
  ck(46, 'moveSpeed 缺省 100（客户端 0.01 倍解释 = 1 格/秒）', r0.moveSpeed === 100);
  ck(46, 'points 保留 px/py（py 可为负）', r0.points.length === 1 && r0.points[0].px === 10 && r0.points[0].py === -10);
  ck(46, 'belongTo 透传（客户端 checkOwnerPetCount 用它）', r0.belongTo === 'powner');
  const def = m.csEyePets([{ tId: 'lr_bao1', id: 'p2' }]).monsterMsgList[0];
  ck(46, '不给血时用 ZhaoHuanWuData.hpVal 兜底（110）', def.maxHp === '110' && def.curHp === '110');
  ck(46, '不给 lv 时用表里的 lv（1）', def.lv === 1);
  ck(46, '脏 tId 抛错（客户端 addEyePets 遇未知 tId 整帧 return，宁可不发）', throws(() => m.csEyePets([{ tId: 'NO_SUCH_PET', id: 'p3' }])));
  ck(46, '空数组给空数组而不是 undefined（别让客户端读 .length 崩）', Array.isArray(m.csEyePets([]).monsterMsgList) && m.csEyePets([]).monsterMsgList.length === 0);
  const o = hot(46, one);
  ck(46, 'HOT 编码保留 tId 与字符串 hp', o.monsterMsgList[0].tId === 'lr_bao1' && o.monsterMsgList[0].curHp === '5');
  ck(46, 'ZhaoHuanWuData 720 行（tId 白名单来源）', SIZES.ZhaoHuanWuData === 720);
  ck(46, 'OLD 表无 46 resp（encodeResp 会抛 no response type）', MAP_OLD['46'] === undefined);
});

/* ---------------- 50 IdMsg ---------------- */
SUITE.set(50, () => {
  const s = m.csTeamFubenLog('第 3 层 输出');
  ck(50, 'str 原样', s.str === '第 3 层 输出');
  ck(50, 'undefined 退空串', m.csTeamFubenLog(undefined).str === '');
  ck(50, 'HOT 编码保留 str', hot(50, s).str === '第 3 层 输出');
  ck(50, 'OLD 表无 50 resp', MAP_OLD['50'] === undefined);
});

/* ---------------- 72 StrengthVerList ---------------- */
SUITE.set(72, () => {
  // r378 Batch 19P：形状按官服 captures/official/20261124-s1 line 143 逐字段重写。
  const EQUIPS = [
    { tempId: 'F02000009', uuid: 'u9', currIndexX: 3, currIndexY: 9 },
    { tempId: 'F02000005', uuid: 'u5', currIndexX: 3, currIndexY: 5 },
    { tempId: 'F02000008', uuid: 'u8', currIndexX: 3, currIndexY: 8 },
  ];
  const T = m.csStrengthVerList({
    playerId: 'p1', strengLvs: { '2:0': 5, '2:15': 600 }, equips: EQUIPS, usingEquipIndex: 3,
    playerInfo: { playerMsg: { id: 'p1', chenghaoId: 'CHID0098' }, isLook: 1 },
  });
  ck(72, '4 组 = 每 (verNum,type) 单独成组（官服 v0t2/v1t2/v0t3/v1t3）',
    T.list.length === 4 && T.list.map((v) => 'v' + v.verNum + 't' + v.list[0].type).join(',') === 'v0t2,v1t2,v0t3,v1t3');
  ck(72, '每组内层 list 恒 1 条（官服同形）', T.list.every((v) => v.list.length === 1));
  const [v0t2, , v0t3] = T.list.map((v) => v.list[0]);
  ck(72, 'zbStrengLvs 只发 1 组 weidu=2（删掉旧的 weidu=1..7 七组）',
    v0t2.zbStrengLvs.length === 1 && v0t2.zbStrengLvs[0].weidu === 2);
  ck(72, 'zbStrengLvs 16 条、it1=部位（客户端 findSuitNum 读 [0].lvs 逐条数）',
    v0t2.zbStrengLvs[0].lvs.length === 16 && v0t2.zbStrengLvs[0].lvs.every((x, i) => x.it1 === i));
  ck(72, '存档 2:<部位> 的等级落进唯一 weidu=2 组（旧代码落 weidu=2 但 [0] 是 weidu=1 ⇒ 恒 0）',
    v0t2.zbStrengLvs[0].lvs[0].it2 === 5 && v0t2.zbStrengLvs[0].lvs[15].it2 === 600);
  ck(72, 'typeLvs 恒 1 组 weidu=2 / 16 条（旧代码完全没有 ⇒ isCheckTabOpen 抛 TypeError）',
    [v0t2, v0t3].every((s) => (s.typeLvs || []).length === 1 && s.typeLvs[0].weidu === 2 && s.typeLvs[0].lvs.length === 16));
  ck(72, 'typeLvs 带真实等级（四组内容相同，官服口径）',
    T.list.every((v) => v.list[0].typeLvs[0].lvs[0].it2 === 5 && v.list[0].typeLvs[0].lvs[15].it2 === 600));
  ck(72, 'zbStrengLvs 只有 (verNum=0,type=2) 带真实等级，其余三组全 0（官服实测）',
    v0t2.zbStrengLvs[0].lvs[0].it2 === 5 &&
    T.list.filter((v) => !(v.verNum === 0 && v.list[0].type === m.CS_STRENGTH_ADV))
      .every((v) => v.list[0].zbStrengLvs.every((g) => g.lvs.every((x) => x.it2 === 0))));
  ck(72, 'type=2 与 type=3 的 ItemsResp.items 都填已穿装备（旧代码 type3 恒空 ⇒ 英雄页 16 格全灰）',
    T.list.every((v) => (v.list[0].ItemsResp.items || []).length === EQUIPS.length));
  ck(72, 'ItemsResp.items 按 currIndexY 升序（官服 0,5,6,7,8,9,10,11 口径）',
    v0t2.ItemsResp.items.map((e) => e.currIndexY).join(',') === '5,8,9');
  ck(72, 'usingEquipIndex 下发真实已穿页（旧代码恒 0）',
    T.list.every((v) => v.list[0].usingEquipIndex === 3));
  ck(72, 'playerInfo 恒下发（客户端 selectJobCallBack 裸读 playerInfo.playerMsg.chenghaoId）',
    T.list.every((v) => v.list[0].playerInfo && v.list[0].playerInfo.playerMsg.chenghaoId === 'CHID0098'));
  ck(72, 'suitLv 恒 0（件数由客户端 findSuitNum 自己数）', T.list.every((v) => v.list[0].suitLv === 0));
  ck(72, 'playerId 填进每行（客户端按 selfId 取）', T.list.every((v) => v.list[0].playerId === 'p1'));
  const empty = m.csStrengthVerList({ playerId: 'p1' });
  ck(72, '无存档记录时 zbStrengLvs 仍是 1 组 weidu=2 / 16 条全 0 骨架',
    empty.list[0].list[0].zbStrengLvs.length === 1 && empty.list[0].list[0].zbStrengLvs[0].weidu === 2 &&
    empty.list[0].list[0].zbStrengLvs[0].lvs.length === 16 && empty.list[0].list[0].zbStrengLvs[0].lvs[1].it2 === 0);
  ck(72, 'playerId 为空抛错', throws(() => m.csStrengthVerList({ playerId: '' })));
  const oh = hot(72, T);
  ck(72, 'HOT 编码后 verNum 0 与等级都在（0 必须显式写键）', oh.list[0].verNum === 0 && oh.list[0].list[0].zbStrengLvs[0].lvs[0].it2 === 5);
  ck(72, 'HOT 编码后 typeLvs 与 ItemsResp 不被丢（proto 字段名对得上）',
    oh.list[0].list[0].typeLvs[0].lvs.length === 16 && oh.list[0].list[0].ItemsResp.items.length === EQUIPS.length);
  ck(72, 'OLD 表连 StrengthVerList message 都没有', MAP_OLD['72'] === undefined);
});

/* ---------------- 85 CardSjResp ---------------- */
SUITE.set(85, () => {
  const c = m.csCardSj('1', 5, 1);
  ck(85, 'num 夹到配置 count（1 号条目 = 2）', c.num === 2 && c.id === '1');
  ck(85, 'status 1 原样、verNum 取配置行（0）', c.status === 1 && c.verNum === 0);
  ck(85, '未知收集 id 抛错（客户端裸读 getData(...).type）', throws(() => m.csCardSj('999999', 0, 0)));
  ck(85, 'status 只允许 0/1/2', throws(() => m.csCardSj('1', 0, 3)));
  const oh = hot(85, c);
  const oo = old(85, c);
  ck(85, 'HOT 编码保留 id/num/status/verNum', oh.id === '1' && oh.num === 2 && oh.status === 1 && oh.verNum === 0);
  ck(85, 'OLD 表 CardSjResp 少 verNum：编码不抛错但字段被丢', oo.id === '1' && oo.verNum === undefined);
  ck(85, 'CangPinShouJiData 313 行', SIZES.CangPinShouJiData === 313);
});

/* ---------------- 90 IntStrList ---------------- */
SUITE.set(90, () => {
  const l = m.csCardItemList([{ id: '1', count: 3 }, { id: '2', count: 0 }, { id: '1', count: 4 }]);
  ck(90, '重复 id 后者覆盖、顺序按首现', l.list.length === 2 && l.list[0].strValue === '1' && l.list[0].intValue === 4 && l.list[1].strValue === '2');
  ck(90, 'str 恒空串（客户端不读）', l.str === '');
  ck(90, '空列表安全', m.csCardItemList([]).list.length === 0);
  ck(90, '未知卡 id 抛错', throws(() => m.csCardItemList([{ id: 'NO_SUCH_CARD', count: 1 }])));
  const oh = hot(90, l);
  ck(90, 'HOT 编码保留数量 0（显式键，不是 undefined）', oh.list[0].intValue === 4 && oh.list[1].intValue === 0);
  ck(90, 'OLD 表无 90 resp（旧表有 IntStrList message 但没这个 id）', MAP_OLD['90'] === undefined);
});

/* ---------------- 86 AttrStatisticsResp ---------------- */
SUITE.set(86, () => {
  const a = m.csAttrStatistics([{ name: 'hpVal', value: 12.5 }, { name: 'hpVal', value: 2.5 }, { name: 'attackStrenVal', value: 3 }], 1);
  ck(86, '同名求和且保序', a.attrs.length === 2 && a.attrs[0].attrName === 'hpVal' && a.attrs[0].attrNum === '15' && a.attrs[1].attrNum === '3');
  ck(86, 'verNum 回显请求线（C2S_86 带 cangpinVerNum）', a.verNum === 1);
  ck(86, '未知词条名抛错（客户端会打 wupinShuxing 缺配置）', throws(() => m.csAttrStatistics([{ name: 'notARealAttr', value: 1 }])));
  ck(86, '空输入给空 attrs（86 客户端有判空，不像 178 必须凑 1 行）', m.csAttrStatistics([]).attrs.length === 0);
  const oh = hot(86, a);
  const oo = old(86, a);
  ck(86, 'HOT 编码 attrNum 是纯数字字符串', oh.attrs[0].attrNum === '15' && oh.attrs[0].attrName === 'hpVal');
  ck(86, 'OLD 表 AttrStatisticsResp 少 verNum：编码不抛错但字段被丢', oo.attrs.length === 2 && oo.verNum === undefined);
  const ent = m.csCardAttrEntries([{ id: '1', lv: 0 }, { id: '1', lv: 1 }]);
  ck(86, '按卡级取词条（CangPinLvData.mainMagic 全空 -> 用卡表 magicAttrs1）', ent.length === 4 && ent.every((e) => e.name === 'quanNengVal' || e.name === 'hpVal'));
  ck(86, 'lv0 -> 5/5，lv1 -> 6/6（成长值来自 mainMagicVal）', ent[0].value === 5 && ent[2].value === 6);
  const sum = m.csAttrStatistics(ent, 0);
  ck(86, '汇总 hpVal = 5 + 6 = 11', sum.attrs.find((x) => x.attrName === 'hpVal').attrNum === '11');
  ck(86, 'CangPinData 1038 行 / 21 个词条名 / CangPinLvData 11408 行',
    SIZES.CangPinData === 1038 && SIZES.cangPinAttrNames === 21 && SIZES.CangPinLvData === 11408);
});

/* ---------------- 113 IdsMsg ---------------- */
SUITE.set(113, () => {
  const p = m.csReleaseCondSkill(['10000', '10000', '10000001']);
  ck(113, '去重且保留技能 id 字符串', p.strs.length === 2 && p.strs[0] === '10000' && p.strs[1] === '10000001');
  ck(113, '空数组安全', m.csReleaseCondSkill([]).strs.length === 0);
  ck(113, '未知技能 id 抛错', throws(() => m.csReleaseCondSkill(['BAD_SKILL'])));
  ck(113, 'HOT 编码保留 strs', hot(113, p).strs.length === 2);
  ck(113, 'OLD 表 IdsMsg 同形', old(113, p).strs[0] === '10000');
  ck(113, 'SkillData 2287 行（技能白名单来源）', SIZES.SkillData === 2287);
});

/* ---------------- 114 Int2Str2Msg ---------------- */
SUITE.set(114, () => {
  const set = m.csSingAttrChanged('10000', 3, 15000);
  ck(114, '设置态 strValue2 = 0 串（非空且非 1 才算设置）', set.strValue === '10000' && set.strValue2 === '0' && set.intValue === 3 && set.intValue2 === 15000);
  const rm = m.csSingAttrChanged('10000', 0, 0, true);
  ck(114, '移除态 strValue2 = 1', rm.strValue2 === '1' && rm.intValue === 0);
  ck(114, '未知技能 id 抛错', throws(() => m.csSingAttrChanged('NO_SKILL', 1, 1)));
  const oh = hot(114, set);
  ck(114, 'HOT 编码两个 int 都在（intValue2 缺席会让客户端两条分支都不走）', oh.intValue === 3 && oh.intValue2 === 15000 && oh.strValue2 === '0');
  ck(114, 'OLD 表 114 是 Id2Msg（形状不同，OLD 模式必须拦掉）', MAP_OLD['114'] === 'Id2Msg' && MAP_OLD['114'] !== 'Int2Str2Msg');
});

/* ---------------- 115 IdsMsg ---------------- */
SUITE.set(115, () => {
  const r = m.csResetCds(['10000', '10000']);
  ck(115, '去重且是数字型技能 id', r.strs.length === 1 && r.strs[0] === '10000');
  ck(115, 'realId 被拒（客户端 Number() 后当技能 id 用）', throws(() => m.csResetCds(['10000001'])));
  ck(115, 'HOT/OLD 编码同形', hot(115, r).strs[0] === '10000' && old(115, r).strs[0] === '10000');
});

/* ---------------- 116 IntStrMsg ---------------- */
SUITE.set(116, () => {
  const add = m.csExpendChanged('10000');
  ck(116, '加回列表：intValue 0', add.strValue === '10000' && add.intValue === 0);
  const rem = m.csExpendChanged('10000', true);
  ck(116, '移出列表：intValue 1', rem.intValue === 1);
  ck(116, 'HOT 编码 intValue 0 仍是显式 0', hot(116, add).intValue === 0);
  ck(116, 'OLD 表 IntStrMsg 可编（字段号与 HOT 不同）', old(116, rem).intValue === 1 && old(116, rem).strValue === '10000');
});

/* ---------------- 117 Int2StrMsg ---------------- */
SUITE.set(117, () => {
  const one = m.csCDChanged('10000', 8000);
  ck(117, '一次性：intValue2 = 0', one.strValue === '10000' && one.intValue === 8000 && one.intValue2 === 0);
  const per = m.csCDChanged('10000', 8000, true);
  ck(117, '常驻：intValue2 = 1', per.intValue2 === 1);
  ck(117, 'HOT 编码 intValue2 0 显式存在（客户端 0==intValue2 判分支）', hot(117, one).intValue2 === 0);
  ck(117, 'realId 被拒（客户端 Number(strValue) 当 id）', throws(() => m.csCDChanged('10000001', 1)));
  ck(117, 'OLD 表 Int2StrMsg 可编（strValue=1/intValue2=2/intValue=3）', old(117, per).intValue2 === 1 && old(117, per).intValue === 8000);
});

/* ---------------- 118 PathReq ---------------- */
SUITE.set(118, () => {
  const p = m.csDragonSkillPath({ id: 'p1', realId: '10000001', pathTime: 600, mapId: 'm1001', type: 0,
    points: [{ x: 1, y: 2, px: 10, py: -20 }, { x: 3, y: 4, px: 30, py: -40 }] });
  ck(118, 'points 两两成段（2 点 = 1 段）', p.points.length === 2 && p.points[0].px === 10 && p.points[1].px === 30);
  ck(118, 'py 负数原样（客户端取负后算像素角）', p.points[0].py === -20);
  ck(118, 'realId/pathTime/mapId/type 原样', p.realId === '10000001' && p.pathTime === 600 && p.mapId === 'm1001' && p.type === 0);
  ck(118, '奇数个 points 抛错（客户端会切出 1 元素段再读 a[1].px）',
    throws(() => m.csDragonSkillPath({ id: 'p1', realId: '10000001', points: [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }] })));
  ck(118, '少于 2 个 points 抛错', throws(() => m.csDragonSkillPath({ id: 'p1', realId: '10000001', points: [{ x: 1, y: 1 }] })));
  ck(118, '未知 realId 抛错（客户端 getSkillConfig 取不到直接 return）',
    throws(() => m.csDragonSkillPath({ id: 'p1', realId: '123456789', points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] })));
  const oh = hot(118, p);
  ck(118, 'HOT 编码保留 realId/points/pathTime', oh.realId === '10000001' && oh.points[0].px === 10 && oh.pathTime === 600);
  ck(118, 'OLD 表连 PathReq message 都没有', MAP_OLD['118'] === undefined);
});

/* ---------------- 119 IntStrMsg ---------------- */
SUITE.set(119, () => {
  const r = m.csIgnoreCondition('10000', 2);
  ck(119, 'intValue = 剩余免判次数', r.intValue === 2 && r.strValue === '10000');
  ck(119, '0 次抛错（等于没下发）', throws(() => m.csIgnoreCondition('10000', 0)));
  ck(119, 'HOT 编码保留 strValue', hot(119, r).strValue === '10000');
  ck(119, 'OLD 表无 119 resp', MAP_OLD['119'] === undefined);
});

/* ---------------- 120 IntStrMsg ---------------- */
SUITE.set(120, () => {
  const cur = m.csCurCdChanged('10000', 4500);
  ck(120, 'CD 值原样', cur.strValue === '10000' && cur.intValue === 4500);
  ck(120, 'HOT 编码保留 intValue', hot(120, cur).intValue === 4500);
  ck(120, 'realId 被拒（Number(strValue) 当 id）', throws(() => m.csCurCdChanged('10000001', 1)));
  ck(120, 'OLD 表无 120 resp', MAP_OLD['120'] === undefined);
});

/* ---------------- 122 IntStrMsg ---------------- */
SUITE.set(122, () => {
  const r = m.csIgnoreHP('10000', 3);
  ck(122, 'intValue = 剩余免判次数', r.intValue === 3 && r.strValue === '10000');
  ck(122, '负数抛错', throws(() => m.csIgnoreHP('10000', -1)));
  ck(122, 'HOT 编码保留 strValue', hot(122, r).strValue === '10000');
  ck(122, 'OLD 表无 122 resp', MAP_OLD['122'] === undefined);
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
console.log('表规模：' + Object.keys(SIZES).map((k) => k + '=' + SIZES[k]).join(' '));
console.log('PASS cs-unit ' + pass + '/' + IDS.length);
process.exit(pass === IDS.length ? 0 : 1);
