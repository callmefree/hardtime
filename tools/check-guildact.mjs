// tools/check-guildact.mjs - 第 189 轮 Batch-B3d/C1：187 / 1119 / 1123 公会族纯逻辑单测
// 用法：node tools/check-guildact.mjs --unit
// 覆盖协议（双表实测，2026-11-19 复核 proto/msgmap.json 与 proto/hot/msgmap.json）：
//   187  GuildZhaoJiUI     OLD req=SkillQuick resp=SkillQuick / HOT req=SkillQuick(+auto) resp=SkillQuick
//        客户端 sendPbMsg 的 strValue/strValue2/strValue3 全部被 SkillQuick 丢掉 → 线上恒空包，
//        故 187 单测同时覆盖「线形状空包」与「客户端形状补全」。无 S2C_187 消费者。
//   1119 GuildHuobanItem   OLD 无 req/resp / HOT req=IntStrMsg resp=无（只能 ackCode）
//        客户端 sendMsgCallBack 的 extra 参数先入栈 → 回调只看 code==0，方案序号取 extra；
//        方案序号 0..SkillOrderData.skillOrderTxt 非空行数-1（当前 24 行）。
//   1123 GuildDuiJueDlg    OLD 无 req/resp / HOT req=IntStr2Msg resp=IntMsg{it}
//        battleLevels=[80,100,120,150] 与 GongHuiZhanConstData.diffPercentLv 4 档对齐；
//        serverId 必须是 s\d+（GuildDuiJueDlg.onShowGuildInfo 会 match(/s(\d+)/)[1]）。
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
  console.log('usage: node tools/check-guildact.mjs --unit');
  console.log('（本模块是纯逻辑，无服务端探针；端到端由 tools/check-all.mjs 在接线后覆盖）');
  process.exit(0);
}

const M = await import('../server/src/modules/guild/guildact.ts');
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);

const P = (over) => ({ id: 'p1', name: '测试一', lv: 30, vocation: 1, mapId: 'm1001', ...over });

/* ---------------- 接线表 ---------------- */
ck('GUILDACT_IDS = [187,1119,1123]', M.GUILDACT_IDS.join(',') === '187,1119,1123');
const meta = M.guildactMeta();
ck('guildactMeta 覆盖 3 个 id', meta.length === 3 && meta.map((m) => m.id).join(',') === '187,1119,1123');
const m187 = meta.find((m) => m.id === 187);
const m1119 = meta.find((m) => m.id === 1119);
const m1123 = meta.find((m) => m.id === 1123);
ck('187 双表 req/resp 都是 SkillQuick', m187.old.req === 'SkillQuick' && m187.old.resp === 'SkillQuick' && m187.hot.req === 'SkillQuick' && m187.hot.resp === 'SkillQuick');
ck('1119 OLD 无类型 / HOT req IntStrMsg 无 resp', m1119.old.req === '' && m1119.old.resp === '' && m1119.hot.req === 'IntStrMsg' && m1119.hot.resp === '' && m1119.ackOnly === true);
ck('1123 OLD 无类型 / HOT IntStr2Msg → IntMsg', m1123.old.req === '' && m1123.old.resp === '' && m1123.hot.req === 'IntStr2Msg' && m1123.hot.resp === 'IntMsg' && m1123.ackOnly === false);
ck('每个 id 都写了数据来源文案', meta.every((m) => typeof m.source === 'string' && m.source.length > 0));

/* ---------------- 配置表规模与派生 ---------------- */
const S = M.guildactTableSizes();
ck('SkillOrderData skillOrderTxt 非空 24 行', S.skillOrder === 24);
ck('MapConfig 166 行', S.map === 166);
ck('GongHuiZhanConstData 9 行', S.guildWarConst === 9);
ck('diffPercentLv 派生 [80,100,120,150]', S.duelLevels.join(',') === '80,100,120,150');
ck('gaDuelLevels 与客户端 battleLevels 一致', M.gaDuelLevels().join(',') === '80,100,120,150');
ck('gaMapName(m1002) = 寒霜岭', M.gaMapName('m1002') === '寒霜岭');
ck('gaMapName 表里没有的 s1001 返回空串', M.gaMapName('s1001') === '');
ck('gaSkillOrderNames 24 条', M.gaSkillOrderNames().length === 24);

/* ---------------- 187：客户端形状 vs 线形状 ---------------- */
const empty = M.ga187NormalizeReq(null);
ck('187 空包 → wireEmpty=true', empty.wireEmpty === true && empty.index === 0 && empty.skillId === '');
const emptyCheck = M.ga187Check(empty);
ck('187 线形状空包 → ok + empty-wire（只登记点击）', emptyCheck.ok === true && emptyCheck.code === 0 && emptyCheck.reason === 'empty-wire');
const client = M.ga187NormalizeReq({ strValue: 's1001', strValue2: 'm1002', strValue3: '120,88' });
ck('187 客户端形状 strValue* 被正确读取', client.transferId === 's1001' && client.mapId === 'm1002' && client.xy === '120,88' && client.wireEmpty === true);
const cliCheck = M.ga187Check(client);
ck('187 客户端形状 m1002 → ok，mapName=寒霜岭', cliCheck.ok === true && cliCheck.mapName === '寒霜岭');
const wire = M.ga187NormalizeReq({ index: 3, skillId: '10004', auto: 1 });
ck('187 线形状有字段 → wireEmpty=false', wire.wireEmpty === false && wire.index === 3 && wire.skillId === '10004' && wire.auto === 1);
ck('187 线形状技能 → ok', M.ga187Check(wire).ok === true);
ck('187 线形状 index<0 → -2', M.ga187Check(M.ga187NormalizeReq({ index: -1, skillId: 'x' })).code === -2);
ck('187 线形状无 skillId → -3', M.ga187Check(M.ga187NormalizeReq({ index: 1 })).code === -3);
ck('187 客户端形状地图不存在 → -4', M.ga187Check(M.ga187NormalizeReq({ strValue2: 's1001' })).code === -4);
const r187old = M.ga187Resp(wire, false);
const r187hot = M.ga187Resp(wire, true);
ck('187 OLD 响应只含 index/skillId（无 auto）', Object.keys(r187old).sort().join(',') === 'index,skillId');
ck('187 HOT 响应含 auto=1', r187hot.auto === 1);

/* ---------------- 1119：方案序号与伙伴校验 ---------------- */
ck('1119 合法伙伴 + 方案 0 → ok', M.ga1119Check({ strValue: 'hb1', intValue: 0 }).ok === true);
ck('1119 方案 23（最后一行）→ ok', M.ga1119Check({ strValue: 'hb1', intValue: 23 }).ok === true);
ck('1119 方案 24 越界 → -3', M.ga1119Check({ strValue: 'hb1', intValue: 24 }).code === -3);
ck('1119 无伙伴 id → -1', M.ga1119Check({ intValue: 1 }).code === -1);
ck('1119 序号非整数 → -3', M.ga1119Check({ strValue: 'hb1', intValue: 1.5 }).code === -3);
ck('1119 伙伴目录限制：未知 id → -2', M.ga1119Check({ strValue: 'stranger', intValue: 1 }, 24, ['hb1', 'hb2']).code === -2);
ck('1119 伙伴目录限制：目录内 → ok', M.ga1119Check({ strValue: 'hb2', intValue: 2 }, 24, ['hb1', 'hb2']).ok === true);
ck('1119 d 为 undefined 不抛错且 -1', (() => { try { return M.ga1119Check(undefined).code === -1; } catch { return false; } })());
const p1119 = P();
const a1119 = M.ga1119Apply(p1119, { strValue: 'hb1', intValue: 7 });
ck('1119 落档 → ok 且 idx=7', a1119.ok === true && a1119.idx === 7);
ck('1119 ga1119ProgramOf 读回落档值 7', M.ga1119ProgramOf(p1119, 'hb1') === 7);
ck('1119 未记录的伙伴返回 -1', M.ga1119ProgramOf(p1119, 'hbZ') === -1);
ck('1119 非法选择不落档', (() => { const p = P(); M.ga1119Apply(p, { strValue: 'hb1', intValue: 99 }); return M.ga1119ProgramOf(p, 'hb1') === -1 && (p.ga?.huoBanPrograms ?? {})['hb1'] === undefined; })());

/* ---------------- 1123：难度档位与 IntMsg 回包 ---------------- */
for (const lv of [80, 100, 120, 150]) {
  ck('1123 难度 ' + lv + ' 合法', M.ga1123Check({ intValue: lv, strValue: 'target1', strValue2: 's1' }).ok === true);
}
ck('1123 难度 90 不在表 → -1', M.ga1123Check({ intValue: 90, strValue: 't', strValue2: 's1' }).code === -1);
ck('1123 无 targetId → -2', M.ga1123Check({ intValue: 100, strValue2: 's1' }).code === -2);
ck('1123 serverId 必须是 s\\\\d+：非法 → -3', M.ga1123Check({ intValue: 100, strValue: 't', strValue2: '1' }).code === -3);
ck('1123 d 为 null 不抛错且 -1', (() => { try { return M.ga1123Check(null).code === -1; } catch { return false; } })());
const r1123 = M.ga1123Resp(M.ga1123Check({ intValue: 120, strValue: 't', strValue2: 's1' }));
ck('1123 IntMsg 回包 it=120', r1123.it === 120 && Object.keys(r1123).join(',') === 'it');
ck('1123 非法时回包 it=0', M.ga1123Resp(M.ga1123Check({ intValue: 90, strValue: 't', strValue2: 's1' })).it === 0);
const p1123 = P();
const a1123 = M.ga1123Apply(p1123, { intValue: 150, strValue: 'boss1', strValue2: 's3' });
ck('1123 合法选择落档（level/target/server）', a1123.ok === true && p1123.ga.duelPick.level === 150 && p1123.ga.duelPick.targetId === 'boss1' && p1123.ga.duelPick.serverId === 's3');
ck('1123 duelPick.at 是 13 位毫秒', String(p1123.ga.duelPick.at).length === 13);
ck('1123 非法选择不落档', (() => { const p = P(); M.ga1123Apply(p, { intValue: 999, strValue: 't', strValue2: 's1' }); return !p.ga?.duelPick; })());

/* ---------------- 存档隔离 / 幂等 / 清理 ---------------- */
const pA = P({ id: 'isoA' });
const pB = P({ id: 'isoB' });
M.ga1119Apply(pA, { strValue: 'hb1', intValue: 3 });
M.ga1119Apply(pB, { strValue: 'hb1', intValue: 5 });
ck('玩家存档互不串档', M.ga1119ProgramOf(pA, 'hb1') === 3 && M.ga1119ProgramOf(pB, 'hb1') === 5);
const pIdem = P();
ck('gaStateOf 幂等（重复调用同一对象）', M.gaStateOf(pIdem) === M.gaStateOf(pIdem));
M.ga1119Apply(pIdem, { strValue: 'hb1', intValue: 9 });
M.ga1123Apply(pIdem, { intValue: 80, strValue: 't', strValue2: 's2' });
M.gaReset(pIdem);
ck('gaReset 清空 1119/1123 状态', M.ga1119ProgramOf(pIdem, 'hb1') === -1 && !pIdem.ga?.duelPick);

report(checks, 'guildact-unit');
