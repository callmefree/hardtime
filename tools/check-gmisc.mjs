// 第 189 轮 Batch-B1：server/src/modules/shared/misc/gmisc.ts 的单测（默认 unit，不起服、不联网、不写文件）。
// 第 189 轮 Batch-B1：跑法 node --experimental-strip-types tools/check-gmisc.mjs（等价于末尾加 --unit）。
// 第 189 轮 Batch-B1：每个号至少 2 条断言，且至少一条是非法输入；配置类断言全部读真实 server/data/config/*.txt。
const UNIT = !process.argv.includes('--e2e');
if (!UNIT) {
  console.log('check-gmisc: 本工具只提供 unit 模式（13 个号都是纯逻辑，无网络面）');
  process.exit(2);
}

const m = await import('../server/src/modules/shared/misc/gmisc.ts');

const { readFileSync: readCfg } = await import('node:fs');
const SEPG = String.fromCharCode(96);
/** 按列名读 server/data/config/<name>.txt（缺表返回 []，不抛）。 */
const cfgRows = (name) => {
  let txt = '';
  try { txt = readCfg('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEPG).map((s) => s.trim());
  return ls.slice(2).map((line) => {
    const parts = line.split(SEPG);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};
const cfgRowCount = (name) => cfgRows(name).length;
const cfgCangPinCount = (type) => cfgRows('CangPinData').filter((r) => String(r.type ?? '').trim() === type).length;
/** 与 gmisc.gmKnownCommands() 同口径：按 gmParseCommand 取基础名再去重（全角逗号也算分隔）。 */
const cfgGameDataCmds = () => {
  const out = [];
  for (const r of cfgRows('GameData')) {
    const base = String(r.cmd ?? '').split(/[,;\uFF0C\uFF1B]/)[0].trim();
    if (base && !out.includes(base)) out.push(base);
  }
  return out;
};

const checks = [];
const ck = (tag, name, cond) => checks.push([tag, name, !!cond]);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── 9 GM 命令串 ──
const p1 = m.gmParseCommand('addItem,I0030012,20');
ck(9, '半角逗号切出 cmd/args', p1.cmd === 'addItem' && eq(p1.args, ['I0030012', '20']));
const p2 = m.gmParseCommand('addAtt，moveSpeedVal，10000');
ck(9, '全角逗号（表里真实写法）也切', p2.cmd === 'addAtt' && eq(p2.args, ['moveSpeedVal', '10000']));
const p3 = m.gmParseCommand('huanhua;1');
ck(9, '分号内联参数切成 args', p3.cmd === 'huanhua' && eq(p3.args, ['1']));
ck(9, '空串不抛错且 cmd 为空', eq(m.gmParseCommand(''), { cmd: '', args: [] }) && m.gmParseCommand(null).cmd === '');
ck(9, 'hh 归 readonly', m.gmCommandAllow('hh') === 'readonly');
ck(9, 'addItem 归 write', m.gmCommandAllow('addItem,I0030012,20') === 'write');
ck(9, 'clearItem 归 danger', m.gmCommandAllow('clearItem') === 'danger');
ck(9, '未登记命令按默认 readonly', m.gmCommandAllow('zzzNotACommand') === 'readonly');
const known = m.gmKnownCommands();
// P6-2：官方 1.0.486 在 GameData 新增第 30 行（tbServer），命令数随之变化，改为与表行数一致。
ck(9, 'GameData 真实命令基础名 = 表行数（1.0.486 为 30）', known.length === cfgGameDataCmds().length && known.includes('hh') && known.includes('resetArenaCount') && known.includes('tbServer'));

// ── 12 装备页签 ──
ck(12, '0/4/6 合法', m.gmEquipTabValid(0) && m.gmEquipTabValid(4) && m.gmEquipTabValid(6));
ck(12, '7 / -1 / 1.5 / "4" 非法', !m.gmEquipTabValid(7) && !m.gmEquipTabValid(-1) && !m.gmEquipTabValid(1.5) && !m.gmEquipTabValid('4'));

// ── 29 改名 ──
ck(29, '2 码点可过', m.gmNameCheck('阿飞').ok === true);
ck(29, '1 码点 too_short', m.gmNameCheck('张').reason === 'too_short');
ck(29, '13 码点 too_long', m.gmNameCheck('一二三四五六七八九十甲乙丙').reason === 'too_long');
ck(29, '含空格 bad_char', m.gmNameCheck('阿 飞').reason === 'bad_char');
ck(29, '已有同名 dup', m.gmNameCheck('阿飞', ['阿飞']).reason === 'dup');
ck(29, '空串 empty', m.gmNameCheck('').reason === 'empty');
const realWord = [...m.gmSensitiveWords()][0];
ck(29, '真实敏感词被拒（词库首词）', !!realWord && m.gmNameCheck(realWord).ok === false && m.gmNameCheck(realWord).reason === 'sensitive');
ck(29, 'intValue 只认 0/1', m.gmNameTypeValid(0) && m.gmNameTypeValid(1) && !m.gmNameTypeValid(2));

// ── 30 礼包码 ──
const g0 = m.gmGiftCodeCheck('ABC123');
ck(30, '真实 GiftData 无码表 ⇒ no_code_table', g0.ok === false && g0.reason === 'no_code_table' && eq(g0.rewards, []));
ck(30, '空码也给 no_code_table 而不是崩溃', m.gmGiftCodeCheck('').reason === 'no_code_table');
const rw = m.gmParseRewards('I0030012,20;I0030013,1;10003,60');
ck(30, 'itemId 段解析（表里真实格式）', rw.length === 3 && rw[0].tempId === 'I0030012' && rw[0].count === 20 && rw[2].tempId === '10003' && rw[2].count === 60);
ck(30, '空奖励段返回空数组', eq(m.gmParseRewards(''), []) && eq(m.gmParseRewards(';;,'), []));

// ── 40 BUG 反馈 ──
ck(40, '7 字刚好可过', m.gmFeedbackCheck('1234567').ok === true);
ck(40, '6 字 too_short', m.gmFeedbackCheck('123456').reason === 'too_short');
ck(40, '2001 字 too_long', m.gmFeedbackCheck('好'.repeat(2001)).reason === 'too_long');
ck(40, '非字符串 empty', m.gmFeedbackCheck(123).reason === 'empty');
ck(40, 'intValue 只认 0/1', m.gmFeedbackTypeValid(0) && m.gmFeedbackTypeValid(1) && !m.gmFeedbackTypeValid(3));

// ── 56 装备锁 ──
const l1 = m.gmLockToggleReq({ intValue: 0, intValue2: 3, strValue: ' u1 ' });
ck(56, '归一化 x/y/uuid', l1.ok === true && l1.x === 0 && l1.y === 3 && l1.uuid === 'u1');
ck(56, '缺 uuid 非法', m.gmLockToggleReq({ intValue: 0, intValue2: 3 }).reason === 'no_uuid');
ck(56, '坐标越界非法', m.gmLockToggleReq({ intValue: 21, intValue2: 0, strValue: 'u1' }).reason === 'bad_pos');

// ── 57 两格交换 ──
const mv = m.gmMoveParse({ Id: 'u1', currIndexX: 0, currIndexY: 1, tarIndexX: 0, tarIndexY: 2 });
ck(57, '请求归一化 from/to', mv.ok === true && mv.req.from.y === 1 && mv.req.to.y === 2 && mv.req.uuid === 'u1');
ck(57, '坐标 21 越界非法', m.gmMoveParse({ Id: 'u1', currIndexX: 0, currIndexY: 1, tarIndexX: 0, tarIndexY: 21 }).reason === 'bad_pos');
ck(57, '同格非法', m.gmMoveParse({ Id: 'u1', currIndexX: 0, currIndexY: 1, tarIndexX: 0, tarIndexY: 1 }).reason === 'same_pos');
ck(57, '缺 Id 非法', m.gmMoveParse({ currIndexX: 0, currIndexY: 1, tarIndexX: 0, tarIndexY: 2 }).reason === 'no_uuid');
const bag = [
  { uuid: 'a', tempId: 'I0030012', count: 1, bag: 0, slot: 1 },
  { uuid: 'b', tempId: 'I0030013', count: 2, bag: 0, slot: 2 },
];
const sw = m.gmMoveApply(bag, { ...mv.req, uuid: 'a' });
ck(57, '目标有物品 ⇒ 互换 slot', sw.moved === true && sw.items[0].slot === 2 && sw.items[1].slot === 1 && sw.changed.length === 2);
ck(57, '入参数组不被修改（纯函数）', bag[0].slot === 1 && bag[1].slot === 2);
const sw2 = m.gmMoveApply(bag, { uuid: 'a', from: { x: 0, y: 1 }, to: { x: 0, y: 5 } });
ck(57, '挪到空格只动一件', sw2.moved === true && sw2.changed.length === 1 && sw2.items[0].slot === 5);
ck(57, '未知 uuid 不移动', m.gmMoveApply(bag, { uuid: 'zzz', from: { x: 0, y: 1 }, to: { x: 0, y: 5 } }).moved === false);

// ── 87 藏品卡片 ──
const c9 = m.gmCardCollectState(undefined, '9');
// P6-2：官方 1.0.486 的 CangPinData type=9 从 868 条增到 1059 条，改为与表内 type 行数一致。
ck(87, 'type=9 真实 = 表里 type=9 行数（1.0.486 为 1059）', c9 && c9.id === 9 && c9.num === cfgCangPinCount('9') && c9.status === 0, c9 && c9.num);
const c10 = m.gmCardCollectState(undefined, '10');
ck(87, 'type=10 真实 = 表里 type=10 行数（170）', c10 && c10.id === 10 && c10.num === cfgCangPinCount('10'));
ck(87, '合法但无数据的 type 给 num=0', m.gmCardCollectState(undefined, '11').num === 0);
ck(87, '非整数 type ⇒ null', m.gmCardCollectState(undefined, 'abc') === null && m.gmCardCollectState(undefined, '9.5') === null);

// ── 89 分解预览 ──
const dA = m.gmDecomposeItems({ items: [{ intValue: 'I0030012', strValue: '2' }, { intValue: 'I0030012', strValue: '3' }] });
ck(89, '请求侧 {intValue:itemId,strValue:count} 归一化并合并', dA.rows.length === 1 && dA.rows[0].strValue === 'I0030012' && dA.rows[0].intValue === 5 && dA.empty === false);
const dB = m.gmDecomposeItems({ list: [{ id: 'I0010007', count: 2 }] });
ck(89, '兼容 list 键 + {id,count}', dB.rows.length === 1 && dB.rows[0].intValue === 2 && dB.rows[0].strValue === 'I0010007');
ck(89, '空输入 empty=true（handler 回 code=-1 关窗）', m.gmDecomposeItems({}).empty === true && eq(m.gmDecomposeItems({ items: [null, ''] }).rows, []));
ck(89, '输出行字段类型是 int32/int 语义', typeof dB.rows[0].intValue === 'number' && typeof dB.rows[0].strValue === 'string');

// ── 123 死亡快照 ──
ck(123, '无快照 ⇒ null', m.gmDeathSnapshot(null) === null && m.gmDeathSnapshot(undefined) === null);
const s0 = m.gmDeathSnapshot({ totalDamage: 0, overDamage: 0, skillName: '烈焰' });
ck(123, '空 damageInfo 补占位且 totalDamage>0', s0.damageInfo.length === 1 && s0.totalDamage === 1 && s0.damageInfo[0].hurtHPNum === 1);
ck(123, '占位行 targetId 是字符串（proto 是 string）', typeof s0.damageInfo[0].targetId === 'string' && s0.damageInfo[0].targetId !== '');
const s1 = m.gmDeathSnapshot({ totalDamage: 500, overDamage: 30, skillId: 'sk1', skillName: '重斩', damageInfo: [{ targetId: 't9', targetName: '骷髅', hurtHPNum: 500 }] });
ck(123, '原样保留真实快照', s1.totalDamage === 500 && s1.damageInfo.length === 1 && s1.damageInfo[0].targetName === '骷髅' && s1.skillId === 'sk1');

// ── 172 拍卖行服务器列表 ──
ck(172, '去重 + 过滤非 sN', eq(m.gmAuctionServerIds(['s2', 's1', 's2', '', 'x', null]), ['s2', 's1']));
ck(172, '空输入兜 s1', eq(m.gmAuctionServerIds([]), ['s1']) && eq(m.gmAuctionServerIds(undefined), ['s1']));

// ── 215 BOSS 状态 ──
const b1 = m.gmBossStatus(undefined, 'Xy1003101');
ck(215, '真实 monsterId 命中并带 name', b1.found === true && b1.id === 1003101 && typeof b1.name === 'string' && b1.name.length > 0);
ck(215, '真实刷新花费数组（cost 第二段）', Array.isArray(b1.refreshCost) && b1.refreshCost.length > 0 && b1.refreshCost[0] === 10);
ck(215, 'BLXy 前缀同样命中', m.gmBossStatus(undefined, 'BLXy1003101').found === true);
ck(215, '未知/空 id ⇒ found=false', m.gmBossStatus(undefined, 'NOPE').found === false && m.gmBossStatus(undefined, '').found === false);

// ── 314 副本扫荡 ──
ck(314, 'f1001 存在且 f 开头 ⇒ ok', m.gmSweepCheck('f1001').ok === true);
ck(314, 'S_f1001 不是副本 ⇒ not_fuben', m.gmSweepCheck('S_f1001').reason === 'not_fuben');
ck(314, '表里没有的 f9999 ⇒ not_found', m.gmSweepCheck('f9999').reason === 'not_found');
ck(314, '空 mapId ⇒ empty', m.gmSweepCheck('').reason === 'empty' && m.gmSweepCheck(null).reason === 'empty');

// ── peer：GM 发令口的内网/本机判定（第 190 轮） ──
ck('peer', '127.0.0.1 / ::1 是本机 ⇒ 放行', m.gmIsLocalAddr('127.0.0.1') === true && m.gmIsLocalAddr('::1') === true);
ck('peer', 'IPv4-mapped ::ffff:192.168.1.36 与 192.168.x 放行', m.gmIsLocalAddr('::ffff:192.168.1.36') === true && m.gmIsLocalAddr('192.168.1.5') === true);
ck('peer', '10/8 与 172.16-31 放行、172.32 不放行', m.gmIsLocalAddr('10.1.2.3') === true && m.gmIsLocalAddr('172.16.0.1') === true && m.gmIsLocalAddr('172.31.255.255') === true && m.gmIsLocalAddr('172.32.0.1') === false);
ck('peer', '公网地址一律拒绝（8.8.8.8 / 2001:db8::1）', m.gmIsLocalAddr('8.8.8.8') === false && m.gmIsLocalAddr('2001:db8::1') === false);
ck('peer', '空值/未定义/null 拒绝（拿不到对端就不放行）', m.gmIsLocalAddr('') === false && m.gmIsLocalAddr(undefined) === false && m.gmIsLocalAddr(null) === false);
ck('peer', 'IPv6 链路本地/ULA 放行，公网 v6 拒绝', m.gmIsLocalAddr('fe80::1') === true && m.gmIsLocalAddr('fd00::abcd') === true && m.gmIsLocalAddr('2408:8000::1') === false);

// ── v0.1 D2：ALLOW_GM / GM_ACCS（读进程 env，调用时求值） ──
const envBak = { allow: process.env.ALLOW_GM, accs: process.env.GM_ACCS };
process.env.ALLOW_GM = '0';
process.env.GM_ACCS = 'test1, test2';
ck('v01', 'ALLOW_GM=0：内网 + accId 空也拒', m.gmAllowed('192.168.1.5', '') === false);
ck('v01', 'ALLOW_GM=0：GM_ACCS 命中时公网也放行', m.gmAllowed('8.8.8.8', 'test1') === true);
ck('v01', 'ALLOW_GM=0：GM_ACCS 未命中时内网也拒', m.gmAllowed('192.168.1.5', 'other') === false);
ck('v01', 'ALLOW_GM=0：GM_ACCS 精确匹配（前缀不算）', m.gmAllowed('192.168.1.5', 'test1x') === false);
process.env.ALLOW_GM = '1';
delete process.env.GM_ACCS;
ck('v01', 'ALLOW_GM=1：内网放行、公网拒', m.gmAllowed('10.0.0.1', '') === true && m.gmAllowed('8.8.8.8', '') === false);
delete process.env.ALLOW_GM;
ck('v01', '缺省 ALLOW_GM=1（兼容旧门禁）', m.gmAllowed('127.0.0.1', '') === true && m.gmAllowed('1.1.1.1', '') === false);
if (envBak.allow === undefined) delete process.env.ALLOW_GM; else process.env.ALLOW_GM = envBak.allow;
if (envBak.accs === undefined) delete process.env.GM_ACCS; else process.env.GM_ACCS = envBak.accs;

// ── 配置真读校验（证明没有硬编码假数据） ──
const st = m.gmConfigStats();
ck('cfg', 'GameData 行数 = 表行数（1.0.486 为 30）', st.gameData === cfgRowCount('GameData'));
ck('cfg', 'UserName1 1784 / UserName2 10604 行', st.userName1 === 1784 && st.userName2 === 10604);
ck('cfg', '敏感词去重 15431 个', st.sensitiveWords === 15431);
// P6-2：CangPinData 1038→1229、GiftData 432→515 是官方 1.0.486 新增内容；改为与各表行数一致。
ck('cfg', 'CangPin / xiyou / Fuben / Gift 行数与各表一致', st.cangPin === cfgRowCount('CangPinData') && st.xiyou === 32 && st.fuben === cfgRowCount('FubenConfig') && st.gift === cfgRowCount('GiftData'),
  `CangPin=${st.cangPin} Gift=${st.gift}`);
ck('cfg', 'GiftData 无 code 列（-1）', st.giftCodeCol === -1);

let pass = 0;
const per = new Map();
for (const [tag, name, ok] of checks) {
  if (ok) pass += 1;
  const arr = per.get(tag) ?? [0, 0];
  arr[0] += ok ? 1 : 0;
  arr[1] += 1;
  per.set(tag, arr);
  console.log((ok ? '  ok  ' : 'FAIL  ') + String(tag).padStart(3) + '  ' + name);
}
const tags = [...per.keys()];
console.log('覆盖：' + tags.map((t) => t + ' ' + per.get(t)[0] + '/' + per.get(t)[1]).join('  '));
const bad = tags.filter((t) => per.get(t)[0] !== per.get(t)[1] || (t !== 'cfg' && per.get(t)[1] < 2));
if (bad.length) console.log('覆盖不足：' + bad.join(','));
const all = pass === checks.length && bad.length === 0;
console.log('PASS gmisc-unit ' + pass + '/' + checks.length);
process.exit(all ? 0 : 1);
