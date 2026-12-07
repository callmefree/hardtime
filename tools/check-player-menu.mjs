// tools/check-player-menu.mjs - 第 77 轮 玩家菜单（25/241/243/245/247/256/362）跨连接验证（只读、可复跑）
// 用法：
//   TABLE=hot PORT=9100 node tools/check-player-menu.mjs
//   HOST=192.168.1.36 TABLE=hot PORT=9100 WORLD_FILE=/workspace/.tmp/x/world.json node tools/check-player-menu.mjs
// 用例：A=test1（会长）、B=test2（入会→被改职位→被踢）、C=未登录连接（全程不应收到任何帧）。
// 语义来源：client-hot/PlayerMenuManager.ts（lookOtherPlayer/privateChat/changeGuildPos/outGuild/inviteJoinGuild/tanhe）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
const p2 = world.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL player-menu (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
// 装备页数据驱动断言用：按背包分组（0 主背包 / 2 bodyEquip1 冒险 / 3 bodyEquip2 挑战 / 4 装备包）
const bagItems = (p, bag) => (p.items ?? []).filter((x) => Number(x.bag ?? 0) === bag);
// r369 Batch 19E：ViewPlayer.equipList/cpEquipList 改成官服口径 —— **定长 16、下标 = 槽位**
// （19A §6 抓包：cpEquipList.len=16、cpSlots=[F01000001:0,-,-,-,-,F01000022:5,…]）。
// 旧断言按「稀疏数组、顺序对齐」比，改口径后必须按槽位比：每件期望装备都要出现在它自己的 slot 上，
// 且非空槽数量等于期望件数（多塞 = 假绿）。
const sameItems = (got, exp) => {
  if (!Array.isArray(got) || got.length !== 16) return false;
  const filled = got.filter((x) => x && x.tempId);
  if (filled.length !== exp.length) return false;
  return exp.every((x) => {
    const slot = Number(x.slot ?? x.currIndexY ?? -1);
    const row = got[slot];
    return !!row && String(row.tempId) === String(x.tempId) && Number(row.currIndexY) === slot;
  });
};
const advSet = bagItems(p1, 2);
const chalSet = bagItems(p1, 3);

const WATCH = new Set([11, 20, 25, 232, 233, 234, 235, 240, 243, 245, 247, 248, 250, 251, 253, 256, 362]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id)) return;
    let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(340); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
const of = (c, id) => c.got.filter((f) => f.id === id);
const pushes = (c, id) => of(c, id).filter((f) => f.uuid === 0 && f.d);
const resps = (c, id) => of(c, id).filter((f) => f.uuid !== 0);
const memberIds = (d) => (d?.list ?? []).map((m) => m.id);
const rankOf = (d, id) => Number((d?.list ?? []).find((m) => m.id === id)?.rank ?? -1);

const a = client(), b = client(), c = client();
await Promise.all([a.opened, b.opened, c.opened]);
if (a.netError() || b.netError() || c.netError()) { console.log('FAIL player-menu (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

// 前置：A 从「无帮派」起步
a.clear();
await login(a, 'test1', p1.id);
await a.send(233, null);
const pre = resps(a, 233);
if (pre.length && pre[0].d?.guildId) { await a.send(248, null); await sleep(300); }
await login(b, 'test2', p2.id);
// 前置：B 也必须从「无帮派」起步 —— 上一个 probe（如 check-guild-war）可能把 B 留在某个公会里，
// 那样 256 邀请/232 申请都会被服务端按「已在会」拒绝，后面整条 232/251/241/243 链会连锁失败。
await b.send(233, null);
const preB = resps(b, 233);
if (preB.length && preB[0].d?.guildId) { await b.send(248, null); await sleep(300); }
await sleep(300);
a.clear(); b.clear(); c.clear();

// step1：A 237 建会 → gid
await a.send(237, { strValue: '玩家菜单会', strValue2: '第 77 轮' });
await sleep(800); // 建会要 world.save + 竞技场榜同步
const aInfo = resps(a, 233);
const gid = (aInfo.length && aInfo[0].d?.guildId) || '';
ck('237 create -> A gets 233 with guildId', !!gid);
if (!gid) {
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('FAIL player-menu (no gid)');
  a.ws.close(); b.ws.close(); c.ws.close(); process.exit(1);
}

// step2：A 256 邀请 B → B 收 S2C_235 IntMsg{it:1}（邀请数亮红点）；重复邀请不叠加
a.clear(); b.clear(); c.clear();
await a.send(256, { str: p2.id });
await sleep(400);
const inv1 = pushes(b, 235);
ck('256 -> B gets 235 invite push it=1', inv1.length === 1 && Number(inv1[0].d?.it) === 1);
await a.send(256, { str: p2.id });
await sleep(400);
const inv2 = pushes(b, 235);
ck('256 duplicate -> B 235 still it=1 (dedup)', inv2.length === 2 && Number(inv2[1].d?.it) === 1);
ck('256 -> C gets no frames', c.got.length === 0);

// step3：B 232 申请 → A 250 含 B；A 251 审批 → B 在会
a.clear(); b.clear(); c.clear();
await b.send(232, { strValue: gid, intValue: 1 });
await sleep(300);
ck('232 -> A 250 lists B', pushes(a, 250).some((f) => (f.d?.list ?? []).some((r) => r.id === p2.id)));
a.clear(); b.clear(); c.clear();
await a.send(251, { id: 0, strs: [p2.id] });
await sleep(500);
ck('251 -> B joins (233 guildId=gid)', pushes(b, 233).some((f) => f.d?.guildId === gid));
ck('251 -> A 240 has p1+p2', pushes(a, 240).some((f) => memberIds(f.d).includes(p1.id) && memberIds(f.d).includes(p2.id)));

// step4：B 25 查看 A → ViewPlayer（playerMsg.id/name/lv 与存档一致，装备/技能列表存在）
a.clear(); b.clear(); c.clear();
await b.send(25, { strValue: '1', strValue2: p1.id });
const v1 = resps(b, 25).filter((f) => f.d);
ck('25 -> B gets ViewPlayer response', v1.length === 1);
const vp = v1.length ? v1[0].d : null;
ck('25 -> playerMsg.id matches world', vp && vp.playerMsg && vp.playerMsg.id === p1.id);
ck('25 -> playerMsg.name matches world', vp && vp.playerMsg && vp.playerMsg.name === p1.name);
ck('25 -> playerMsg.lv matches world', vp && vp.playerMsg && Number(vp.playerMsg.lv) === Number(p1.lv));
ck('25 -> isLook=1 + currEquipUse=2 (bodyEquip1/冒险页)', vp && Number(vp.isLook) === 1 && Number(vp.currEquipUse) === 2);
ck('25 -> attrs carry net_lv(20000) and net_zhanli(20024)', vp && (vp.attrs ?? []).some((x) => Number(x.key) === 20000 && String(x.value) === String(p1.lv)) && (vp.attrs ?? []).some((x) => Number(x.key) === 20024 && Number(x.value) > 0));
// 装备页映射：equipList = bodyEquip1(bag 2)，cpEquipList = bodyEquip2(bag 3)
// （client-hot/UserModelComp.showPlayer：currEquipUse == bodyEquip1 ? equipList : cpEquipList）
ck('25 -> equipList = bag2 (bodyEquip1/冒险) items', vp && sameItems(vp.equipList, advSet));
ck('25 -> cpEquipList = bag3 (bodyEquip2/挑战) items', vp && sameItems(vp.cpEquipList, chalSet));
ck('25 -> repeated ItemInfo really decoded (定长 16 且 bag3 的每件都落在自己的槽位上)', !!vp && (vp.cpEquipList ?? []).length === 16 && chalSet.every((x) => String((vp.cpEquipList ?? [])[Number(x.slot ?? 0)]?.tempId ?? '') === String(x.tempId)));
ck('25 -> C gets no frames', c.got.length === 0);

// step4b：B 25 查自己（test2 有 10004 技能）→ skillList 非空，验证技能字段编码合法
b.clear();
await b.send(25, { strValue: '1', strValue2: p2.id });
const self = resps(b, 25).filter((f) => f.d);
const svp = self.length ? self[0].d : null;
ck('25 self -> skillList has 10004 with lv', svp && Array.isArray(svp.skillList) && svp.skillList.some((s) => String(s.id) === '10004' && Number(s.lv) >= 1));
ck('25 self -> playerMsg.id is test2', svp && svp.playerMsg && svp.playerMsg.id === p2.id);

// step5：25 查不存在的角色 → 同 id 的 code=-1 空帧（客户端回调放弃，不弹面板）
b.clear();
await b.send(25, { strValue: '1', strValue2: 'no-such-player' });
const bad = of(b, 25).filter((f) => f.uuid !== 0);
ck('25 unknown -> code=-1 empty frame', bad.length === 1 && bad[0].code === -1 && !bad[0].d);

// step6：A 241 intValue=2 把 B 提到副会长（客户端按钮 15 → rank 2）→ A/B 都收 240 rank=2
a.clear(); b.clear(); c.clear();
await a.send(241, { intValue: 2, strValue: p2.id, strValue2: gid });
await sleep(500);
ck('241 pos=2 -> A 240 push B rank=2', pushes(a, 240).some((f) => rankOf(f.d, p2.id) === 2));
ck('241 pos=2 -> B 240 push B rank=2', pushes(b, 240).some((f) => rankOf(f.d, p2.id) === 2));
ck('241 pos=2 -> C gets no frames', c.got.length === 0);

// step7：A 241 intValue=4 把 B 降回成员（客户端按钮 17 → rank 4）
a.clear(); b.clear(); c.clear();
await a.send(241, { intValue: 4, strValue: p2.id, strValue2: gid });
await sleep(500);
ck('241 pos=4 -> A 240 push B rank=4', pushes(a, 240).some((f) => rankOf(f.d, p2.id) === 4));
ck('241 pos=4 -> B 240 push B rank=4', pushes(b, 240).some((f) => rankOf(f.d, p2.id) === 4));

// step8：A 245（转让会长按钮 20 的分支，无 intValue）→ B 升会长、A 降成员；再由 B 245 转回
a.clear(); b.clear(); c.clear();
await a.send(245, { str1: p2.id, str2: gid });
await sleep(500);
ck('245 transfer -> A 240 push B rank=1', pushes(a, 240).some((f) => rankOf(f.d, p2.id) === 1));
ck('245 transfer -> A 240 shows A demoted to 4', pushes(a, 240).some((f) => rankOf(f.d, p1.id) === 4));
ck('245 transfer -> B gets 240 push', pushes(b, 240).length >= 1);
a.clear(); b.clear(); c.clear();
await b.send(245, { str1: p1.id, str2: gid });
await sleep(500);
ck('245 transfer back -> A rank=1 again', pushes(a, 240).some((f) => rankOf(f.d, p1.id) === 1));
ck('245 transfer back -> B rank=4', pushes(a, 240).some((f) => rankOf(f.d, p2.id) === 4));

// step9：B（非会长）241 改职位 → 被拒，rank 不变
a.clear(); b.clear();
await b.send(241, { intValue: 16, strValue: p1.id, strValue2: gid });
await sleep(400);
ck('241 non-leader -> no rank change for A', !pushes(a, 240).some((f) => rankOf(f.d, p1.id) !== 1));
await a.send(240, null);
ck('241 non-leader -> B still rank=4', resps(a, 240).some((f) => rankOf(f.d, p2.id) === 4));

// step10：B 362 对 A 开私聊 → ack code=0 回显 uuid
b.clear();
await b.send(362, { strValue: p1.id, strValue2: '1' });
const pc = of(b, 362).filter((f) => f.uuid !== 0);
ck('362 -> ack code=0 with uuid echo', pc.length === 1 && pc[0].code === 0);

// step11：B 247 弹劾会长 → IdMsg{str:gid}；A（会长本人）247 → code=-1
b.clear();
await b.send(247, null);
const th = resps(b, 247).filter((f) => f.d);
ck('247 member -> IdMsg{str:gid}', th.length === 1 && th[0].d.str === gid);
a.clear();
await a.send(247, null);
const th2 = resps(a, 247);
ck('247 leader self -> code=-1', th2.length === 1 && th2[0].code === -1);

// step12：A 243 踢人 → B 收 233(空 guildId)+11；A 240 不再含 B；B 自己 233 也是空帮派
a.clear(); b.clear(); c.clear();
await a.send(243, { strValue: p2.id, strValue2: gid });
await sleep(600);
ck('243 -> B gets 233 with empty guildId', pushes(b, 233).some((f) => f.d && f.d.guildId === ''));
ck('243 -> B gets 11 attrs cleanup', of(b, 11).some((f) => (f.d?.attrs ?? []).some((x) => Number(x.key) === 20002 && String(x.value) === '')));
ck('243 -> A 240 no longer contains B', pushes(a, 240).some((f) => !memberIds(f.d).includes(p2.id) && memberIds(f.d).includes(p1.id)));
ck('243 -> C gets no frames', c.got.length === 0);
b.clear();
await b.send(233, null);
ck('243 -> B direct 233 shows no guild', resps(b, 233).some((f) => f.d && f.d.guildId === ''));

// step13：收尾——A 248 退出（末位）让默认 world 回到无帮派基线
a.clear();
await a.send(248, null);
await sleep(400);
ck('248 cleanup -> A 233 empty', of(a, 233).some((f) => f.d && f.d.guildId === ''));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError() && !b.netError() && !c.netError();
console.log(ok ? 'PASS player-menu' : 'FAIL player-menu');
a.ws.close(); b.ws.close(); c.ws.close();
process.exit(ok ? 0 : 1);
