// tools/check-b3b4.mjs - 第 189 轮 Batch-B3 + Batch-B4 端到端探针（30 号）
// 用法：
//   node --experimental-strip-types tools/check-b3b4.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r189/world.json node tools/check-b3b4.mjs
//   TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r189/world-old.json node tools/check-b3b4.mjs
// B3 = 744/756/757/761 771/772/778/811/812/823/829 991/992/997 1061/1131/1132（17 号）
// B4 = 1194 1361 1365 1367 1369 1391 1415 1447 1611 1651 1698 1884 1888 2032（14 号）
// 除 744 外，B3 全部 hot-only；B4 14 号在 OLD 表里连 req 都没有 → OLD 一律空 ack code=0。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
import { dspInviteCodeOf } from '../server/src/modules/shared/misc/fwdsp.ts';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BT = String.fromCharCode(96);

function readTable(name) {
  try {
    const txt = readFileSync('server/data/config/' + name + '.txt', 'utf8');
    const lines = txt.split(/\r?\n/).filter((l) => l.length > 0);
    const head = lines[0].split(BT).map((x) => x.trim());
    return lines.slice(2).map((l) => {
      const c = l.split(BT); const o = {};
      head.forEach((h, i) => { o[h] = c[i]; });
      return o;
    }).filter((o) => Object.values(o).some((v) => String(v ?? '').length > 0));
  } catch { return []; }
}

if (UNIT) {
  const C = await import('../server/src/modules/shared/misc/fwdsp.ts');
  const P = await import('../server/src/modules/shop/platad.ts');
  const S = await import('../server/src/modules/shared/activity/springfest.ts');
  const B4 = await import('../server/src/modules/shared/misc/b4misc.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const sizes = C.fwdspTableSizes();
  ck('dsp 表规模：chouQu/choose/fuli/renWu 全部有行', sizes.chouQu > 0 && sizes.choose > 0 && sizes.fuli > 0 && sizes.renWu > 0);
  ck('dsp 邀请档位 >=3 档', C.dspInviteTiers().length >= 3);
  ck('邀请码格式 YQ+6', C.dspInviteCodeValid(C.dspInviteCodeOf('pm3test2')));
  ck('自己的邀请码不能绑定自己', C.dspBindInvite({ id: 'pm3test2' }, C.dspInviteCodeOf('pm3test2'), { players: [{ id: 'pm3test2' }, { id: 'pmwfpcy8646b' }] }).ok === false);
  ck('他人邀请码可绑定', C.dspBindInvite({ id: 'pmwfpcy8646b' }, C.dspInviteCodeOf('pm3test2'), { players: [{ id: 'pm3test2' }] }).ok === true);
  const p0 = { id: 'p1', name: 'n1' };
  const fp = C.dspFuliPayload(p0);
  ck('992 福利列表恒 >=1 行且每行 list[0] 有 it1/it2', fp.robotTask.length >= 1 && fp.robotTask.every((r) => Array.isArray(r.list) && r.list.length >= 1 && typeof r.list[0].it1 === 'number' && typeof r.list[0].it2 === 'number'));
  const inv = C.dspInvitePayload(p0);
  ck('1131 list>=1 且 hdEndTime 是毫秒串', inv.list.length >= 1 && /^\d{13}$/.test(String(inv.hdEndTime)));
  ck('991 未知池被拒', C.dspChooseVocation(p0, 'no-such-pool', 1).ok === false);
  const zx = P.zunxiangPayload();
  ck('811 尊享 list>=1 且 id 为正整数', zx.list.length >= 1 && zx.list.every((r) => r.intValue > 0));
  ck('771 无参领取返回 code!=0', P.wxClubClaim(p0, 0, '', () => {}, Date.now()).code !== 0);
  const q757 = S.sfQuestList757({});
  ck('757 robotTask>=15 行且每行 list[0] 存在', q757.robotTask.length >= 15 && q757.robotTask.every((r) => Array.isArray(r.list) && r.list.length >= 1));
  ck('757 needsState 为真（无充值流水）', q757.needsState === true);
  ck('756 无充值台账 → 拒绝', S.sfGiftClaim756({}, '1').ok === false);
  ck('1369 成功回 it=2', B4.b4SanDuanClaim({ it: 0 }, false).payload.it === 2);
  ck('1369 重复领取被拒', B4.b4SanDuanClaim({ it: 0 }, true).ok === false);
  ck('1194 strs 全是 sN', B4.b4CorssServerIdsRes({ serverInfo: [{ serverId: 's1' }, { serverId: 'bad' }] }, 1).payload.serverIds.strs.every((s) => /^s\d+$/.test(s)));
  ck('1698 it 被 cap 封顶', B4.b4MotaLuanRuAmount({ kills: { a: 40, b: 40 } }, 50).payload.it === 50);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS b3b4-unit' : 'FAIL b3b4-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const w0 = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = w0.players.find((p) => p.accountId === 'test1');
const p2 = w0.players.find((p) => p.accountId === 'test2');
if (!p1) { console.log('FAIL b3b4 (missing test1 in ' + WORLD + ')'); process.exit(1); }
const HOT_ONLY = [744, 756, 757, 761, 771, 772, 778, 811, 812, 823, 829, 991, 992, 997, 1061, 1131, 1132, 1194, 1361, 1365, 1367, 1369, 1391, 1415, 1447, 1611, 1651, 1698, 1884, 1888, 2032];
const WATCH = new Set([1, 3, 4, 10, 20, 755, 1062].concat(HOT_ONLY));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; } };
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; const got = []; let netError = false;
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const sendRawBody = async (id, body) => { ws.send(frame(id, seq++, body)); await sleep(48); };
  const send = async (id, o) => sendRawBody(id, enc(id, o));
  const sendStr = async (id, s) => { const b = Buffer.from(String(s), 'utf8'); await sendRawBody(id, Buffer.concat([Buffer.from([0x0a, b.length]), b])); };
  const waitLast = async (id, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = got.filter((x) => x.id === id); if (f.length) return f[f.length - 1]; await sleep(40); } return null; };
  const clear = () => { got.length = 0; };
  const close = () => { try { ws.close(); } catch {} };
  return { ws, send, sendStr, clear, got, opened, netError: () => netError, waitLast, close };
}

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL b3b4 (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await a.send(1, { accId: 'test1' });
await a.send(3, { str: p1.id });
await sleep(700);

const step = async (id, body) => { a.clear(); await a.send(id, body); return a.waitLast(id); };
const stepStr = async (id, s) => { a.clear(); await a.sendStr(id, s); return a.waitLast(id); };

if (TABLE === 'hot') {
  // ---- B3a 春季族 ----
  const f757 = await step(757, null);
  const rt = f757?.d?.robotTask ?? [];
  ck('757 code=0 且 robotTask>=15 行', f757?.code === 0 && rt.length >= 15);
  ck('757 每行 list[0] 存在且 id 是数字串', rt.every((r) => Array.isArray(r.list) && r.list.length >= 1 && /^\d+$/.test(String(r.id))));
  const f756 = await step(756, { intValue: 0, strValue: '1' });
  ck('756 无充值台账 → code=-1（如实拒绝）', f756?.code === -1);
  const cjbRows = readTable('chuanJiaBaoData');
  const place = String(cjbRows[0]?.place ?? '0');
  const f761 = await step(761, { str: place });
  ck('761 回 IntStrMsg 且 strValue=place', !!f761 && f761.d && String(f761.d.strValue) === place);
  ck('761 成功后 intValue>=1（失败则 code=-1）', f761.code === 0 ? Number(f761.d.intValue) >= 1 : f761.code === -1);
  const f744 = await step(744, { strValue: '__no_such_exchange__', intValue: 1 });
  ck('744 非法兑换 id → code=-1（两表都无 resp 只能 ack）', f744?.code === -1);
  // ---- B3b 平台族 ----
  const f772 = await step(772, { str: dspInviteCodeOf(String(p2?.id ?? 'x')) });
  ck('772 必须带 {it} 且是数字（空载荷客户端会崩）', !!f772 && f772.d && typeof f772.d.it === 'number');
  const f778 = await step(778, { str: 'dx-1' });
  ck('778 无 resp 类型 → 只有 ack', f778?.code === 0);
  const f811 = await step(811, null);
  const zl = f811?.d?.list ?? [];
  ck('811 尊享 list>=1 且 intValue>0', f811?.code === 0 && zl.length >= 1 && zl.every((r) => Number(r.intValue) > 0));
  const f812 = await step(812, null);
  ck('812 广告回执 code=0', f812?.code === 0);
  const f829 = await step(829, { str: 'pc-1' });
  ck('829 PC 领取回 {it} 且 code 是数字', !!f829 && typeof f829.code === 'number' && !!f829.d && typeof f829.d.it === 'number');
  // ---- B3c 符文/道士/邀请 ----
  const f991 = await step(991, { strValue: '__no_pool__', intValue: 1 });
  ck('991 未知奖池 → code<0', typeof f991?.code === 'number' && f991.code < 0);
  const f992 = await step(992, null);
  const fr = f992?.d?.robotTask ?? [];
  ck('992 robotTask>=1 且每行 list[0] 有 it1/it2', f992?.code === 0 && fr.length >= 1 && fr.every((r) => Array.isArray(r.list) && r.list.length >= 1));
  const fuliRows = readTable('FuWenFuliData');
  const fuliId = String(fuliRows[0]?.id ?? '');
  const f997a = await stepStr(997, fuliId);
  ck('997 首次领取 code=0，进度不足/已领取 code<0', !!f997a && (f997a.code === 0 || f997a.code < 0));
  if (f997a && f997a.code === 0) {
    const f997b = await stepStr(997, fuliId);
    ck('997 重复领取被拒（code<0）', !!f997b && f997b.code < 0);
  } else ck('997 重复领取被拒（首轮未成功，跳过）', true);
  const dsRows = readTable('DaoShiRenWuData');
  const dsRow = dsRows.find((r) => String(r.finishCondition) === 'F_PlayerLv' && Number(r.finishConditionPars ?? 0) <= Number(p1.lv ?? 0)) ?? dsRows[0];
  const f1061 = await step(1061, { str: String(dsRow?.id ?? '') });
  ck('1061 成功 → 推 S2C_1062 且 id 同源；needsState=-4；已领取=-2/-1（重复跑）', f1061?.code === 0 ? !!a.got.find((x) => x.id === 1062 && String(x.d?.id) === String(dsRow?.id)) : [-4, -2, -1].includes(Number(f1061?.code)));
  const f1131 = await step(1131, null);
  const inv = f1131?.d?.list ?? [];
  ck('1131 list>=1 且 hdEndTime 是 13 位毫秒串', f1131?.code === 0 && inv.length >= 1 && /^\d{13}$/.test(String(f1131?.d?.hdEndTime)));
  const f1132 = await step(1132, { str: dspInviteCodeOf(String(p2?.id ?? 'x')) });
  ck('1132 他人邀请码 → code=0', f1132?.code === 0);
  const f1132b = await step(1132, { str: '__bad__' });
  ck('1132 非法格式 → code=-4', f1132b?.code === -4);
  // ---- B4 十四号 ----
  const f1194 = await step(1194, { it: 1 });
  const strs = f1194?.d?.serverIds?.strs ?? [];
  ck('1194 strs 非空且全是 sN（客户端 parseInt(match) 无判空）', f1194?.code === 0 && strs.length >= 1 && strs.every((s) => /^s\d+$/.test(String(s))));
  const f1361 = await step(1361, { it: 3 });
  ck('1361 回显 it=3', f1361?.code === 0 && Number(f1361?.d?.it) === 3);
  const f1365 = await step(1365, { it1: 1, it2: 0 });
  ck('1365 回显 it1', f1365?.code === 0 && Number(f1365?.d?.it1) === 1);
  const f1367 = await step(1367, { str: 'wan-1' });
  ck('1367 回显 str 且 code=0', f1367?.code === 0 && String(f1367?.d?.str) === 'wan-1');
  const f1369 = await step(1369, { it: 0 });
  ck('1369 成功必须回 it=2（回 0 会让按钮永远可点）；重复跑 code=-1', f1369?.code === 0 ? Number(f1369?.d?.it) === 2 : f1369?.code === -1);
  const f1369b = await step(1369, { it: 0 });
  ck('1369 重复领取 → code=-1', f1369b?.code === -1);
  const f1391 = await step(1391, { str: 'jq1001' });
  ck('1391 剧情进场 ack code=0', f1391?.code === 0);
  const f1415 = await step(1415, { str: 'f1001' });
  ck('1415 魔塔预伤害退出 ack code=0', f1415?.code === 0);
  const f1447 = await step(1447, { intValue: 0, strValue: '1' });
  ck('1447 首次领取 code=0 且回显 whetherCirculate(0)+id，重复领取 code=-1', f1447?.code === 0 ? Number(f1447.d?.intValue) === 0 && String(f1447.d?.strValue) === '1' : f1447?.code === -1);
  const f1447b = await step(1447, { intValue: 0, strValue: '1' });
  ck('1447 重复领取 → code=-1', f1447b?.code === -1);
  const f1611 = await step(1611, { intValue: 1, strValue: 'k1' });
  ck('1611 TBC 首充 ack code=0（无 resp 类型）', f1611?.code === 0);
  const f1651 = await step(1651, { intValue: 1, strValue: 'no-such-row' });
  ck('1651 形状合法但行不存在 → 带载荷的 code=-1', !!f1651 && f1651.code === -1 && !!f1651.d);
  const f1698 = await step(1698, null);
  ck('1698 it 在 0..50 之间', f1698?.code === 0 && typeof f1698?.d?.it === 'number' && f1698.d.it >= 0 && f1698.d.it <= 50);
  const f1884 = await step(1884, { it: 1 });
  const tbItems = f1884?.d?.items ?? [];
  ck('1884 items>=1 且 tanBaoLunCi>=1（客户端 initInfo 未判空）', f1884?.code === 0 && tbItems.length >= 1 && Number(f1884?.d?.tanBaoLunCi) >= 1);
  const f1888 = await step(1888, { intValue: 1, strValue: 'hy1' });
  ck('1888 回 RobotAccepttask 且 code=0（HalfYearTaskData 缺表只校验形状）；重复跑 code=-1', f1888?.code === 0 ? Array.isArray(f1888?.d?.robotTask) : f1888?.code === -1);
  const f2032 = await step(2032, { key: 'DJ_10063', value: 1 });
  ck('2032 地晶购买 code=0 且 intValue=1', f2032?.code === 0 && Number(f2032?.d?.intValue) === 1);
  const f2032b = await step(2032, { key: '__no_such_shop__', value: 1 });
  ck('2032 未知 shopId → code=-1（客户端 getData 无判空，服务端是唯一防线）', f2032b?.code === -1);
} else {
  // ---- OLD：14 个 B4 号连 req 都没有、B3 除 744 外全 hot-only → 一律空 ack code=0 ----
  // 744 是两表都有 req 的号，空包会被服务端按 no-row 拒绝，因此单独断言（两表都无 resp，只能 push code）。
  for (const id of HOT_ONLY) {
    if (id === 744) continue;
    a.clear();
    await a.send(id, null);
    const f = await a.waitLast(id);
    ck('OLD ' + id + ' 空 ack code=0', f?.code === 0);
  }
  a.clear();
  await a.send(744, { strValue: '__no_such_exchange__', intValue: 1 });
  const f744o = await a.waitLast(744);
  ck('OLD 744 非法兑换 id → code=-1（两表 resp 皆无，只能推 code）', f744o?.code === -1);
}

a.close();
await sleep(120);
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length + ' (' + TABLE + ':' + PORT + ')');
console.log(pass === checks.length ? 'PASS b3b4' : 'FAIL b3b4');
process.exit(pass === checks.length ? 0 : 1);
