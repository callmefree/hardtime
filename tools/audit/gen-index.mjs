#!/usr/bin/env node
/**
 * tools/audit/gen-index.mjs
 * 生成 docs/parity-matrix/INDEX.md 总台账：按客户端业务域分组，映射服务端全量文件，汇总协议/覆盖率/疑似只回话/表未消费/冻结项。
 *
 * 用法：
 *   node tools/audit/gen-index.mjs [--client client-hot] [--out docs/parity-matrix/INDEX.md] [--selfcheck]
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const argv = process.argv.slice(2);
const argOf = (name, def = '') => {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
};
const hasFlag = (name) => argv.includes(name);

const clientDirArg = argOf('--client', 'client-hot');
const outArg = argOf('--out', 'docs/parity-matrix/INDEX.md');
const outPath = path.isAbsolute(outArg) ? outArg : path.join(ROOT, outArg);

const protoIndex = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/parity-matrix/proto-index.json'), 'utf8'));
const ackOnly = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/parity-matrix/ack-only.json'), 'utf8'));
const tableConsume = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/parity-matrix/table-consume.json'), 'utf8'));

// 冻结协议号（依据 docs/STATUS.md 第 4 节冻结边界）
const FROZEN_IDS = new Map([
  [42, '跨服42'], [43, '跨服43'],
  [114, '技能改造114'], [115, '技能改造115'], [116, '技能改造116'], [117, '技能改造117'],
  [118, '技能改造118'], [119, '技能改造119'], [120, '技能改造120'], [121, '技能改造121'], [122, '技能改造122'],
  [724, '团本许愿724'], [725, '团本许愿725'],
  [751, '年兽751'],
  [779, '客服码779'],
  [1291, '魔盒1291'], [1292, '魔盒1292'], [1303, '魔盒1303'], [1304, '魔盒1304'],
  [1795, 'i18n弹窗1795'],
]);

// 客户端业务域定义（按 AUDIT_PLAN 优先顺序排列前四）
const DOMAINS = [
  { id: 'reward_claim_buy', name: '发奖/领取/购买', priority: 'P1 (优先1)', reClient: /(Gift|Reward|Award|Signed|Sign(?!Up)|Shop|Buy|Mall|Recharge|ZhanLing|ZunXiang|LeiChong|Leichong|heroJiYuan|Mail|FirstCharge|TimeGift|SevenDay|Auction|Exchange|QianDao|Vip|MonthCard|Pass)/i, reServer: /(recharge_gift|shop|herojiyuan|signin|leichong|zhanling|auction|mail)/i },
  { id: 'talent_combat', name: '天赋与战斗效果', priority: 'P2 (优先2)', reClient: /(Talent|Skill|Combat|Fight|Battle(?!front)|Buff|Attr|Partner|HuoBan|Yongbing(?!Team)|ShenQi|ZhanLu|MagicEnergy|MuZhuang|Hurt|Monster|Map|Scene|World(?!Boss)|AutoFight|Lhzq)/i, reServer: /(skill_talent|combat_scene|talent|partner|yongbing|lhzq|skillbuff)/i },
  { id: 'bag_equip_gem_forge', name: '背包/装备/宝石/铁匠铺', priority: 'P3 (优先3)', reClient: /(Bag|Item|Equip|ZhuangBei|BaoShi|ChaCao|Forge|Jingzao|Reforge|Decompose|Hecheng|HeCheng|Fuwen|HuanHua|Mount|ZuoJi|Fashion|Skin|Blacksmith|MagicBox|Upgrade|StarUp)/i, reServer: /(bag_equip|blacksmith|forge|hecheng|fuwen|decompose|upgrade|mount)/i },
  { id: 'activity', name: '活动与运营', priority: 'P4 (优先4)', reClient: /(Activity|ActManager|Spring|HalfYear|AprilFools|ElevenAct|WaiYu|XinShou|ReturnActivity|XunHuan|TBActivity|HuoDong|PeakRank|Rank|NianShou|YearBeast|Platform|HaiWai|ZhaoHui|ZhuanPan|ChouJiang|PrizeDraw|Eggs|Banner)/i, reServer: /(activity|newyearactivity|platformactivities|haiwaiactive|halfyear|qiriqiandao)/i },
  { id: 'guild_zhantuan', name: '公会与战团', priority: 'P5', reClient: /(Guild|ZhanTuan|MTManager|KaoRou|ShangHui|MoTa|HangHui)/i, reServer: /(guild|zhantuan)/i },
  { id: 'fuben_room', name: '副本与组队房间', priority: 'P6', reClient: /(Fuben|TeamFuben|TeamMap|HJZC|YongbingTeam|WorldBoss|CopyMap)/i, reServer: /(fuben_room|fuben|room)/i },
  { id: 'tbc_arena_hex', name: 'TBC/战线/竞技场/六边形', priority: 'P7', reClient: /(TBC|Tbc|Battlefront|Arena|HexGame|LunZhi)/i, reServer: /(tbc|arena|hex)/i },
  { id: 'task_main', name: '任务/主线/托管', priority: 'P8', reClient: /(Task|Quest|MainManager|MainUI|MainBottom|TuoGuan|GuaJi|YiJian|ZhuShou|Achieve|ChengJiu)/i, reServer: /(task|tuoguan)/i },
  { id: 'social_chat', name: '社交/聊天/好友', priority: 'P9', reClient: /(Social|Friend|Chat|PlayerMenu)/i, reServer: /(social)/i },
  { id: 'auth_system_misc', name: '登录/系统/杂项', priority: 'P10', reClient: /(Login|ReLogin|Auth|NetClient|GM|Setting|Notice|PlayerData|Misc)/i, reServer: /(auth|gm|misc|core\/|index\.ts)/i },
];

// 特殊已知业务归属覆盖（如 S2C_10 背包/发奖、1544 礼包等）
const FORCE_DOMAIN = new Map([
  [10, 'reward_claim_buy'],
  [1544, 'reward_claim_buy'],
  [494, 'reward_claim_buy'],
  [498, 'reward_claim_buy'],
  [500, 'reward_claim_buy'],
  [751, 'activity'],
  [1291, 'bag_equip_gem_forge'],
  [1292, 'bag_equip_gem_forge'],
  [1303, 'bag_equip_gem_forge'],
  [1304, 'bag_equip_gem_forge'],
]);

function classifyProtocol(p) {
  if (FORCE_DOMAIN.has(p.msgId)) return FORCE_DOMAIN.get(p.msgId);
  const clientFiles = [
    ...(p.clientSends || []).map((s) => s.file),
    ...(p.clientReceives || []).map((r) => r.file),
  ];
  // 优先非 NetClient 的业务文件
  const bizFiles = clientFiles.filter((f) => f !== 'NetClient.ts');
  const candidates = bizFiles.length > 0 ? bizFiles : clientFiles;
  for (const f of candidates) {
    for (const d of DOMAINS) {
      if (d.reClient.test(f)) return d.id;
    }
  }
  const srvFiles = [
    ...(p.serverHandlers || []).map((h) => h.file),
    ...(p.serverSends || []).map((s) => s.file),
  ];
  for (const f of srvFiles) {
    for (const d of DOMAINS) {
      if (d.reServer.test(f)) return d.id;
    }
  }
  return 'auth_system_misc';
}

function classifyTable(tableName) {
  for (const d of DOMAINS) {
    if (d.reClient.test(tableName)) return d.id;
  }
  return 'auth_system_misc';
}

const ackById = new Map((ackOnly.all || []).map((r) => [r.msgId, r]));

// 初始化各域统计
const stats = new Map();
for (const d of DOMAINS) {
  stats.set(d.id, {
    ...d,
    c2sCount: 0,
    s2cCount: 0,
    clientRefCount: 0,
    clientCoveredCount: 0,
    serverOnlyCount: 0,
    suspectCount: 0,
    unconsumedRuleFields: 0,
    unconsumedDisplayFields: 0,
    unhandledEnumValues: 0,
    frozenItems: [],
    serverFiles: new Set(),
  });
}

for (const p of Object.values(protoIndex.protocols || {})) {
  const domId = classifyProtocol(p);
  const st = stats.get(domId);
  const isC2S = Boolean(p.reqType) || (p.clientSends && p.clientSends.length > 0) || (p.serverHandlers && p.serverHandlers.length > 0);
  const isS2C = Boolean(p.respType) || (p.clientReceives && p.clientReceives.length > 0) || (p.serverSends && p.serverSends.length > 0);
  if (isC2S) st.c2sCount++;
  if (isS2C) st.s2cCount++;
  const hasClientRef = Boolean(p.clientReferenced) || (p.clientSends && p.clientSends.length > 0) || (p.clientReceives && p.clientReceives.length > 0);
  const hasServer = (p.serverHandlers && p.serverHandlers.length > 0) || (p.serverSends && p.serverSends.length > 0);
  if (hasClientRef) {
    st.clientRefCount++;
    if (hasServer) st.clientCoveredCount++;
  } else if (hasServer) {
    st.serverOnlyCount++;
  }
  if (ackById.get(p.msgId)?.isSuspect) st.suspectCount++;
  if (FROZEN_IDS.has(p.msgId)) st.frozenItems.push(FROZEN_IDS.get(p.msgId));
  for (const h of p.serverHandlers || []) st.serverFiles.add(h.file.replace(/^server\/src\//, ''));
  for (const s of p.serverSends || []) st.serverFiles.add(s.file.replace(/^server\/src\//, ''));
}

// 玩家交易/寄信属于社交与邮件（客户端无协议号，按 STATUS.md 计入冻结项）
stats.get('social_chat').frozenItems.push('玩家交易(无C2S)', '玩家寄信(无C2S)');

for (const f of tableConsume.fields || []) {
  const domId = classifyTable(f.table);
  const st = stats.get(domId);
  if (f.status === 'UNCONSUMED') {
    if (f.purpose === 'display') st.unconsumedDisplayFields++;
    else st.unconsumedRuleFields++;
  }
  if (f.valueAudit && f.valueAudit.unhandledValues > 0) {
    st.unhandledEnumValues += f.valueAudit.unhandledValues;
  }
}

// 生成 Markdown
const meta = protoIndex.meta || {};
const lines = [
  '# hardtime 客户端-服务端语义对齐总台账（INDEX）',
  '',
  '> 本文件由 `tools/audit/gen-index.mjs` 自动生成（Phase 1 只读静态索引）。',
  '',
  '## 扫描追溯信息',
  '',
  `- **客户端真源目录**：\`${meta.clientDir || clientDirArg}\``,
  `- **Manifest MD5**：\`${meta.manifestMd5 || 'none'}\``,
  `- **扫描客户端文件数**：${meta.clientFileCount ?? 'unknown'}`,
  `- **协议总数**：${meta.totalIds ?? 0}（proto req=${meta.protoReqCount ?? 0} / resp=${meta.protoRespCount ?? 0} / 客户端未引用=${meta.clientUnreferencedProtoCount ?? 0}）`,
  `- **疑似只回话 C2S 总数**：${ackOnly.meta?.suspectCount ?? 0} / ${ackOnly.meta?.totalHandlers ?? 0}`,
  `- **配置表规则/效果字段**：追踪 ${tableConsume.meta?.ruleFields?.total ?? tableConsume.meta?.totalTrackedFields ?? 0}（已消费 ${tableConsume.meta?.ruleFields?.consumed ?? tableConsume.meta?.consumedFields ?? 0} / 未消费 ${tableConsume.meta?.ruleFields?.unconsumed ?? tableConsume.meta?.unconsumedFields ?? 0}）；显示类字段另列（未消费 ${tableConsume.meta?.displayFields?.unconsumed ?? 0}）`,
  `- **枚举/类型字段值级覆盖**：识别 ${tableConsume.meta?.enumFieldsCount ?? 0} 个字段共 ${tableConsume.meta?.totalEnumValues ?? 0} 种取值（已处理 ${tableConsume.meta?.handledEnumValues ?? 0} / 未处理 ${tableConsume.meta?.unhandledEnumValues ?? 0}）`,
  `- **生成时间**：${new Date().toISOString()}`,
  '',
  '## 优先推进顺序（定稿）',
  '',
  '1. **发奖/领取/购买**（通用发奖函数、所有只 ack 的领取入口，详见 [grant-paths.md](grant-paths.md)）',
  '2. **天赋与战斗效果**（与 batch23k 合并，不重复）',
  '3. **背包/装备/宝石/铁匠铺**',
  '4. **活动与运营**',
  '',
  '## 模块总台账（按客户端业务域分组）',
  '',
  '| 模块 | 优先级 | C2S | S2C | 客户端引用覆盖 (≤100%) | 服务端独有号 | 疑似只回话 | 表字段未消费 | 值级未处理 | 冻结项 (FROZEN) | 状态 | 映射服务端文件（含 shared/core/index.ts） |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|',
];

let totC2S = 0, totS2C = 0, totCliRef = 0, totCliCov = 0, totSrvOnly = 0, totSus = 0, totUnc = 0, totDispUnc = 0, totValUnc = 0, totFrz = 0;
for (const d of DOMAINS) {
  const st = stats.get(d.id);
  totC2S += st.c2sCount;
  totS2C += st.s2cCount;
  totCliRef += st.clientRefCount;
  totCliCov += st.clientCoveredCount;
  totSrvOnly += st.serverOnlyCount;
  totSus += st.suspectCount;
  totUnc += st.unconsumedRuleFields;
  totDispUnc += st.unconsumedDisplayFields;
  totValUnc += st.unhandledEnumValues;
  totFrz += st.frozenItems.length;

  const cov = st.clientRefCount > 0
    ? `${st.clientCoveredCount}/${st.clientRefCount} (${Math.round((st.clientCoveredCount / st.clientRefCount) * 100)}%)`
    : '0/0 (0%)';
  const frzStr = st.frozenItems.length > 0 ? `${st.frozenItems.length} (${st.frozenItems.slice(0, 3).join(', ')}${st.frozenItems.length > 3 ? '…' : ''})` : '0';
  const srvList = [...st.serverFiles].sort().slice(0, 5).map((s) => `\`${s}\``).join(', ') + (st.serverFiles.size > 5 ? ` 等${st.serverFiles.size}文件` : '');

  lines.push(`| ${st.name} | ${st.priority} | ${st.c2sCount} | ${st.s2cCount} | ${cov} | ${st.serverOnlyCount} | ${st.suspectCount} | ${st.unconsumedRuleFields} | ${st.unhandledEnumValues} | ${frzStr} | NOT_STARTED | ${srvList} |`);
}

const totPct = totCliRef > 0 ? Math.round((totCliCov / totCliRef) * 100) : 0;
lines.push(`| **合计** | — | **${totC2S}** | **${totS2C}** | **${totCliCov}/${totCliRef} (${totPct}%)** | **${totSrvOnly}** | **${totSus}** | **${totUnc}** | **${totValUnc}** | **${totFrz}** | — | — |`);
lines.push('');
lines.push(`> 注：以上「表字段未消费」仅统计规则/效果/奖励类字段；各域显示类字段（文本/图标/排序等）未消费另列合计 **${totDispUnc}** 个（不计入主台账）。`);
lines.push('');
lines.push('## 冻结项明细（FROZEN，依据 docs/STATUS.md）');
lines.push('');
lines.push('- 跨服：42 / 43');
lines.push('- 玩家交易 / 玩家寄信：客户端无对应 C2S 入口');
lines.push('- 技能改造：114–122');
lines.push('- 团本许愿：724 / 725');
lines.push('- 年兽结算：751');
lines.push('- 客服码：779');
lines.push('- i18n 弹窗：1795');
lines.push('- 魔盒转化/腐化：1291 / 1292 / 1303 / 1304');
lines.push('');

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, lines.join('\n'));
console.log(`INDEX_WRITTEN path=${path.relative(ROOT, outPath)} modules=${DOMAINS.length} c2s=${totC2S} s2c=${totS2C} suspects=${totSus} unconsumed=${totUnc} frozen=${totFrz}`);

if (hasFlag('--selfcheck')) {
  if (totC2S < 500 || totS2C < 500 || totFrz < 15) {
    console.error('SELFCHECK FAIL: unexpected totals');
    process.exit(2);
  }
  console.log('SELFCHECK OK');
}
