import { readServerSource } from './lib/server-src.mjs';
// tools/check-m4-tail-adapter.mjs — M4 长尾 53/54/266/621 双表适配验证（只读、可复跑）
// 故意不叫 probe-*.mjs，避免被 tools/regress.sh 收录。
// 用法：
//   node tools/check-m4-tail-adapter.mjs --audit          静态跨表字段矩阵（无需服务）
//   TABLE=old PORT=19100 node tools/check-m4-tail-adapter.mjs
//   TABLE=hot PORT=19101 node tools/check-m4-tail-adapter.mjs
// 客户端消费者语义（client-hot 1.0.482）：
//   53  RoleQiangHuaView.onClickQianghua  读 t.list[].buwei / t.list[].lv
//   54  QiangHuaLianSuoDlg.onUpJie       读 t.level / t.type / t.verNum / t.playerId
//   266 GuildSkillsViewUI.onShowSkillInfo 读 t.partnerIds[].strValue / intValue / intValue2
//   621 HofManager.onGetHofMsg           遍历 t.list 取 s.list 与 s.verNum（嵌套升级）
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const AUDIT = process.argv.includes('--audit');
const PORT = Number(process.env.PORT ?? 9100);
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const TARGETS = [53, 54, 191, 192, 266, 493, 621];

// ---- 静态跨表字段审计：带 handler 的改类型 resp 适配状态 ----
if (AUDIT) {
  const oldMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
  const hotMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
  const oldRoot = protobuf.loadSync('proto/hot/gamepb.proto');
  const hotRoot = protobuf.loadSync('proto/hot/gamepb.proto');
  const idx = readServerSource().split(String.fromCharCode(10));
  const sig = (root, name) => {
    if (!name) return '<none>';
    try { return root.lookupType(name).fieldsArray.map((f) => f.id + ':' + f.name + ':' + f.type + (f.repeated ? '[]' : '')).sort().join(','); }
    catch (e) { return '<lookup-fail ' + e.message + '>'; }
  };
  const handlerHasHot = (id) => {
    const start = idx.findIndex((l) => new RegExp('^  ' + id + ':').test(l));
    if (start < 0) return 'NO_HANDLER';
    let end = start + 1;
    while (end < idx.length && !/^  [0-9]+:/.test(idx[end]) && !/^  \/\/ ----/.test(idx[end])) end++;
    return idx.slice(start, end).join(' ').includes('isHot()') ? 'ADAPTED' : 'OLD_ONLY';
  };
  console.log('AUDIT M4 tail: resp with handler, old vs hot field layout');
  for (const id of TARGETS) {
    const on = oldMap.resp[String(id)]; const hn = hotMap.resp[String(id)];
    const so = sig(oldRoot, on); const sh = sig(hotRoot, hn);
    const shared = so === sh ? 'SAME' : 'DIFF';
    console.log('  id=' + id + ' ' + String(on) + ' -> ' + String(hn) + ' fields=' + shared + ' handler=' + handlerHasHot(id));
    console.log('      old {' + so + '}');
    console.log('      hot {' + sh + '}');
  }
  console.log('AUDIT_NOTE 191/192=round65; 53/54/266/621=round66; 493 shared-field + empty list = no adapter needed');
  process.exit(0);
}

// ---- 端到端双表验证 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const t = root.lookupType(msgmap.resp[String(id)]);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};
const ws = new WebSocket('ws://127.0.0.1:' + PORT);
const frames = [];
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  frames.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), len: b.readInt32LE(0), payload: b.subarray(14) });
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (id, uuid, o) => { ws.send(frame(id, uuid, enc(id, o))); return wait(320); };
const results = [];
const chk = (label, ok, detail) => results.push([label, !!ok, String(detail)]);

async function probe(label, id, uuid, body, assertFn) {
  frames.length = 0;
  await send(id, uuid, body);
  // 有界轮询：满负载下 53 的强化结算（扣钱/扣道具 + 多帧推送）实测 691ms > 旧固定 580ms 窗口。
  for (let i = 0; i < 75; i++) {
    if (frames.find((x) => x.id === id && x.uuid === uuid)) break;
    await wait(40);
  }
  const f = frames.find((x) => x.id === id && x.uuid === uuid);
  if (!f) { chk(label, false, 'no S2C_' + id + ' frame'); return; }
  if (f.len === 0) { chk(label, false, 'empty ack (coerce dropped every key)'); return; }
  let got;
  try { got = dec(id, f.payload); } catch (e) { chk(label, false, 'decode: ' + e.message); return; }
  let ok = false; let detail = JSON.stringify(got);
  try { ok = assertFn(got); } catch (e) { detail = 'assert threw: ' + e.message; }
  chk(label, ok, detail);
}

await new Promise((r) => ws.on('open', r));
await send(1, 900, { accId: 'test1' });
await send(3, 901, { str: 'pmwfpcy8646b' });
await wait(750);

if (TABLE === 'hot') {
  // 53 StrengthReqVer -> StrengthResps{list:[StrengthRespVer]}
  await probe('53 HOT list[]', 53, 910, { weidu: 2, buwei: 0, verNum: 7, playerId: 'pmwfpcy8646b', type: 2, count: 1 },
    (g) => Array.isArray(g.list) && g.list.length >= 1 && g.list[0].weidu === 2 && typeof g.list[0].lv === 'number' && g.list[0].lv >= 1 && g.list[0].playerId === 'pmwfpcy8646b');
  // 54 StrengSuitInfo -> StrengSuitInfo (level from real state)
  await probe('54 HOT level', 54, 911, { type: 2, verNum: 7, playerId: 'pmwfpcy8646b', level: 0 },
    (g) => g.playerId === 'pmwfpcy8646b' && g.type === 2 && typeof g.level === 'number' && g.level >= 1);
  // 266 IdMsg -> BattlefrontTeam{partnerIds:[Int2StrMsg]}
  await probe('266 HOT partnerIds[]', 266, 912, { str: 'x' },
    (g) => Array.isArray(g.partnerIds) && g.partnerIds.length >= 1 && typeof g.partnerIds[0].strValue === 'string');
  // 621 -> MingRenTangData{list:[MingRenTangRes{list:[MingRenTangInfo],verNum}]}
  await probe('621 HOT nested list', 621, 913, null,
    (g) => Array.isArray(g.list) && g.list.length >= 1 && Array.isArray(g.list[0].list) && g.list[0].list.length >= 1);
} else {
  // 默认 OLD 路径逐字节不变
  await probe('53 OLD weidu/buwei/lv', 53, 910, { weidu: 2, buwei: 0 },
    (g) => g.weidu === 2 && g.buwei === 0 && typeof g.lv === 'number' && g.lv >= 1);
  await probe('54 OLD it1/it2', 54, 911, { it: 2 },
    (g) => g.it1 === 2 && typeof g.it2 === 'number');
  await probe('266 OLD list[]', 266, 912, { str: 'x' },
    (g) => Array.isArray(g.list) && g.list.length >= 1 && typeof g.list[0].strValue === 'string');
  await probe('621 OLD flat list[]', 621, 913, null,
    (g) => Array.isArray(g.list) && g.list.length >= 1 && typeof g.list[0].id === 'string' && g.list[0].id.length > 0);
}

const ok = results.every((r) => r[1]);
for (const [l, s, d] of results) console.log((s ? 'ok   ' : 'FAIL ') + l + ' :: ' + d);
console.log((ok ? 'PASS' : 'FAIL') + ' m4-tail-adapter TABLE=' + TABLE + ' PORT=' + PORT);
ws.close();
process.exit(ok ? 0 : 1);
