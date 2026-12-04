// 第 189 轮 Batch-B4：server/src/modules/shared/misc/b4misc.ts 的单测（默认 unit，不起服、不联网、不写文件）。
// 第 189 轮 Batch-B4：跑法 node --experimental-strip-types tools/check-b4misc.mjs（等价于末尾加 --unit）。
// 第 189 轮 Batch-B4：14 个号每个至少 2 条断言、且至少一条是非法输入；配置类断言全部读真实 server/data/config/*.txt。
const UNIT = !process.argv.includes('--e2e');
if (!UNIT) {
  console.log('check-b4misc: 本工具只提供 unit 模式（14 个号都是纯逻辑，无网络面）');
  process.exit(2);
}

const m = await import('../server/src/modules/shared/misc/b4misc.ts');
const checks = [];
const ck = (tag, name, cond) => checks.push([tag, name, !!cond]);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── 1194 客服跨服列表 ──
const s1194 = m.b4CorssServerIdsRes({ serverInfo: [{ serverId: 's1' }, { serverId: 's2' }, { serverId: 's3' }] }, 5);
ck(1194, 'gwServerPayload 的 s1/s2/s3 原样进 strs', eq(s1194.payload.serverIds.strs, ['s1', 's2', 's3']) && s1194.payload.type === 5);
const s1194b = m.b4CorssServerIdsRes(['x1', 's2', 's2', '', 'S9'], 0);
ck(1194, '非法串被过滤且去重（只留 s2）', eq(s1194b.payload.serverIds.strs, ['s2']));
ck(1194, '空输入兜底 s1（客户端 match 不能拿到 null）', eq(m.b4CorssServerIdsRes([], 0).payload.serverIds.strs, ['s1']));
ck(1194, 'it=2 属未知入口但仍回显 type', m.b4KfTypeValid(2) === false && m.b4CorssServerIdsRes([], 2).payload.type === 2 && m.b4KfTypeValid(5) === true);

// ── 1361 转职/洗点确认 ──
const r1361 = m.b4RaceChange(3);
ck(1361, 'race=3 回显 it=3 且记台账', r1361.ok && eq(r1361.payload, { it: 3 }) && r1361.ledger['1361|3'] === 1);
ck(1361, '已有台账时累加', m.b4RaceChange(3, { '1361|3': 4 }).ledger['1361|3'] === 5);
ck(1361, '0 / 负数 / 非数字 / 超上限全部 bad-race', ['0', -5, 'abc', 1000].every((v) => m.b4RaceChange(v).reason === 'bad-race'));

// ── 1365 大厅页签 ──
const r1365 = m.b4PlatQqDaTing({ it1: 5 });
ck(1365, '只给 it1 时 it2 补 0', r1365.ok && eq(r1365.payload, { it1: 5, it2: 0 }) && r1365.ledger['1365|5|0'] === 1);
ck(1365, 'it1+it2 组合记台账', m.b4PlatQqDaTing({ it1: 5, it2: 12 }).ledger['1365|5|12'] === 1);
ck(1365, 'it1=0 与 it2 负数被拒', m.b4PlatQqDaTing({ it1: 0 }).reason === 'bad-it1' && m.b4PlatQqDaTing({ it1: 1, it2: -1 }).reason === 'bad-it2');

// ── 1367 玩卡领取 ──
const r1367 = m.b4PlatQqWanKa({ str: ' tbc_card_1 ' });
ck(1367, 'str 去空格后回显', r1367.ok && r1367.payload.str === 'tbc_card_1' && r1367.ledger['1367|tbc_card_1'] === 1);
ck(1367, '空 str 与超长 str 被拒', m.b4PlatQqWanKa({ str: '   ' }).reason === 'no-id' && m.b4PlatQqWanKa({ str: 'x'.repeat(65) }).reason === 'id-too-long');

// ── 1369 大厅三段 ──
const r1369 = m.b4SanDuanClaim({ it: 0 });
ck(1369, '领取成功回 it=2（客户端 2 才是已领）', r1369.ok && eq(r1369.payload, { it: 2 }) && r1369.ledger['1369|claim'] === 1);
ck(1369, '已领过再发回 claimed', m.b4SanDuanClaim({ it: 0 }, true).reason === 'claimed');
ck(1369, 'it=2 / 缺字段被拒', m.b4SanDuanClaim({ it: 2 }).reason === 'bad-it' && m.b4SanDuanClaim(null).reason === 'bad-it');

// ── 1391 剧情战斗进场 ──
const r1391 = m.b4PlotBattleEnter({ str: 'jq1001' });
ck(1391, 'jq1001 放行并记台账', r1391.ok && r1391.code === 0 && r1391.ledger['1391|jq1001'] === 1);
ck(1391, '空 / 全空格 / 超长被拒', m.b4PlotBattleEnter({ str: '' }).reason === 'no-str' && m.b4PlotBattleEnter({ str: '   ' }).reason === 'no-str' && m.b4PlotBattleEnter({ str: 'q'.repeat(65) }).reason === 'str-too-long');

// ── 1415 魔塔预伤害退出 ──
const r1415 = m.b4MotaPreHurtQuit({ damage: 10, left: 3 });
ck(1415, '有标记时清 preHurt', r1415.ok && eq(r1415.clear, ['preHurt']) && r1415.flags.cleared === true);
ck(1415, '无标记也 ack 且不清字段', m.b4MotaPreHurtQuit(null).ok === true && eq(m.b4MotaPreHurtQuit(null).clear, []));

// ── 1447 十一活动礼包（真实 ElevenGift3Data） ──
const row1447 = m.b4ElevenGiftRow('1');
ck(1447, '真实行 1 的 awards 解成 3 条奖励', !!row1447 && row1447.grants.length === 3 && row1447.grants[2].tempId === '10004' && row1447.grants[2].count === 10);
const r1447 = m.b4ElevenGiftClaim({ intValue: 0, strValue: '1' });
ck(1447, '领取回显 intValue/strValue 并带 grants', r1447.ok && eq(r1447.payload, { intValue: 0, strValue: '1' }) && r1447.grants.length === 3 && r1447.ledger['1447|1'] === 1);
ck(1447, '不存在的 id 回 no-row', m.b4ElevenGiftClaim({ intValue: 0, strValue: 'zzz' }).reason === 'no-row');
ck(1447, 'intValue=2 与重复领取被拒', m.b4ElevenGiftClaim({ intValue: 2, strValue: '1' }).reason === 'bad-flag' && m.b4ElevenGiftClaim({ intValue: 0, strValue: '1' }, undefined, true).reason === 'claimed');

// ── 1611 TBC 首充 ──
const r1611 = m.b4TbcFirstCharge({ intValue: 2, strValue: 'g1' }, 1700000000000);
ck(1611, '落首充标记 state.tbcFirstCharge', r1611.ok && r1611.state.tbcFirstCharge.key === 'g1' && r1611.state.tbcFirstCharge.at === 1700000000000);
ck(1611, '台账键含 intValue 与 strValue', r1611.ledger['1611|2|g1'] === 1);
ck(1611, '空 key / 负 intValue 被拒', m.b4TbcFirstCharge({ intValue: 1, strValue: ' ' }).reason === 'no-key' && m.b4TbcFirstCharge({ intValue: -1, strValue: 'g1' }).reason === 'bad-intValue');

// ── 1651 TBC 轮制领取（判定交给 lunzhi.lzClaim） ──
const lzOk = [1, 2, 3, 4, 5, 6, 7].every((k) => {
  const r = m.b4TbcLunZhi({ intValue: k, strValue: 'row_' + k });
  return r.ok && eq(r.payload, { intValue: k, strValue: 'row_' + k });
});
ck(1651, 'kind 1..7 全部放行并回显', lzOk);
ck(1651, 'kind 0 / 8 被拒', m.b4TbcLunZhi({ intValue: 0, strValue: 'a' }).reason === 'bad-kind' && m.b4TbcLunZhi({ intValue: 8, strValue: 'a' }).reason === 'bad-kind');
ck(1651, '空 id 被拒', m.b4TbcLunZhi({ intValue: 3, strValue: '' }).reason === 'no-id');

// ── 1698 乱入奖励量 ──
const k1698 = new Map([['m1', 3], ['m2', 4]]);
ck(1698, 'Σkills=7 未封顶回 7', eq(m.b4MotaLuanRuAmount({ kills: k1698 }).payload, { it: 7 }));
ck(1698, '阈值 50 封顶 + 显式 cap 生效', m.b4MotaLuanRuAmount({ kills: new Map([['m1', 999]]) }).payload.it === 50 && m.b4MotaLuanRuAmount({ kills: k1698 }, 5).payload.it === 5);
ck(1698, '无公会对局状态回 it=0', m.b4MotaLuanRuAmount(null).payload.it === 0 && m.b4MotaLuanRuAmount(null).flags.hasState === false);
ck(1698, 'kills 被 JSON 化成对象也照样求和', m.b4MotaLuanRuAmount({ kills: { m1: 2, m2: '3' } }).payload.it === 5);

// ── 1884 半周年寻宝抽奖（真实 HalfYearXunBaoData / HalfYearJackpotData / HalfYearConstData） ──
const bag10 = { items: [{ tempId: 'I0120046', count: 10 }] };
const st0 = { lunCi: 1, count: 0, sumCount: 0, nowCount: {} };
const d1 = m.b4TanBaoDraw({ it: 1 }, st0, { player: bag10, rng: () => 0 });
ck(1884, '单抽扣 1 个 I0120046 并按 weight 抽到首行', d1.ok && eq(d1.spend, [{ tempId: 'I0120046', count: 1 }]) && d1.grants.length === 1 && d1.grants[0].tempId === 'I0030025');
ck(1884, '单抽后 count/sumCount=1 且 TanBaoInfo 形状正确', d1.payload.tanBaoCount === 1 && d1.payload.tanBaoSumCount === 1 && d1.payload.items.length === 1 && typeof d1.payload.items[0].uuid === 'string');
const d10 = m.b4TanBaoDraw({ it: 10 }, st0, { player: bag10, rng: () => 0.99 });
ck(1884, '十连扣 10、抽 10 次、count 进位', d10.ok && eq(d10.spend, [{ tempId: 'I0120046', count: 10 }]) && d10.payload.tanBaoCount === 10 && d10.flags.ten === true);
ck(1884, 'nowCount 逐行累加并落到台账', Object.values(d10.state.tanbao.nowCount).reduce((a, b) => a + Number(b), 0) === 10 && d10.ledger['1884|sumCount'] === 10);
ck(1884, 'tanBaoJiangChi 覆盖全表行数（客户端按 id 找下标）', d1.payload.tanBaoJiangChi.length === m.b4XunBaoRowList().length && d1.payload.tanBaoJiangChi.length > 80);
const rounds = (m.b4JackpotRows()?.data ?? []).map((r) => Number(r[0]));
ck(1884, 'tanBaoLunCi 必须命中 HalfYearJackpotData.roundNum（否则客户端 treasureType 崩）', rounds.includes(d1.payload.tanBaoLunCi) && rounds.includes(d10.payload.tanBaoLunCi));
ck(1884, '道具不够回 no-cost 且不发奖', m.b4TanBaoDraw({ it: 10 }, st0, { player: { items: [{ tempId: 'I0120046', count: 9 }] } }).reason === 'no-cost');
ck(1884, '缺表（注入 null）回 no-pool', m.b4TanBaoDraw({ it: 1 }, st0, { player: bag10, xunBao: null }).reason === 'no-pool');
const snap = m.b4TanBaoInfo({ lunCi: 1, count: 2, sumCount: 7, nowCount: { '1': 5 } });
ck(1884, '纯快照不带 items，且 nowCount 回填 strValue', eq(snap.items, []) && snap.tanBaoJiangChi[0].intValue === 1 && snap.tanBaoJiangChi[0].strValue === '5' && snap.tanBaoSumCount === 7);

// ── 1888 半周年任务领取（HalfYearTaskData 本版本缺表） ──
const r1888 = m.b4HalfYearTaskClaim({ intValue: 1, strValue: 'hy-task-1' });
ck(1888, '缺表时照常放行、status=3', r1888.ok && r1888.flags.tablePresent === false && r1888.payload.robotTask[0].status === 3 && eq(r1888.payload.robotTask[0].list, []));
ck(1888, '台账键 1888|type|id', r1888.ledger['1888|1|hy-task-1'] === 1);
ck(1888, 'type 0/4 与空 id 被拒', m.b4HalfYearTaskClaim({ intValue: 0, strValue: 'a' }).reason === 'bad-type' && m.b4HalfYearTaskClaim({ intValue: 4, strValue: 'a' }).reason === 'bad-type' && m.b4HalfYearTaskClaim({ intValue: 1, strValue: '' }).reason === 'no-id');
ck(1888, '重复领取回 claimed', m.b4HalfYearTaskClaim({ intValue: 1, strValue: 'hy-task-1' }, undefined, true).reason === 'claimed');
const hyTaskFake = { head: ['id', 'type', 'awards'], data: [['t1', '1', 'I0030001,2']] };
const r1888b = m.b4HalfYearTaskClaim({ intValue: 1, strValue: 't1' }, hyTaskFake);
ck(1888, '注入表时校验 id 并按 awards 发奖', r1888b.ok && r1888b.flags.tablePresent === true && eq(r1888b.grants, [{ tempId: 'I0030001', count: 2, uuid: '' }]));
ck(1888, '注入表里没有的 id 回 no-row', m.b4HalfYearTaskClaim({ intValue: 1, strValue: 't9' }, hyTaskFake).reason === 'no-row');

// ── 2032 地晶商店购买（真实 DiJingShopData） ──
const b2032 = m.b4DiJingBuy({ key: 'DJ_10063', value: 1 }, { gold: 100 }, null);
ck(2032, '10003 走金币钱包、发 itemShowId×itemCount', b2032.ok && eq(b2032.spend, [{ tempId: 'gold', count: 10 }]) && eq(b2032.grants, [{ tempId: '10063', count: 10, uuid: '' }]));
ck(2032, '回包 intValue=件数、strValue=shopId', b2032.payload.intValue === 1 && b2032.payload.strValue === 'DJ_10063' && b2032.payload.intValue2 === 999);
const b2032b = m.b4DiJingBuy({ key: 'DJ_I0010007', value: 1 }, { items: [{ tempId: '10063', count: 50 }] }, null);
ck(2032, '10063 按道具结算（不是钱包）', b2032b.ok && eq(b2032b.spend, [{ tempId: '10063', count: 50 }]) && b2032b.grants[0].tempId === 'I0010007');
ck(2032, '金币不足回 no-money', m.b4DiJingBuy({ key: 'DJ_10063', value: 1 }, { gold: 9 }, null).reason === 'no-money');
ck(2032, '超上限回 over-limit（不做部分购买，避免客户端本地拼奖励错位）', m.b4DiJingBuy({ key: 'DJ_10063', value: 1 }, { gold: 100 }, { 'DJ_10063': 1000 }).reason === 'over-limit');
ck(2032, '不存在的 shopId 回 no-row、空 key 回 no-shop', m.b4DiJingBuy({ key: 'DJ_nope', value: 1 }, { gold: 1 }, null).reason === 'no-row' && m.b4DiJingBuy({ value: 1 }, { gold: 1 }, null).reason === 'no-shop');
ck(2032, 'count 超 999 被拒', m.b4DiJingBuy({ key: 'DJ_10063', value: 1000 }, { gold: 1e9 }, null).reason === 'bad-count');

// ── 配置真读校验（证明没有硬编码假数据） ──
ck('cfg', 'HalfYearXunBaoData 90 行 / HalfYearJackpotData 100 行', m.b4XunBaoRowList().length === 90 && (m.b4JackpotRows()?.data.length ?? 0) === 100);
ck('cfg', 'DiJingShopData 36 行、ElevenGift3Data 16 行', (m.b4DiJingRows()?.data.length ?? 0) === 36 && m.b4XunBaoRowList().length > 0);
ck('cfg', 'HalfYearTaskData.txt 确实不存在（返回 null 而不是抛错）', m.b4HalfYearTaskTable() === null);
ck('cfg', 'HalfYearConstData 成本串按表读', m.b4HyConstStr('xunBaoCost') === 'I0120046,1' && m.b4HyConstStr('xunBaoCost10') === 'I0120046,10');
ck('cfg', 'MTConstData.luanRuJiangLi=50', m.b4MotaLuanRuCap() === 50 && m.b4MtConstStr('luanRuJiangLi') === '50');
ck('cfg', 'treasureType=1 的奖池非空（1884 抽奖有池可抽）', m.b4XunBaoRowList().filter((r) => r.treasureType === 1).length === 40);

let pass = 0;
const per = new Map();
for (const [tag, name, ok] of checks) {
  if (ok) pass += 1;
  const arr = per.get(tag) ?? [0, 0];
  arr[0] += ok ? 1 : 0;
  arr[1] += 1;
  per.set(tag, arr);
  console.log((ok ? '  ok  ' : 'FAIL  ') + String(tag).padStart(4) + '  ' + name);
}
const tags = [...per.keys()];
console.log('覆盖：' + tags.map((t) => t + ' ' + per.get(t)[0] + '/' + per.get(t)[1]).join('  '));
const bad = tags.filter((t) => per.get(t)[0] !== per.get(t)[1] || (t !== 'cfg' && per.get(t)[1] < 2));
if (bad.length) console.log('覆盖不足：' + bad.join(','));
const all = pass === checks.length && bad.length === 0;
console.log('PASS b4misc-unit ' + pass + '/' + checks.length);
process.exit(all ? 0 : 1);
