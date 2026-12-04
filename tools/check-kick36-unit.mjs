// 第 226 轮：36（顶号通知）离线单测。
// 背景（P7 解禁 R4 的 36）：客户端 NetClient 的 netFun[S2C_36] 里 it=1 强制下线 / it=2 顶号 / it=6 logout；
// 客户端收到 it=2 会自己 disconnect() 并关掉重连，所以服务端只需要「通知」，不要主动 ws.close()
// （强关会让客户端走 onSocketConnectClosed(undefined) 的意外断线分支触发 doReconnect，与顶号意图相反）。
// 本测用 mpSetEmit 注入记帧器，验证 kickSameRole 只对「同 roleId 的旧连接」发一帧 36{it:2}。
import { mpJoin, mpSetEmit } from '../server/src/core/multiplayer.ts';

const fails = [];
let pass = 0;
const ck = (name, cond, extra = '') => {
  if (cond) pass++; else fails.push(name);
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};

const frames = [];
mpSetEmit((t, id, body) => frames.push({ conn: t.connId, id, body }));
// mpJoin 会走 viewPlayerOf 生成视野快照，夹具必须带 p.items/p.skills/p.lv/p.exp 等最小字段。
const mkPlayer = (id) => ({ id, mapId: 'm1001', px: 100, py: 100, name: 'p-' + id, lv: 1, exp: 0, hp: 100, mp: 100, items: [], skills: [], cards: {}, money: 0, gold: 0 });
const mkPeer = (connId, p) => ({ connId, player: p, px: 100, py: 100, roomId: '', send() {}, log() {} });

// A) 顶号：同 roleId 的第二个连接进场，旧连接恰好收一帧 36{it:2}
const A = mkPeer(1, mkPlayer('role-kick'));
mpJoin(A);
frames.length = 0;
const B = mkPeer(2, mkPlayer('role-kick'));
mpJoin(B);
const kick = frames.filter((f) => f.id === 36);
ck('顶号时恰好发一帧 36', kick.length === 1, 'count=' + kick.length + ' ids=' + JSON.stringify(frames.map((f) => f.id)));
ck('36 的目标是旧连接（connId=1）', kick[0]?.conn === 1, 'conn=' + (kick[0] && kick[0].conn));
ck('36 载荷 it=2（顶号）', kick[0]?.body?.it === 2, JSON.stringify(kick[0]?.body));
ck('36 的 it 只能是 1 或 2（永不 0，防 F17 空语义）', kick.every((f) => f.body?.it === 1 || f.body?.it === 2));
ck('顶号同时仍广播 21 离场（顺序：36 在 21 之前）', (() => {
  const i36 = frames.findIndex((f) => f.id === 36);
  const i21 = frames.findIndex((f) => f.id === 21);
  return i36 >= 0 && (!(i21 >= 0) || i36 < i21);
})(), JSON.stringify(frames.map((f) => f.id)));

// B) 不同 roleId 进场：不得发 36
frames.length = 0;
const C = mkPeer(3, mkPlayer('role-other'));
mpJoin(C);
ck('不同角色进场不发 36（无顶号不误发）', frames.every((f) => f.id !== 36), JSON.stringify(frames.map((f) => f.id)));

// C) 同一连接重复 mpJoin（重连/切场景）：自己不是「旧连接」，不得给自己发 36
frames.length = 0;
mpJoin(B);
ck('同一连接重复进场不给自己发 36', frames.every((f) => f.id !== 36), JSON.stringify(frames.map((f) => f.id)));

console.log('KICK36 ' + (fails.length === 0 ? 'OK' : 'FAIL') + ' pass=' + pass + ' fail=' + fails.length);
if (fails.length) { console.log('failed: ' + fails.join(' | ')); process.exit(1); }
