import { readServerSource } from './lib/server-src.mjs';
// tools/check-coop-fuben.mjs - r321 Stage 2：多人组队副本/大秘境/团本战斗→独立结算→防重刷/防卡死闭环门禁
// 用法：
//   node tools/check-coop-fuben.mjs --unit
//   PROTO_DIR=hot PORT=9312 WORLD_FILE=... node tools/check-coop-fuben.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const checks = [];
const ck = (name, ok, extra = '') => checks.push([name, !!ok, extra]);

if (UNIT) {
  const S = await import('../server/src/core/scene.ts');
  const F = await import('../server/src/modules/fuben_room/fubenewai.ts');

  S.sceneReset();
  const sc1 = S.sceneEnsure('fmj1001#r:r1', 'fmj1001', 'room');
  const sc2 = S.sceneEnsure('fmj1001#r:r2', 'fmj1001', 'room');
  ck('sceneEnsure 为大秘境房间初始化独立 dmjKills 与 clearedBy',
    !!sc1.dmjKills && sc1.dmjKills.boss === 0 && sc1.dmjKills.mob === 0 && sc1.dmjKills !== sc2.dmjKills);

  sc1.dmjKills.boss += 1;
  sc1.clearedBy.add('p1');
  ck('房间 r1 的 dmjKills/clearedBy 不污染 r2',
    sc2.dmjKills.boss === 0 && !sc2.clearedBy.has('p1'));
  S.sceneReset();

  ck('fwIsTeamMap 识别 T_f1001 且 fwRewardItems 非空',
    F.fwIsTeamMap('T_f1001') === true && F.fwRewardItems('T_f1001').length > 0);
  const pl = F.fwSettlePayload('T_f1001', true, true);
  ck('fwSettlePayload 构造 T_f1001 有效 318 载荷',
    Array.isArray(pl.items) && pl.items.length > 0 && pl.rlt === 0);

  const idx = readServerSource();
  ck('C2S_214 团本兜底保留 (!alreadySettled && !inRoom) 防跳 Boss 刷奖',
    /if \(!alreadySettled && !inRoom\)/.test(idx));
  ck('spawnForMap 纳入 fwIsTeamMap 且副本/团本重生间隔为 0',
    /\(isCopyMap\(String\(p\.mapId\)\) \|\| fwIsTeamMap\(String\(p\.mapId\)\)\)[\s\S]{0,600}respawnSec: 0/.test(idx));
  ck('onMonsterDead 场景级 dmjKills 累计并向 sc.peers 推送 S2C_806',
    /sc\.dmjKills \?\?= \{ boss: 0, mob: 0 \}[\s\S]{0,450}q\.push\(806, kBody, 0, 0\)/.test(idx));
  ck('onMonsterDead 副本/团本击杀后同步视野并提前 return 阻断重生',
    /if \(isCopyMap\(dmjMap\) \|\| fwIsTeamMap\(dmjMap\)\) \{\s*broadcastCopyView\(ctx\);\s*return;\s*\}/.test(idx));
  ck('revivePlayer 在副本/团本内同步 broadcastCopyView',
    /if \(isCopyMap\(String\(p\.mapId \?\? ''\)\) \|\| fwIsTeamMap\(String\(p\.mapId \?\? ''\)\)\) broadcastCopyView\(ctx\);/.test(idx));
  const mfcIdx = idx.indexOf('function maybeFubenClear');
  const mfcBody = idx.slice(mfcIdx);
  ck('maybeFubenClear 遍历在线同场景全员独立发奖并用 clearedBy 幂等',
    mfcBody.includes('sc.clearedBy.has(pid)') && mfcBody.includes('qc.send(318,') && mfcBody.includes('qc.push(728,') && mfcBody.includes('qc.push(800,'));
} else {
  const HOST = process.env.HOST ?? '127.0.0.1';
  const PORT = Number(process.env.PORT ?? 9100);
  const DIR = (process.env.PROTO_DIR ?? 'hot') === 'hot' ? 'proto/hot/' : 'proto/';
  const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
  const RESPAWN_WAIT_MS = Number(process.env.RESPAWN_WAIT_MS ?? 15500);
  const root = protobuf.loadSync(DIR + 'gamepb.proto');
  const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
  const world = JSON.parse(readFileSync(WORLD, 'utf8'));
  const p1 = world.players.find((x) => x.accountId === 'test1');
  const p2 = world.players.find((x) => x.accountId === 'test2');
  if (!p1 || !p2) { console.log('FAIL coop-fuben missing test1/test2'); process.exit(1); }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = (id, uuid, body) => {
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
    Buffer.from(body).copy(b, 8); return b;
  };
  const enc = (id, o) => {
    if (o === null || o === undefined) return Buffer.alloc(0);
    const n = msgmap.req[String(id)];
    if (!n) return Buffer.alloc(0);
    const t = root.lookupType(n);
    return Buffer.from(t.encode(t.fromObject(o)).finish());
  };
  const dec = (id, buf) => {
    const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
    if (!n) return null;
    const t = root.lookupType(n);
    return t.toObject(t.decode(buf), { longs: Number, defaults: false });
  };

  function client(tag) {
    const ws = new WebSocket(`ws://${HOST}:${PORT}`);
    let seq = 7100;
    const got = [];
    let err = false;
    const opened = new Promise((r) => { ws.once('open', r); ws.once('error', () => { err = true; r(); }); });
    ws.on('message', (raw) => {
      const b = Buffer.from(raw);
      const len = b.readInt32LE(0), id = b.readUInt16LE(6), uuid = b.readUInt16LE(8), code = b.readInt32LE(10);
      let d = null;
      if (len > 6) { try { d = dec(id, b.subarray(14)); } catch {} }
      got.push({ id, uuid, code, d, at: Date.now() });
    });
    const send = async (id, o, waitMs = 160) => { ws.send(frame(id, seq++, enc(id, o))); if (waitMs > 0) await sleep(waitMs); };
    const waitF = async (id, pred = () => true, ms = 5000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const hit = got.find((x) => x.id === id && pred(x));
        if (hit) return hit;
        await sleep(40);
      }
      return null;
    };
    const clear = () => { got.length = 0; };
    const close = () => { try { ws.close(); } catch {} };
    return { tag, ws, opened, send, waitF, clear, got, close, isErr: () => err };
  }

  function monstersOf(c) {
    const out = new Map();
    for (const f of c.got) {
      if (f.id !== 17 || !f.d) continue;
      for (const m of f.d.monsterMsgList ?? []) if (m?.id != null && !out.has(String(m.id))) out.set(String(m.id), m);
    }
    return [...out.values()];
  }

  async function waitMonsters(c, minCount = 1, ms = 5000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const list = monstersOf(c);
      if (list.length >= minCount) return list;
      await sleep(80);
    }
    return monstersOf(c);
  }

  // r398 Batch 20Z：副本现在按依据刷 20~80 只小怪（S2C_17 **一只一帧**），20L 的「等到 N 只就返回」
  //   会只看到前缀 ⇒ ① 漏杀怪导致副本清不掉、② 秘境挑不到 Boss 帧（mjBoss undefined 直接 TypeError）。
  //   这里改成「等到怪名单稳定」（连续 quietMs 没有新 id），上限 maxMs；判据仍是真实帧，不放宽。
  async function waitMonstersSettled(c, minCount = 1, quietMs = 900, maxMs = 12000) {
    const end = Date.now() + maxMs;
    let last = -1;
    let lastChange = Date.now();
    while (Date.now() < end) {
      const list = monstersOf(c);
      if (list.length !== last) { last = list.length; lastChange = Date.now(); }
      const quiet = Date.now() - lastChange >= quietMs;
      if (quiet && list.length >= minCount) return list;
      await sleep(80);
    }
    return monstersOf(c);
  }

  async function killOne(c, mapId, m) {
    for (let attempt = 0; attempt < 4; attempt++) {
      await c.send(111, {
        skillId: '10004001',
        mapId,
        targetId: String(m.id),
        targetList: [String(m.id)],
        dir: 0,
        selfX: Number(m.x) || 0,
        selfY: -(Number(m.y) || 0),
      }, 150);
      const dead = c.got.some((x) => x.id === 111 && (x.d?.actors ?? []).some((a) => String(a.id) === String(m.id) && Number(a.death) === 1));
      if (dead) return true;
    }
    return false;
  }

  const A = client('A'), B = client('B');
  await Promise.all([A.opened, B.opened]);
  if (A.isErr() || B.isErr()) { console.log('FAIL coop-fuben connect error'); process.exit(1); }
  await A.send(1, { accId: 'test1' }); await A.send(3, { str: p1.id });
  await B.send(1, { accId: 'test2' }); await B.send(3, { str: p2.id });
  await sleep(500);
  // 一刀秒夹具：setatk 直接把攻击钉到 99999999（团本首领 637 万血；不钉的话 400 万血要打上百刀）。
  await Promise.all([
    A.send(9, { str: 'setatk,99999999' }),
    B.send(9, { str: 'setatk,99999999' }),
    A.send(9, { str: 'additem,I0020007,20' }),
  ]);

  // 1) 普通副本 f1001：双人建房进图 -> 首怪不重生 -> B 补刀最后一怪 -> 双方独立 202 结算
  A.clear(); B.clear();
  await A.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
  const r1 = String(A.got.find((x) => x.id === 302)?.d?.roomId ?? '');
  await B.send(304, { mapId: 'f1001', roomId: r1, pwd: '', type: 0 });
  await A.send(309, { mapId: 'f1001', roomId: r1 });
  await A.waitF(309); await B.waitF(309);
  A.clear(); B.clear();
  await A.send(305, { mapId: 'f1001', roomId: r1, type: 0 });
  await B.send(305, { mapId: 'f1001', roomId: r1, type: 0 });
  await Promise.all([A.waitF(201, (x) => x.d?.mapId === 'f1001'), B.waitF(201, (x) => x.d?.mapId === 'f1001')]);
  const fMonsA = await waitMonstersSettled(A, 4);
  const fMonsB = await waitMonstersSettled(B, 4);
  // S2C_17 是增量流（进图批 + 视野补发），两人收到的帧数不必相同；关键是 B 看到的怪都在同一张场景表里。
  const sameIdsF = fMonsA.length >= 4 && fMonsB.length >= 4 && fMonsB.every((m) => fMonsA.some((x) => String(x.id) === String(m.id)));
  ck('f1001: 双人共享同一批副本怪实体', sameIdsF, `a=${fMonsA.length} b=${fMonsB.length}`);

  const killedId = String(fMonsA[0].id);
  await killOne(A, 'f1001', fMonsA[0]);
  A.clear(); B.clear();
  await sleep(RESPAWN_WAIT_MS);
  // r374 Batch 19J：断言口径收紧到「**被杀的那一只**没有复活」，不再把「任意 S2C_17」当重生。
  //
  // 旧写法 `x.id === 17` 把非官方图的 S2C_17 全量重播误判成重生：进图后 40s 内 playerTick 每 4s 重播一次
  // 在场的活怪（index.ts 的 bcastUntil 窗口，r266/r267 设计如此）。19J 之前 playerTick 从未启动
  // （tick 定时器被换图连带取消），这条重播一次都没发过，探针因此**靠假象变绿**；19J 修好 tick 后
  // 重播恢复，探针就假红了 —— 实测该窗口内 0 条 S2C_22、重播数恒为 2（3 只减被杀 1 只），怪根本没复活。
  //
  // 现在的判据同时看两条官服复活通道：
  //   ① homeKey 怪（官方实例）重生走 S2C_22{id,death:0}（combat_scene 重生分支）；
  //   ② 非 homeKey 怪重生走 S2C_17 里同 id 的 death:0 条目。
  // 两者只要出现「被杀 id 活着」就是真重生 ⇒ 红；重播其他活怪不算。
  const aliveAgain = [...A.got, ...B.got].some((x) => {
    if (x.id === 22) return !x.d?.death && String(x.d?.id ?? '') === killedId;
    if (x.id !== 17) return false;
    return (x.d?.monsterMsgList ?? []).some((m) => String(m?.id ?? '') === killedId && Number(m?.death ?? 0) === 0);
  });
  ck(`f1001: 首怪(${killedId})击杀后等待 ${RESPAWN_WAIT_MS}ms 未复活`, !aliveAgain,
    `frames=${A.got.length + B.got.length} killed=${killedId}`);

  for (let i = 1; i < fMonsA.length; i++) await killOne(i === fMonsA.length - 1 ? B : A, 'f1001', fMonsA[i]);
  const [fA202, fB202] = await Promise.all([
    A.waitF(202, (x) => (x.d?.items ?? []).length > 0),
    B.waitF(202, (x) => (x.d?.items ?? []).length > 0),
  ]);
  ck('f1001: B 击杀最后一只怪后双方均独立收到 S2C_202', !!fA202 && !!fB202);
  A.clear(); B.clear();
  await A.send(214, { str: 'f1001' });
  await B.send(214, { str: 'f1001' });
  await sleep(300);
  ck('f1001: 退图不重复补发 202', !A.got.some((x) => x.id === 202) && !B.got.some((x) => x.id === 202));

  // 新建房可正常再通
  A.clear(); B.clear();
  await A.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
  const r1b = String(A.got.find((x) => x.id === 302)?.d?.roomId ?? '');
  await B.send(304, { mapId: 'f1001', roomId: r1b, pwd: '', type: 0 });
  await A.send(309, { mapId: 'f1001', roomId: r1b });
  await A.waitF(309); await B.waitF(309);
  A.clear(); B.clear();
  await A.send(305, { mapId: 'f1001', roomId: r1b, type: 0 });
  await B.send(305, { mapId: 'f1001', roomId: r1b, type: 0 });
  await Promise.all([A.waitF(201, (x) => x.d?.mapId === 'f1001'), B.waitF(201, (x) => x.d?.mapId === 'f1001')]);
  const fMons2 = await waitMonstersSettled(A, 3);
  for (let i = 0; i < fMons2.length; i++) await killOne(i === fMons2.length - 1 ? B : A, 'f1001', fMons2[i]);
  const [f2A202, f2B202] = await Promise.all([A.waitF(202), B.waitF(202)]);
  ck('f1001: 退出开新房可再次完整通关并独立发奖', !!f2A202 && !!f2B202);
  await A.send(214, { str: 'f1001' }); await B.send(214, { str: 'f1001' }); await sleep(250);

  // 2) 大秘境 fmj1001：782/783/797/793 -> S2C_806 击杀进度同步 -> 双方 800/799/202
  A.clear(); B.clear();
  await A.send(782, { mapId: 'fmj1001', ceng: 1, allocationType: 0, teamMode: 0, join: 0 });
  const r2 = String(A.got.find((x) => x.id === 782)?.d?.roomId ?? '');
  await B.send(783, { mapId: 'fmj1001', roomId: r2, pwd: '' });
  await A.send(797, { mapId: 'fmj1001', roomId: r2 });
  await A.waitF(797); await B.waitF(797);
  A.clear(); B.clear();
  await A.send(793, { mapId: 'fmj1001', roomId: r2, pwd: '', type: 0 });
  await B.send(793, { mapId: 'fmj1001', roomId: r2, pwd: '', type: 0 });
  await Promise.all([A.waitF(201, (x) => x.d?.mapId === 'fmj1001'), B.waitF(201, (x) => x.d?.mapId === 'fmj1001')]);
  // 20Z：秘境 30 只小怪 + 4 只 Boss 都是一只一帧，必须等名单稳定后再挑 Boss
  const mjAll = await waitMonstersSettled(A, 5);
  // r385 Batch 20L：秘境现在按官方怪组刷 30 只小怪 + 4 只 Boss，S2C_17 里还可能混着上一张图的补发。
  //   判据仍是「击杀 Boss 立刻推 806」，但必须挑出 Dmj_ 前缀里的 Boss，不能假设 mjMons[0] 是 Boss。
  const mjMons = mjAll.filter((m) => String(m.tId ?? '').startsWith('Dmj_') || /Bs/.test(String(m.tId ?? '')));
  ck('fmj1001: 房内自动刷出秘境首领列表', mjMons.length >= 4, `n=${mjMons.length} boss=${mjMons.filter((m) => /Bs/.test(String(m.tId))).length}`);
  const mjBoss = mjMons.find((m) => /Bs/.test(String(m.tId))) ?? mjMons[0];
  await killOne(A, 'fmj1001', mjBoss);
  const [mjA806, mjB806] = await Promise.all([
    A.waitF(806, (x) => Number(x.d?.it1 ?? 0) >= 1),
    B.waitF(806, (x) => Number(x.d?.it1 ?? 0) >= 1),
  ]);
  ck('fmj1001: A 击杀首领后双端均实时收到 S2C_806 进度同步', !!mjA806 && !!mjB806);
  for (let i = 0; i < mjMons.length; i++) { if (mjMons[i] === mjBoss) continue; await killOne(i === mjMons.length - 1 ? B : A, 'fmj1001', mjMons[i]); }
  const [mjA800, mjB800, mjA799, mjB799] = await Promise.all([
    A.waitF(800, (x) => x.d?.mapId === 'fmj1001'),
    B.waitF(800, (x) => x.d?.mapId === 'fmj1001'),
    A.waitF(799, (x) => (x.d?.msg ?? []).length > 0),
    B.waitF(799, (x) => (x.d?.msg ?? []).length > 0),
  ]);
  ck('fmj1001: 全歼后双方均独立收到 S2C_800 + S2C_799 结算', !!mjA800 && !!mjB800 && !!mjA799 && !!mjB799);
  await A.send(214, { str: 'fmj1001' }); await B.send(214, { str: 'fmj1001' }); await sleep(250);

  // 3) 团本 T_f1001：未杀怪退图不发 318/728；全歼后双方独立 202/318/728 且退图不重复
  A.clear(); B.clear();
  await A.send(702, { mapId: 'T_f1001', pwd: '', join: 0, teamMode: 1, Magnification: 0 });
  const r3skip = String(A.got.find((x) => x.id === 702)?.d?.roomId ?? '');
  await B.send(704, { roomId: r3skip, pwd: '', iszhuzhan: 0, magnificationCount: 0 });
  await A.send(709, { mapId: 'T_f1001', roomId: r3skip });
  await A.waitF(709); await B.waitF(709);
  await A.send(705, { mapId: 'T_f1001', roomId: r3skip, type: 0 });
  await B.send(705, { mapId: 'T_f1001', roomId: r3skip, type: 0 });
  await Promise.all([A.waitF(201, (x) => x.d?.mapId === 'T_f1001'), B.waitF(201, (x) => x.d?.mapId === 'T_f1001')]);
  A.clear(); B.clear();
  await A.send(214, { str: 'T_f1001' });
  await B.send(214, { str: 'T_f1001' });
  await sleep(300);
  ck('T_f1001: 房内未清怪直接退图不发 318/728（防跳 Boss 刷奖）',
    ![...A.got, ...B.got].some((x) => x.id === 318 || x.id === 728));

  A.clear(); B.clear();
  await A.send(702, { mapId: 'T_f1001', pwd: '', join: 0, teamMode: 1, Magnification: 0 });
  const r3 = String(A.got.find((x) => x.id === 702)?.d?.roomId ?? '');
  await B.send(704, { roomId: r3, pwd: '', iszhuzhan: 0, magnificationCount: 0 });
  await A.send(709, { mapId: 'T_f1001', roomId: r3 });
  await A.waitF(709); await B.waitF(709);
  A.clear(); B.clear();
  await A.send(705, { mapId: 'T_f1001', roomId: r3, type: 0 });
  await B.send(705, { mapId: 'T_f1001', roomId: r3, type: 0 });
  await Promise.all([A.waitF(201, (x) => x.d?.mapId === 'T_f1001'), B.waitF(201, (x) => x.d?.mapId === 'T_f1001')]);
  const tbMons = await waitMonstersSettled(A, 1);
  ck('T_f1001: 房内自动刷出团本 Boss 列表', tbMons.length >= 1, `n=${tbMons.length}`);
  for (let i = 0; i < tbMons.length; i++) await killOne(i === tbMons.length - 1 ? B : A, 'T_f1001', tbMons[i]);
  // r374 Batch 19J：318 的判据不再要求 items 非空。
  // 团本奖励是**每日一次**（combat_scene 的 TEAM FUBEN CLEAR 分支用 `st[mapId] !== fwDay()` 判 fresh），
  // 同一天第二次通关时 fresh=0、items 为空但 318/728/202 照发。
  // 旧写法 `(x.d?.items ?? []).length > 0` 把「今天已经领过」误判成「结算没发到」——
  // 探针在同一天跑第二遍时必假红（19E 基线同样复现，故与 19J 的 tick 修复无关）。
  const [tbA202, tbB202, tbA318, tbB318, tbA728, tbB728] = await Promise.all([
    A.waitF(202), B.waitF(202),
    A.waitF(318), B.waitF(318),
    A.waitF(728), B.waitF(728),
  ]);
  ck('T_f1001: 清光 Boss 后双方均独立收到 202 + 318 + 728',
    !!tbA202 && !!tbB202 && !!tbA318 && !!tbB318 && !!tbA728 && !!tbB728,
    `a318=${tbA318 ? 'y' : 'n'} b318=${tbB318 ? 'y' : 'n'} a728=${tbA728 ? 'y' : 'n'} b728=${tbB728 ? 'y' : 'n'}`);
  A.clear(); B.clear();
  await A.send(214, { str: 'T_f1001' }); await B.send(214, { str: 'T_f1001' }); await sleep(300);
  ck('T_f1001: 退图不重复补发 318/728',
    ![...A.got, ...B.got].some((x) => x.id === 318 || x.id === 728));

  // 4) 局中掉线防卡死：B 局中掉线后 A 清光剩余怪仍正常通关结算
  A.clear(); B.clear();
  await A.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
  const r4 = String(A.got.find((x) => x.id === 302)?.d?.roomId ?? '');
  await B.send(304, { mapId: 'f1001', roomId: r4, pwd: '', type: 0 });
  await A.send(309, { mapId: 'f1001', roomId: r4 });
  await A.waitF(309); await B.waitF(309);
  A.clear(); B.clear();
  await A.send(305, { mapId: 'f1001', roomId: r4, type: 0 });
  await B.send(305, { mapId: 'f1001', roomId: r4, type: 0 });
  await Promise.all([A.waitF(201, (x) => x.d?.mapId === 'f1001'), B.waitF(201, (x) => x.d?.mapId === 'f1001')]);
  const dcMons = await waitMonstersSettled(A, 4);
  await killOne(A, 'f1001', dcMons[0]);
  B.close();
  await sleep(300);
  for (let i = 1; i < dcMons.length; i++) await killOne(A, 'f1001', dcMons[i]);
  const aSoloClear = await A.waitF(202, (x) => (x.d?.items ?? []).length > 0);
  ck('f1001: B 局中掉线不卡死 A（A 击杀余怪照常结算 S2C_202）', !!aSoloClear);
  await A.send(214, { str: 'f1001' });
  A.close();
}

const bad = checks.filter(([, ok]) => !ok);
for (const [n, ok, ex] of checks) console.log(`${ok ? '  ok  ' : '  FAIL'} ${n}${ex ? ' [' + ex + ']' : ''}`);
console.log(`\n${UNIT ? 'UNIT' : 'E2E'} ${checks.length - bad.length}/${checks.length} ${bad.length ? 'COOP_FUBEN_FAIL' : 'COOP_FUBEN_OK'}`);
process.exit(bad.length ? 1 : 0);
