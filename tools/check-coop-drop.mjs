#!/usr/bin/env node
/**
 * r320 Stage 2 门禁：双 WS 并发拾取同一掉落 uuid，验证「先到先得、绝不复制 + 全场 S2C_21」。
 *
 *   node tools/check-coop-drop.mjs --unit          # 离线：场景分层 key / 掉落 TTL 结构断言
 *   TABLE=hot PORT=9100 node tools/check-coop-drop.mjs   # e2e：两个连接进同一 public 场景并发抢同一掉落
 *
 * 为什么要有这条：
 *   r319 的 ctx.drops 是每连接一份，两名玩家各自持有一整份掉落副本 ⇒ C2S_55 各拾各的，
 *   同一 uuid 被入包两次（复制道具）。r320 把 drops 上提到场景实例，C2S_55 同步 get+delete
 *   原子摘除，未摘到的连接直接跳过。本探针用真双 WS 把这条锁死。
 *
 * 注意：本探针不依赖 GM addDrop 的回放夹具语义，而是用 GM 在同一个场景里注入一个已知 uuid，
 * 两个连接同时发 C2S_55，断言只有一方入包、双方都收到 S2C_21。
 */
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import WebSocket from 'ws';

const UNIT = process.argv.includes('--unit');
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = process.env.ACC ?? 'test1';
const ROLE = process.env.ROLE ?? 'pmwfpcy8646b';
const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function frame(id, uuid, body) {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4);
  b.writeInt16LE(uuid, 6); body.copy(b, 8); return b;
}

/* ══════ 1) 离线：分层 key + TTL 结构 ══════ */
async function unit() {
  const { sceneEnsure, sceneDestroy, sceneExpireDrops, sceneReset, SCENE_DROP_TTL_MS, sceneKeys } = await import('../server/src/core/scene.ts');
  sceneReset();
  const a = sceneEnsure('m1003', 'm1003', 'public');
  const b = sceneEnsure('f1001#p:u1', 'f1001', 'solo');
  const c = sceneEnsure('f1001#p:u2', 'f1001', 'solo');
  const d = sceneEnsure('fbp001#g:g1', 'fbp001', 'guild');
  ck('分层 key 互不复用', new Set(sceneKeys()).size === 4 && a !== b && b !== c && c !== d);
  ck('solo 按 playerId 拆实例（两不同玩家不同场景）', b !== c);
  ck('掉落 TTL 是 120s 量级（inferred）', SCENE_DROP_TTL_MS >= 60000 && SCENE_DROP_TTL_MS <= 300000, String(SCENE_DROP_TTL_MS));
  a.drops.set('x', { tId: '10002', count: 1, x: 0, y: 0, expireAt: Date.now() - 1 });
  a.drops.set('y', { tId: '10002', count: 1, x: 0, y: 0, expireAt: Date.now() + 99999 });
  const expired = sceneExpireDrops(a);
  ck('过期掉落被摘除且未到期保留', expired.length === 1 && expired[0] === 'x' && a.drops.has('y') && !a.drops.has('x'));
  sceneReset();
}

/* ══════ 2) e2e：双 WS 并发拾取 ══════ */
const root = UNIT ? null : protobuf.loadSync('proto/hot/gamepb.proto');
const map = UNIT ? null : JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));

function conn(tag) {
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
    ws, got, send,
    open: () => new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); }),
    login: async () => { send(1, { accId: ACC }); await sleep(300); send(3, { str: ROLE }); await sleep(1000); },
    clear: () => { got.length = 0; },
    close: () => ws.close(),
  };
}

async function e2e() {
  const a = conn('A'), b = conn('B');
  await Promise.all([a.open(), b.open()]);
  await Promise.all([a.login(), b.login()]);
  // 两人都进同一张 public 图（m1003），确保共享一个场景实例
  await a.send(209, { str: 'm1003' }); await sleep(300);
  await b.send(209, { str: 'm1003' }); await sleep(1200);
  // GM 注入一个已知 uuid 的掉落（发送到 A，落在 A 所在场景 = 共享场景）
  const dropUuid = 'COOP-' + Date.now().toString(36);
  a.send(9, { str: `addDrop,${dropUuid},10002,7,0,0` });
  await sleep(400);
  await a.send(209, { str: 'm1003' }); await sleep(100); // 让 A 重新同步场景（不换图，仍是同一场景）
  await sleep(400);
  // 两人都该看到这个掉落物
  const a18 = a.got.filter((x) => x.id === 18).some((x) => (x.d?.itemList ?? []).some((i) => String(i.uuId) === dropUuid));
  const b18 = b.got.filter((x) => x.id === 18).some((x) => (x.d?.itemList ?? []).some((i) => String(i.uuId) === dropUuid));
  ck('掉落物注入后 A/B 双方都收到 S2C_18（场景共享）', a18 && b18, `A=${a18} B=${b18}`);
  // 并发拾取同一 uuid：真同时发出，不串行等待
  a.clear(); b.clear();
  a.send(55, { uuid: [dropUuid] });
  b.send(55, { uuid: [dropUuid] });
  await sleep(700);
  const a10 = a.got.filter((x) => x.id === 10);
  const b10 = b.got.filter((x) => x.id === 10);
  // 货币掉落不入 10，而是入 15（r381 Batch 19Y：原先还发 S2C_33，但官服 33 是「获得经验」飘字，
  //   与拾取货币无关，已从拾取路径移除）—— 用 S2C_15 的 money 属性帧判定谁真正拿到了
  const moneyOf = (c) => c.got.filter((x) => x.id === 15).flatMap((x) => x.d?.attrs ?? []).filter((at) => Number(at.key) === 10001);
  const a15 = moneyOf(a);
  const b15 = moneyOf(b);
  const winners = (a15.length > 0 ? 1 : 0) + (b15.length > 0 ? 1 : 0);
  ck('并发拾取只有一方入账（S2C_15 money 帧恰好 1 条）', winners === 1, `A15=${a15.length} B15=${b15.length} A10=${a10.length} B10=${b10.length}`);
  const a21 = a.got.filter((x) => x.id === 21).some((x) => (x.d?.strs ?? []).includes(dropUuid));
  const b21 = b.got.filter((x) => x.id === 21).some((x) => (x.d?.strs ?? []).includes(dropUuid));
  ck('S2C_21 移除帧广播给双方', a21 && b21, `A21=${a21} B21=${b21}`);
  a.close(); b.close();
}

if (UNIT) await unit(); else await e2e();
const bad = checks.filter(([, ok]) => !ok);
for (const [n, ok, extra] of checks) console.log(`${ok ? '  ok  ' : '  FAIL'} ${n}${extra ? '  [' + extra + ']' : ''}`);
console.log(`\n${UNIT ? 'UNIT' : 'E2E'} ${checks.length - bad.length}/${checks.length} ${bad.length ? 'COOP_DROP_FAIL' : 'COOP_DROP_OK'}`);
process.exit(bad.length ? 1 : 0);
