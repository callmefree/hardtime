#!/usr/bin/env node
import { readServerSource } from './lib/server-src.mjs';
/**
 * r320 Stage 3 门禁：双 WS 同场景联机战斗（共享怪 / 扇出 / 贡献者 / 掉落）。
 *
 *   node tools/check-coop-combat.mjs --unit              # 离线：场景隔离矩阵 + 代码静态接线
 *   TABLE=hot PORT=9100 node tools/check-coop-combat.mjs # e2e：双 WS 同进 m1003 → 真打同一只怪 → 双方可见
 *
 * 对应 docs/r320-plan.md §5：
 *   · unit：四层 tier 的 key 隔离、hateTargetId 字段、attackers 归属、tuoguan 只击杀者、
 *           S2C_111/13/18/21 的字面量扇出、C2S_55 的 get+delete 原子摘除。
 *   · e2e ：A 打怪 B 收到 111/13（场景扇出）；怪死亡后双方各得经验；掉落双方可见；
 *           并发 C2S_55 只一方入包、双方收到 21（coop-drop 已覆盖拾取，这里覆盖「战斗扇出」半边）。
 */
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import WebSocket from 'ws';

const UNIT = process.argv.includes('--unit');
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ════════ 1) 离线：场景隔离矩阵 + 静态接线 ════════ */
async function unit() {
  const S = await import('../server/src/core/scene.ts');
  S.sceneReset();
  const pub = S.sceneEnsure('m1003', 'm1003', 'public');
  const solo1 = S.sceneEnsure('f1001#p:u1', 'f1001', 'solo');
  const solo2 = S.sceneEnsure('f1001#p:u2', 'f1001', 'solo');
  const room1 = S.sceneEnsure('f1001#r:ra', 'f1001', 'room');
  const guildA = S.sceneEnsure('fbp001#g:ga', 'fbp001', 'guild');
  const guildB = S.sceneEnsure('fbp001#g:gb', 'fbp001', 'guild');
  ck('四层 tier key 全隔离（public/solo/room/guild 互不复用）',
    new Set(S.sceneKeys()).size === 6 && pub !== solo1 && solo1 !== solo2 && solo1 !== room1 && guildA !== guildB);
  ck('同图不同公会 Boss 场景互不共享（fbp001#g:ga ≠ #g:gb）', guildA !== guildB);
  ck('同图不同玩家单人副本互不共享（#p:u1 ≠ #p:u2）', solo1 !== solo2);
  ck('场景 drops/monsters 是独立 Map', pub.drops !== solo1.drops && pub.monsters !== guildA.monsters);
  // 贡献者集合惰性创建 + 清空
  const m = S.sceneMonster({ id: 'x', tId: 'Mb1003001', lv: 9, hp: 30, maxHp: 30, x: 0, y: 0, dead: false });
  S.attackersOf(m).add('p1'); S.attackersOf(m).add('p2');
  ck('attackers 记录两名贡献者', S.attackersOf(m).size === 2);
  S.attackersOf(m).clear();
  ck('attackers 重生可清空', S.attackersOf(m).size === 0);
  S.sceneReset();

  const idx = readServerSource();
  ck('C2S_111 扇出旁观者（q.send(111 …) 字面量）', /q\.send\(111, castBody, 0, 0\)/.test(idx));
  ck('S2C_13 移动扇出（sendMonsterStep 内字面量 13）', /\.send\(13,/.test(idx));
  ck('S2C_18 掉落扇出（q.send(18 …) 字面量）', /q\.send\(18, dropBody, 0, 0\)/.test(idx));
  ck('S2C_21 移除广播（broadcastDropRemoval 内字面量 21）', /for \(const q of sceneOthers[\s\S]{0,120}q\.send\(21, body, 0, 0\)/.test(idx));
  ck('C2S_55 原子摘除（get + delete 相邻）', /const drop = ctx\.drops\.get\(id\);[\s\S]{0,160}ctx\.drops\.delete\(id\)/.test(idx));
  ck('guild Boss 伤害/血量真源读 guild.boss slot（gbMapState）', readFileSync('server/src/modules/guild/guildboss.ts', 'utf8').includes('export function gbMapState'));
  ck('贡献者归属只按 attackers（killContributors 内 attackersOf）', /function killContributors[\s\S]{0,900}attackersOf\(m\)\.has\(qid\)/.test(idx));
  ck('tuoguan 只击杀连接（tuoguanKillReport(ctx, m.tId, gain）', /tuoguanKillReport\(ctx, m\.tId, gain, roll\.money, roll\.items\)/.test(idx));
}

/* ════════ 2) e2e：双 WS 同场景战斗 ════════ */
const root = UNIT ? null : protobuf.loadSync('proto/hot/gamepb.proto');
const map = UNIT ? null : JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const ACC_A = process.env.ACC_A ?? 'test1';
const ROLE_A = process.env.ROLE_A ?? 'pmwfpcy8646b';
const ACC_B = process.env.ACC_B ?? 'test2';
const ROLE_B = process.env.ROLE_B ?? 'pm3test2';

function frame(id, uuid, body) {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4);
  b.writeInt16LE(uuid, 6); body.copy(b, 8); return b;
}

function conn(tag, acc, role) {
  const ws = new WebSocket(`ws://${HOST}:${PORT}/`);
  const got = [];
  let uuid = 1;
  ws.on('message', (buf) => {
    const b = Buffer.from(buf);
    const id = b.readUInt16LE(6), len = b.readInt32LE(0), uu = b.readUInt16LE(8);
    let d = null;
    if (len > 0 && map.resp[String(id)]) {
      try { const t = root.lookupType(map.resp[String(id)]); d = t.toObject(t.decode(b.subarray(14)), { longs: Number, defaults: false }); } catch {}
    }
    got.push({ id, d, uuid: uu, at: Date.now() });
  });
  const enc = (id, o) => {
    const n = map.req[String(id)]; if (!n || !o) return Buffer.alloc(0);
    const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish());
  };
  const send = (id, o) => ws.send(frame(id, uuid++, enc(id, o)));
  return {
    ws, got, send, tag,
    open: () => new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); }),
    login: async () => { send(1, { accId: acc }); await sleep(320); send(3, { str: role }); await sleep(1100); },
    gm: async (s) => { send(9, { str: s }); await sleep(200); },
    clear: () => { got.length = 0; },
    close: () => ws.close(),
  };
}

function visibleMonsters(c) {
  const out = new Map();
  for (const f of c.got) {
    if (f.id !== 17 || !f.d) continue;
    for (const m of f.d.monsterMsgList ?? []) if (m?.id != null && !out.has(m.id)) out.set(m.id, m);
  }
  return [...out.values()];
}

async function e2e() {
  const a = conn('A', ACC_A, ROLE_A);
  const b = conn('B', ACC_B, ROLE_B);
  await Promise.all([a.open(), b.open()]);
  await Promise.all([a.login(), b.login()]);
  // r321 Stage 0：S2C_3.group 必须为空串（与 S2C_16 对齐，避免客户端判成 ENEMY 互打）
  const a3 = a.got.find((f) => f.id === 3)?.d;
  const b3 = b.got.find((f) => f.id === 3)?.d;
  ck('S2C_3.group 为空串（公共/公会Boss不互打）', !!a3 && !!b3 && !a3.group && !b3.group, `a=${JSON.stringify(a3?.group)} b=${JSON.stringify(b3?.group)}`);
  // 一刀秒怪夹具（两边都穿高攻武器），让「B 看到 A 的击杀帧」稳定。
  await Promise.all([a.gm('wearEquip,F02000005,3,8,5000,9000,0'), b.gm('wearEquip,F02000005,3,8,5000,9000,0')]);
  // 两人进同一张 public 图（m1003），共享同一个场景实例
  a.clear(); b.clear();
  a.send(201, { strValue: 'm1003', intValue: 85, intValue2: 27 });
  b.send(201, { strValue: 'm1003', intValue: 85, intValue2: 27 });
  // 等 AOI 推怪（实测 201 后 ~2s）
  let mons = [];
  for (let i = 0; i < 40 && !mons.length; i++) {
    await sleep(200);
    mons = visibleMonsters(a).filter((m) => String(m.tId) === 'Mb1003001');
  }
  ck('双 WS 进 m1003 后 A 看到 AOI 怪（Mb1003001）', mons.length >= 1, `n=${mons.length}`);
  // B 也应看到同一只怪（场景共享，同一份怪物表）
  const bSees = mons.some((m) => visibleMonsters(b).some((x) => String(x.id) === String(m.id)));
  ck('B 看到与 A 同一只怪（怪物表场景共享）', bSees);

  // 掉落是概率事件，且这一刀不一定真的打死怪：12A 验收 acc3 实跑的失败日志就是
  // S2C_111 回执 `hurt=0 attackResult=3 death=0`（3=DODGE，MonsterData 里 Mb1003001 的
  // shanBi=0.02），整轮没有任何 S2C_18；另外共享服里目标可能已被前序探针打死、正在重生。
  // 概率依据：server/data/drops.json 的 Mb1003001 物品池 19 项合计约 30.7%/杀
  // （=(1-Π(1-chance))，12A 记录的「约 31%/杀」即此）；10002 绑金恒 1/杀（money=[1,1]），
  // 所以只要真正击杀就必发 S2C_18。单杀断言因此会偶发红，改为最多 8 杀重试：
  // 任一杀双方都收到 S2C_18 即通过。按物品池外推 8 杀全空的概率 ≈ (1-0.307)^8 ≈ 5.3%，
  // 再叠加 2% 闪避/目标已死等情形也可忽略。断言本身不放宽：仍要求 A、B 双方都收到
  // 带 itemList 的 18 帧。
  const tried = new Set();
  // 候选用进图时抓到的 mons 快照（visibleMonsters 读 a.got，而每轮都会 clear，不能用来取下一只）
  const nextTarget = () => mons.find((m) => !tried.has(String(m.id)));
  let target = mons[0];
  let a111 = false, b111 = false, a18 = false, b18 = false, kills = 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    if (!target) target = nextTarget();
    if (!target) break;
    tried.add(String(target.id));
    a.clear(); b.clear();
    // A 打怪（一刀秒），B 应收到 S2C_111（旁观者帧）+ S2C_13（怪移动/受击步）
    a.send(111, { skillId: '10004001', mapId: 'm1003', targetId: target.id, targetList: [target.id], dir: 0, selfX: target.x, selfY: -target.y });
    await sleep(700);
    kills++;
    const ra = a.got.filter((x) => x.id === 111).some((x) => (x.d?.actors ?? []).some((ac) => String(ac.id) === String(target.id)));
    const rb = b.got.filter((x) => x.id === 111).some((x) => (x.d?.actors ?? []).some((ac) => String(ac.id) === String(target.id)));
    if (ra) a111 = true;
    if (rb) b111 = true;
    // 掉落帧双方可见（同场景共享 drops）：这一次击杀 A/B 都收到带 itemList 的 18 才算数
    a18 = a.got.filter((x) => x.id === 18).some((x) => (x.d?.itemList ?? []).length > 0);
    b18 = b.got.filter((x) => x.id === 18).some((x) => (x.d?.itemList ?? []).length > 0);
    if (a18 && b18) break;
    target = nextTarget();
  }
  ck('A 自己收到 S2C_111 击杀帧（施法者一帧）', a111, `kills=${kills}`);
  ck('B 收到 S2C_111 同场战斗帧（旁观扇出）', b111);
  ck('掉落 S2C_18 双方可见（场景共享 drops）', a18 && b18, `kills=${kills} A=${a18} B=${b18}`);
  a.close(); b.close();
}

if (UNIT) await unit(); else await e2e();
const bad = checks.filter(([, ok]) => !ok);
for (const [n, ok, extra] of checks) console.log(`${ok ? '  ok  ' : '  FAIL'} ${n}${extra ? '  [' + extra + ']' : ''}`);
console.log(`\n${UNIT ? 'UNIT' : 'E2E'} ${checks.length - bad.length}/${checks.length} ${bad.length ? 'COOP_COMBAT_FAIL' : 'COOP_COMBAT_OK'}`);
process.exit(bad.length ? 1 : 0);
