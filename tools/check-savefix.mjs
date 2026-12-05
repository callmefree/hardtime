// tools/check-savefix.mjs — 第 225 轮：存档一致性自愈（server/src/core/savefix.ts）离线单测 + 真实存档副本守恒断言。
// 不依赖起服：直接 import .ts 纯函数（Node 24 类型剥离）；真实存档只操作 /workspace/.tmp 下的副本。
// 覆盖：audit 四类识别 / repair 只动 slot 与挂牌指针 / 幂等 / 守恒（uuid、件数、count 总和、经济任务字段）/
//       savefixStartup 的 SAVEFIX=0（不写盘）与 =1（备份 + 落盘 + 清 legacy 键）分支。
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { auditWorld, repairWorld, savefixStartup, knownItemIds, BAG_SLOT_CAP } from '../server/src/core/savefix.ts';
import { bankPages, pageCapacity } from '../server/src/modules/bag_equip/bank.ts';

let pass = 0;
let fail = 0;
const t = (name, cond, extra) => {
  if (cond) pass++;
  else { fail++; console.log('FAIL ' + name + (extra === undefined ? '' : ' :: ' + JSON.stringify(extra))); }
};

const P = (id, items, auctions) => ({ id, items, auctions, money: 7, gold: 9, lv: 3, exp: 11, tasks: [{ id: 'TM1', state: 1 }], friends: ['f1'], blacklist: [] });
const itemsOf = (ps) => ps.flatMap((x) => (Array.isArray(x.items) ? x.items : []));
const uuidsOf = (ps) => itemsOf(ps).map((it) => it && it.uuid).filter((x) => x !== undefined);
const countSum = (ps) => itemsOf(ps).reduce((s, it) => s + (Number(it && it.count) || 0), 0);
const snapshot = (ps) => ({
  uuids: uuidsOf(ps),
  uuidsSorted: uuidsOf(ps).slice().sort(),
  tempIds: itemsOf(ps).map((it) => it && it.tempId),
  bags: itemsOf(ps).map((it) => (it ? it.bag : undefined)),
  countSum: countSum(ps),
  n: itemsOf(ps).length,
  econ: ps.map((x) => [x.money, x.gold, x.lv, x.exp, JSON.stringify(x.tasks || []), JSON.stringify(x.friends || []), JSON.stringify(x.blacklist || [])]),
});
const sameSeq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---------- 合成 fixture：四类问题逐项定性 ----------
const refsNone = () => ({ auctionIds: new Set(), legacyAuctions: 0 });

const A = [P('pa', [{ uuid: 'u1', tempId: 'I1', count: 2, bag: 0, slot: 0 }, { uuid: 'u2', tempId: 'I2', count: 3, bag: 0 }])];
t('audit 识别 missing-slot', auditWorld(A, refsNone()).filter((i) => i.kind === 'missing-slot').length === 1);
const rA = repairWorld(A, refsNone());
t('repair 补 slot 计数=1', rA.applied === 1 && rA.kinds['missing-slot'] === 1, rA);
t('补出的 slot 落在首个空位 1', A[0].items[1].slot === 1, A[0].items[1].slot);
t('已有 slot 不被改动', A[0].items[0].slot === 0);

const B = [P('pb', [
  { uuid: 'u1', tempId: 'I1', count: 1, bag: 1, slot: 5 },
  { uuid: 'u2', tempId: 'I2', count: 1, bag: 1, slot: 5 },
  { uuid: 'u3', tempId: 'I3', count: 1, bag: 1, slot: 6 },
])];
t('audit 报 dup-slot 1 键', auditWorld(B, refsNone()).filter((i) => i.kind === 'dup-slot').length === 1);
repairWorld(B, refsNone());
t('dup 冲突：首件留原位 5', B[0].items[0].slot === 5);
t('dup 冲突：次件搬到首个空位 0（不与 5/6 冲突）', B[0].items[1].slot === 0 && B[0].items[1].slot !== 5 && B[0].items[1].slot !== 6, B[0].items[1].slot);
t('dup 冲突：无关件位置不变 6', B[0].items[2].slot === 6);

const C = [P('pc', [], ['au-ok', 'au-gone'])];
const refsC = { auctionIds: new Set(['au-ok']), legacyAuctions: 0 };
t('audit 报 dangling-auction 1', auditWorld(C, refsC).filter((i) => i.kind === 'dangling-auction').length === 1);
repairWorld(C, refsC);
t('悬空挂牌只删指针、保留有效', C[0].auctions.length === 1 && C[0].auctions[0] === 'au-ok', C[0].auctions);

const D = [P('pd', [])];
let dropped = 0;
const rD = repairWorld(D, { auctionIds: new Set(), legacyAuctions: 6 }, { dropLegacyAuctions() { dropped++; } });
t('legacy 键触发回调 1 次', dropped === 1 && rD.kinds['legacy-auctions'] === 1, rD);
t('legacy 无回调能力时不虚报修复', repairWorld(D, { auctionIds: new Set(), legacyAuctions: 6 }).applied === 0);

const E = [P('pe', [
  { uuid: 'u1', tempId: 'I1', count: 2, bag: 0 },
  { uuid: 'u2', tempId: 'I2', count: 5, bag: 0, slot: 0 },
  { uuid: 'u3', tempId: 'I3', count: 1, bag: 0, slot: 0 },
], ['au-x'])];
const bE = snapshot(E);
repairWorld(E, { auctionIds: new Set(['au-x']), legacyAuctions: 0 });
const aE = snapshot(E);
t('守恒：uuid 序列与多重集不变', sameSeq(bE.uuids, aE.uuids) && sameSeq(bE.uuidsSorted, aE.uuidsSorted));
t('守恒：tempId / bag 不变', sameSeq(bE.tempIds, aE.tempIds) && sameSeq(bE.bags, aE.bags));
t('守恒：count 总和与件数不变', bE.countSum === aE.countSum && bE.n === aE.n);
t('守恒：经济/等级/任务/好友字段不变', JSON.stringify(bE.econ) === JSON.stringify(aE.econ));
const againE = repairWorld(E, { auctionIds: new Set(['au-x']), legacyAuctions: 0 });
t('幂等：二次 applied=0', againE.applied === 0, againE);
t('修复后 audit 无 missing/dup', auditWorld(E, { auctionIds: new Set(['au-x']), legacyAuctions: 0 }).length === 0);

const FULL = [P('pf', Array.from({ length: 20 }, (_, i) => ({ uuid: 'f' + i, tempId: 'I' + i, count: 1, bag: 2, slot: i })).concat([{ uuid: 'fmiss', tempId: 'IX', count: 1, bag: 2 }]))];
repairWorld(FULL, refsNone());
t('bag2 满 20 格时退化为续排 20', FULL[0].items[20].slot === 20, FULL[0].items[20].slot);
// 口径：client-hot ItemConst.ItemIndex + ConstantData.txt（pBag 560 / storageMax 240 / bagMax 320 / foodBag 48 / runePackage 1200）
// 银行（6）例外：格子号是跨页全局序号（bank.ts pageStart/pageCapacity），容量 = Σ 各页容量（当前 6 页 × 60 = 360）
const bankTotal = bankPages().reduce((sum, _p, i) => sum + pageCapacity(i), 0);
t('BAG_SLOT_CAP 与 ConstantData 口径一致', BAG_SLOT_CAP[0] === 560 && BAG_SLOT_CAP[1] === 240 && BAG_SLOT_CAP[4] === 320 && BAG_SLOT_CAP[5] === 48 && BAG_SLOT_CAP[9] === 1200);
t('BAG_SLOT_CAP[6] = 银行跨页总容量（' + bankTotal + '）', BAG_SLOT_CAP[6] === bankTotal && bankTotal >= 60);

// ---------- 真实存档副本 ----------
const WORLD = 'server/data/world.json';
const TMP = '/workspace/.tmp/r225/savefix';
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const copy1 = join(TMP, 'world-audit.json');
copyFileSync(WORLD, copy1);
const raw1 = JSON.parse(readFileSync(copy1, 'utf8'));
const ps1 = raw1.players;
const aid1 = new Set((raw1.auction || []).map((x) => (x && x.id)).filter((x) => typeof x === 'string'));
const legacy1 = Array.isArray(raw1.auctions) ? raw1.auctions.length : 0;
const iss1 = auditWorld(ps1, { auctionIds: aid1, legacyAuctions: legacy1 });
const kinds1 = {};
for (const i of iss1) kinds1[i.kind] = (kinds1[i.kind] || 0) + 1;
console.log('SAVEFIX_AUDIT_REAL issues=' + iss1.length + ' kinds=' + JSON.stringify(kinds1) + ' players=' + ps1.length + ' items=' + itemsOf(ps1).length + ' legacyTop=' + legacy1 + ' auctionIds=' + aid1.size);
const b1 = snapshot(ps1);
const overflowBefore = itemsOf(ps1).filter((it) => typeof it.slot === 'number' && it.slot >= (BAG_SLOT_CAP[it.bag || 0] || 400)).length;
const r1 = repairWorld(ps1, { auctionIds: aid1, legacyAuctions: legacy1 }, { dropLegacyAuctions() { delete raw1.auctions; } });
const a1 = snapshot(ps1);
const overflowAfter = itemsOf(ps1).filter((it) => typeof it.slot === 'number' && it.slot >= (BAG_SLOT_CAP[it.bag || 0] || 400)).length;
/** 客户端 ItemManager.itemsInfo[背包][格子] 按格子渲染：容量内必须先占满 0..min(n,cap)-1，否则 UI 出现空洞/错位。 */
const denseOk = (players) => {
  // 每个玩家各有一份背包：必须按 (玩家, 背包) 分组，跨玩家聚合会误报空洞（第 225 轮实测坑）。
  const byBag = new Map();
  for (const p of players) {
    for (const it of itemsOf([p])) {
      const k = p.id + '/' + (it.bag || 0);
      if (!byBag.has(k)) byBag.set(k, { bag: it.bag || 0, slots: [] });
      byBag.get(k).slots.push(it.slot);
    }
  }
  const detail = [];
  for (const [k, { bag: b, slots }] of byBag) {
    const cap = BAG_SLOT_CAP[b] || 400;
    const inCap = slots.filter((s) => typeof s === 'number' && s < cap).sort((x, y) => x - y);
    const expect = Math.min(slots.length, cap);
    let firstHole = -1;
    for (let i = 0; i < expect; i++) if (inCap[i] !== i) { firstHole = i; break; }
    if (firstHole >= 0) detail.push(k + ' cap=' + cap + ' n=' + slots.length + ' inCap=' + inCap.length + ' firstHole=' + firstHole);
  }
  return { ok: detail.length === 0, detail };
};
const dense1 = denseOk(ps1);
console.log('SAVEFIX_REPAIR_REAL applied=' + r1.applied + ' kinds=' + JSON.stringify(r1.kinds) + ' overflow=' + overflowBefore + '->' + overflowAfter);
t('真实存档：修复确有动作（或本就无问题）', r1.applied > 0 || iss1.length === 0, { applied: r1.applied, issues: iss1.length });
t('真实存档守恒：uuid 序列/多重集不变', sameSeq(b1.uuids, a1.uuids) && sameSeq(b1.uuidsSorted, a1.uuidsSorted));
t('真实存档守恒：tempId / bag 不变', sameSeq(b1.tempIds, a1.tempIds) && sameSeq(b1.bags, a1.bags));
t('真实存档守恒：件数与 count 总和不变', b1.n === a1.n && b1.countSum === a1.countSum, { n: [b1.n, a1.n], sum: [b1.countSum, a1.countSum] });
t('真实存档守恒：经济/等级/任务/好友不变', JSON.stringify(b1.econ) === JSON.stringify(a1.econ));
// 客户端只渲染 [0, getCountByIndexX(bag))：越界 slot 必须被回收进容量内的空洞；
// 唯一不可消除的是「件数 > 容量」造成的溢出（bag4 2327 件 vs 320 格），其下界 = Σ max(0, n_bag - cap_bag)。
const minOverflow = (players) => {
  let sum = 0;
  for (const p of players) {
    const byBag = new Map();
    for (const it of itemsOf([p])) { const b = it.bag || 0; byBag.set(b, (byBag.get(b) || 0) + 1); }
    for (const [b, n] of byBag) { if (b === 2 || b === 3) continue; sum += Math.max(0, n - (BAG_SLOT_CAP[b] || 400)); }
  }
  return sum;
};
t('真实存档：越界 slot 收敛到容量硬约束下界', overflowAfter === minOverflow(ps1), { overflowAfter, min: minOverflow(ps1) });
t('真实存档：装备位背包(2/3) slot 未被重排', (() => {
  const before = new Map(); for (const it of itemsOf(ps1)) if ([2, 3].includes(it.bag || 0)) before.set(it.uuid, it.slot);
  return [...before].every(([u, s]) => itemsOf(ps1).find((x) => x.uuid === u)?.slot === s);
})());
const iss2 = auditWorld(ps1, { auctionIds: aid1, legacyAuctions: Array.isArray(raw1.auctions) ? raw1.auctions.length : 0 });
const kinds2 = {};
for (const i of iss2) kinds2[i.kind] = (kinds2[i.kind] || 0) + 1;
t('真实存档：修完 missing-slot=0', (kinds2['missing-slot'] || 0) === 0, kinds2);
t('真实存档：修完 dup-slot=0', (kinds2['dup-slot'] || 0) === 0, kinds2);
t('真实存档：修完 dangling=0', (kinds2['dangling-auction'] || 0) === 0, kinds2);
t('真实存档：修完 legacy=0', (kinds2['legacy-auctions'] || 0) === 0, kinds2);
const r1again = repairWorld(ps1, { auctionIds: aid1, legacyAuctions: 0 });
t('真实存档：二次修复 applied=0（幂等）', r1again.applied === 0, r1again);

// ---------- savefixStartup 启动分支 ----------
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const fakeWorld = (file) => {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const players = data.players;
  return {
    data,
    allPlayers: () => players,
    auction: () => (Array.isArray(data.auction) ? data.auction : []),
    save: () => writeFileSync(file, JSON.stringify(data, null, 2)),
    dropLegacyAuctionKey: () => {
      if (!('auctions' in data)) return 0;
      const n = Array.isArray(data.auctions) ? data.auctions.length : 1;
      delete data.auctions;
      return n;
    },
  };
};
const logs = [];
const origLog = console.log;
const capture = (fn) => { logs.length = 0; console.log = (...a) => { logs.push(a.join(' ')); }; try { fn(); } finally { console.log = origLog; } return logs.slice(); };

const copy2 = join(TMP, 'world-nofix.json');
copyFileSync(WORLD, copy2);
const shaA = sha(copy2);
const outA = capture(() => savefixStartup(fakeWorld(copy2), copy2));
t('SAVEFIX 未开：只打审计日志', outA.some((l) => l.startsWith('SAVEFIX audit issues=')), outA);
t('SAVEFIX 未开：不打 applied 日志', !outA.some((l) => l.includes('SAVEFIX applied')), outA);
t('SAVEFIX 未开：存档 sha256 不变', shaA === sha(copy2));
t('SAVEFIX 未开：不产生 .bak', !readdirSync(TMP).some((f) => f.startsWith('world-nofix.json.bak-')));

const copy3 = join(TMP, 'world-fix.json');
copyFileSync(WORLD, copy3);
process.env.SAVEFIX = '1';
const outB = capture(() => savefixStartup(fakeWorld(copy3), copy3));
const baks = readdirSync(TMP).filter((f) => f.startsWith('world-fix.json.bak-'));
t('SAVEFIX=1：打 applied 日志', outB.some((l) => l.includes('SAVEFIX applied=')), outB);
t('SAVEFIX=1：落盘产生 .bak 备份', baks.length === 1, baks);
const after3 = JSON.parse(readFileSync(copy3, 'utf8'));
t('SAVEFIX=1：legacy auctions 顶层键已删', !('auctions' in after3), Object.keys(after3).slice(0, 6));
const iss3 = auditWorld(after3.players, { auctionIds: new Set((after3.auction || []).map((x) => (x && x.id)).filter((x) => typeof x === 'string')), legacyAuctions: 0 });
const kinds3 = {};
for (const i of iss3) kinds3[i.kind] = (kinds3[i.kind] || 0) + 1;
t('SAVEFIX=1：落盘后可修四类归零', !kinds3['missing-slot'] && !kinds3['dup-slot'] && !kinds3['dangling-auction'] && !kinds3['legacy-auctions'], kinds3);
t('SAVEFIX=1：落盘后越界只剩容量硬约束下界', (kinds3['overflow-slot'] || 0) === minOverflow(after3.players), { got: kinds3['overflow-slot'] || 0, min: minOverflow(after3.players) });
const sha3 = sha(copy3);
const outC = capture(() => savefixStartup(fakeWorld(copy3), copy3));
t('SAVEFIX=1 二次启动：无可修项时不打 applied', !outC.some((l) => l.includes('SAVEFIX applied')), outC);
t('SAVEFIX=1 二次启动：不再新增 .bak 且存档不变', readdirSync(TMP).filter((f) => f.startsWith('world-fix.json.bak-')).length === 1 && sha3 === sha(copy3), outC);
t('SAVEFIX=1 二次启动：审计只剩容量硬约束的 overflow-slot', outC.some((l) => /^SAVEFIX audit issues=\d+ kinds=\{"overflow-slot":\d+\}$/.test(l)), outC);
delete process.env.SAVEFIX;

// ---------- 已知物品表（审计 D 类：未知 id 只记录不删） ----------
const known = knownItemIds();
t('knownItemIds 非空', known.size > 0, known.size);

/** 该 id 是否真的作为行出现在三张物品表里（与 knownItemIds 同源，供「样本随表变」的断言用）。 */
function hasItemRow(id) {
  for (const f of ['ItemData.txt', 'EquipsData.txt', 'MountSystemData.txt']) {
    let txt = '';
    try { txt = readFileSync(new URL('../server/data/config/' + f, import.meta.url), 'utf8'); } catch { continue; }
    for (const line of txt.split('\n').slice(2)) if (line.split('\u0060')[0] === id) return true;
  }
  return false;
}
// D 类判据是「未知 id 只记录不删」，样本必须取自当前表：1.0.482 的 I0030118 不在任何物品表，
// 官方 1.0.486 已把它补进 ItemData（星辰结晶），再写死该 id 就变成「断言 486 表还没更新」。
// 改为从表里现找一个确实不在三张物品表里的 id；找不到就断言该路径本版不可达（不静默放行）。
const unknownSample = ['I9999999', 'I0000001', 'ZZ9999999'].find((id) => !known.has(id));
t('未知 id 不在 knownItemIds（样本 ' + unknownSample + '，未知只记录不删）', !!unknownSample && !known.has(unknownSample));
t('I0030118 已进官方 1.0.486 ItemData ⇒ 不再是未知样本（1.0.482 时它不在任何物品表）',
  known.has('I0030118') === hasItemRow('I0030118'));

console.log('SAVEFIX ' + (fail ? 'FAIL' : 'OK') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);