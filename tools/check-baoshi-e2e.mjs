// tools/check-baoshi-e2e.mjs — 第210轮 宝石系统 1961–1977 端到端探针。
// 用法：TABLE=hot PORT=9108 WORLD_FILE=/workspace/.tmp/r210/w-bs-hot.json node tools/check-baoshi-e2e.mjs
// HOT：1966 全量面板 43 槽/13 部位 → 1961 激活 → 1962 镶嵌 → 1963 升级 → 1964 替换
//      → 1965/1968 宝石洗练 → 1967 卸下 → 1972 部位激活 → 1970/1971 部位洗练
//      → 1973 等级门槛（lv52 拒绝）→ GM bsUnlock 解锁 → 1974 升级 → 1975/1976 改造 → 1977 面板 → 1969 空 ack。
// OLD：1961–1977 两张旧表全无 req/resp ⇒ 只回 14 字节空 ack，1966/1977 零推送。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = world.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL baoshi-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([3, 4, 9, 10, 11, 15, 1961, 1962, 1963, 1964, 1965, 1966, 1967, 1968, 1969, 1970, 1971, 1972, 1973, 1974, 1975, 1976, 1977]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const ty = root.lookupType(n);
  try { return Buffer.from(ty.encode(ty.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const ty = root.lookupType(n);
  try { return ty.toObject(ty.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function newClient(acc, pid) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const got = [];
  let seq = 7000;
  let openResolve;
  const opened = new Promise((r) => { openResolve = r; });
  ws.on('open', () => openResolve());
  ws.on('error', () => openResolve());
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bytes: b.length, d });
  });
  const send = async (id, o, wait = 0) => { ws.send(frame(id, seq++, enc(id, o))); if (wait) await sleep(wait); };
  const clear = () => { got.length = 0; };
  const frames = (id) => got.filter((x) => x.id === id);
  const pushes = (id) => frames(id).filter((x) => x.uuid === 0);
  const last = (id) => frames(id).slice(-1)[0] ?? null;
  const waitFor = async (id, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
    return null;
  };
  const login = async () => {
    await send(1, { accId: acc }, 0);
    await send(3, { str: pid }, 0);
    return waitFor(4, 4000);
  };
  return { ws, got, send, clear, frames, pushes, last, waitFor, opened, login, close: () => ws.close() };
}

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const num = (v) => Number(v ?? 0);
const infoOf = (f) => (f && f.d) || {};
const slotOf = (panel, id) => (panel?.baoShiChaCaoInfo ?? []).find((x) => String(x.id) === id);
const partOf = (panel, mt) => (panel?.chaCaoAttrInfo ?? []).find((x) => String(x.buWeiAndIndex?.strValue) === mt);
const duOf = (panel, id) => (panel?.duoCaiBaoShi ?? []).find((x) => String(x.id) === id);

const c = newClient('test1', ME.id);
await c.opened;
const f4 = await c.login();
t('登录回 S2C_4', !!f4 && f4.code === 0, 'code=' + (f4 && f4.code));

const gm = async (cmd) => {
  c.clear();
  await c.send(9, { str: cmd }, 0);
  const f = await c.waitFor(9, 2500);
  await sleep(60);
  return f;
};

if (TABLE === 'hot') {
  /* ---------- ① 重置 + 发材料 ---------- */
  let ack = await gm('bsReset');
  t('GM bsReset code=0', !!ack && ack.code === 0, 'code=' + (ack && ack.code));
  for (const [id, n] of [['50001', 10000], ['I0000001', 100], ['I0000002', 100], ['I0030108', 100], ['I0030109', 10]]) {
    ack = await gm('bsAdd,' + id + ',' + n);
    t('GM bsAdd ' + id + ' code=0', !!ack && ack.code === 0, 'code=' + (ack && ack.code));
  }

  /* ---------- ② 1966 全量主面板 ---------- */
  c.clear();
  await c.send(1966, null, 0);
  const f66 = await c.waitFor(1966, 3000);
  const panel = infoOf(f66);
  const slots = panel.baoShiChaCaoInfo ?? [];
  const parts = panel.chaCaoAttrInfo ?? [];
  t('1966 code=0', !!f66 && f66.code === 0, 'code=' + (f66 && f66.code));
  t('1966 43 个插槽', slots.length === 43, 'n=' + slots.length);
  t('1966 13 个可洗练部位（跳过 14/15 饰品）', parts.length === 13, 'n=' + parts.length);
  t('1966 slot1 已激活 unLock=1', num(slotOf(panel, '1')?.unLock) === 1, JSON.stringify(slotOf(panel, '1')));
  t('1966 slot2 未激活 unLock=0', num(slotOf(panel, '2')?.unLock) === 0, JSON.stringify(slotOf(panel, '2')));
  t('1966 slot1 无宝石 id 为空串', String(slotOf(panel, '1')?.baoshi?.id ?? 'x') === '', JSON.stringify(slotOf(panel, '1')?.baoshi));
  t('1966 属性统计结构合法（无宝石时 attrs 为空）', !!panel.baoShiAttrStatistics && (panel.baoShiAttrStatistics.attrs === undefined || Array.isArray(panel.baoShiAttrStatistics.attrs)), JSON.stringify(panel.baoShiAttrStatistics));
  t('1966 顶层 chaCaoLvExp 有 it1/it2', typeof panel.chaCaoLvExp?.it1 === 'number' && typeof panel.chaCaoLvExp?.it2 === 'number', JSON.stringify(panel.chaCaoLvExp));
  t('1966 部位 2 realId=1、event 是对象', String(partOf(panel, '2')?.realId) === '1' && typeof partOf(panel, '2')?.event === 'object', JSON.stringify(partOf(panel, '2')));
  t('1966 awardState 非 0（无礼盒配置）', num(panel.awardState) !== 0, String(panel.awardState));

  /* ---------- ③ 1961 激活插槽 2（配置免费） ---------- */
  c.clear();
  await c.send(1961, { strs: ['2'] }, 0);
  const f61 = await c.waitFor(1961, 3000);
  t('1961 激活 slot2 code=0', !!f61 && f61.code === 0, 'code=' + (f61 && f61.code));
  t('1961 回 IntStrList intValue=1/strValue=2', num(infoOf(f61).list?.[0]?.intValue) === 1 && String(infoOf(f61).list?.[0]?.strValue) === '2', JSON.stringify(infoOf(f61)));
  const push61 = await c.waitFor(1966, 3000);
  t('1961 后推 1966 slot2 unLock=1', !!push61 && num(slotOf(infoOf(push61), '2')?.unLock) === 1, JSON.stringify(push61 && slotOf(infoOf(push61), '2')));
  t('1961 免费激活无扣款（无 S2C_3/S2C_15 属性帧）', c.frames(3).length === 0 && c.frames(15).length === 0, 'n3=' + c.frames(3).length + ' n15=' + c.frames(15).length);

  /* ---------- ④ 1962 镶嵌 2001 进 slot2 ---------- */
  c.clear();
  await c.send(1962, { str1: '2', str2: '2001' }, 0);
  const f62 = await c.waitFor(1962, 3000);
  t('1962 镶嵌 code=0', !!f62 && f62.code === 0, 'code=' + (f62 && f62.code));
  t('1962 回 BaoShiInfo id=2001 且带词条', String(infoOf(f62).id) === '2001' && (infoOf(f62).baoShiAttr ?? []).length >= 1, JSON.stringify(infoOf(f62)));
  const push62 = await c.waitFor(1966, 3000);
  t('1962 后推 1966 slot2 unLock=2 且 baoshi.id=2001', !!push62 && num(slotOf(infoOf(push62), '2')?.unLock) === 2 && String(slotOf(infoOf(push62), '2')?.baoshi?.id) === '2001', JSON.stringify(push62 && slotOf(infoOf(push62), '2')));
  t('1962 扣 10002 绑金推 S2C_15 attrs key=10001', c.frames(15).some((f) => (infoOf(f).attrs ?? []).some((a) => num(a.key) === 10001)), JSON.stringify(c.frames(15).map((f) => f.d)));
  t('1962 后属性统计出现宝石词条', (infoOf(push62).baoShiAttrStatistics?.attrs ?? []).length >= 1, JSON.stringify(infoOf(push62).baoShiAttrStatistics));

  /* ---------- ⑤ 1962 重复镶嵌拒绝 ---------- */
  c.clear();
  await c.send(1962, { str1: '2', str2: '2001' }, 0);
  let fr = await c.waitFor(1962, 2000);
  t('1962 重复镶嵌 code=-1', !!fr && fr.code === -1, 'code=' + (fr && fr.code));

  /* ---------- ⑥ 1963 升级 2001 -> 2002 ---------- */
  c.clear();
  await c.send(1963, { str: '2001' }, 0);
  const f63 = await c.waitFor(1963, 3000);
  t('1963 升级 code=0 且回 id=2002', !!f63 && f63.code === 0 && String(infoOf(f63).id) === '2002', 'code=' + (f63 && f63.code) + ' id=' + String(infoOf(f63).id));
  const push63 = await c.waitFor(1966, 3000);
  t('1963 后推 1966 slot2 baoshi.id=2002', !!push63 && String(slotOf(infoOf(push63), '2')?.baoshi?.id) === '2002', JSON.stringify(push63 && slotOf(infoOf(push63), '2')));

  /* ---------- ⑦ 1964 替换回 2001（降级返还差额） ---------- */
  c.clear();
  await c.send(1964, { str1: '2', str2: '2001' }, 0);
  const f64 = await c.waitFor(1964, 3000);
  t('1964 替换 code=0 且回 id=2001', !!f64 && f64.code === 0 && String(infoOf(f64).id) === '2001', 'code=' + (f64 && f64.code) + ' id=' + String(infoOf(f64).id));
  const push64 = await c.waitFor(1966, 3000);
  t('1964 后推 1966 slot2 baoshi.id=2001', !!push64 && String(slotOf(infoOf(push64), '2')?.baoshi?.id) === '2001', JSON.stringify(push64 && slotOf(infoOf(push64), '2')));

  /* ---------- ⑧ 1965 洗练预览 + 1968 保存 ---------- */
  c.clear();
  await c.send(1965, { strValue: '2', intValue: 0 }, 0);
  const f65 = await c.waitFor(1965, 3000);
  t('1965 洗练预览 code=0 id=2001 带词条', !!f65 && f65.code === 0 && String(infoOf(f65).id) === '2001' && (infoOf(f65).baoShiAttr ?? []).length >= 1, JSON.stringify(f65 && f65.d));
  c.clear();
  await c.send(1968, { strValue: '2', intValue: 1 }, 0);
  const f68 = await c.waitFor(1968, 3000);
  t('1968 保存洗练 code=0 id=2001', !!f68 && f68.code === 0 && String(infoOf(f68).id) === '2001', JSON.stringify(f68 && f68.d));
  const push68 = await c.waitFor(1966, 3000);
  t('1968 后推 1966 slot2 带已保存词条', !!push68 && (slotOf(infoOf(push68), '2')?.baoshi?.baoShiAttr ?? []).length >= 1, JSON.stringify(push68 && slotOf(infoOf(push68), '2')));

  /* ---------- ⑨ 1967 卸下 ---------- */
  c.clear();
  await c.send(1967, { str: '2' }, 0);
  const f67 = await c.waitFor(1967, 3000);
  t('1967 卸下回空 ack code=0', !!f67 && f67.code === 0 && f67.d === null, 'code=' + (f67 && f67.code) + ' bytes=' + (f67 && f67.bytes));
  const push67 = await c.waitFor(1966, 3000);
  t('1967 后推 1966 slot2 unLock=1 且 baoshi.id 空', !!push67 && num(slotOf(infoOf(push67), '2')?.unLock) === 1 && String(slotOf(infoOf(push67), '2')?.baoshi?.id ?? 'x') === '', JSON.stringify(push67 && slotOf(infoOf(push67), '2')));

  /* ---------- ⑩ 1972 部位激活 + 1970/1971 部位洗练 ---------- */
  c.clear();
  await c.send(1972, { strValue: '2', intValue: 0 }, 0);
  const f72 = await c.waitFor(1972, 3000);
  t('1972 部位激活 code=0 realId=1', !!f72 && f72.code === 0 && String(infoOf(f72).realId) === '1', JSON.stringify(f72 && f72.d));
  t('1972 回单条部位词条', (infoOf(f72).chaCaoAttr ?? []).length === 1, JSON.stringify(infoOf(f72)));
  const push72 = await c.waitFor(1966, 3000);
  t('1972 后推 1966 部位 2 有词条', !!push72 && (partOf(infoOf(push72), '2')?.chaCaoAttr ?? []).length === 1, JSON.stringify(push72 && partOf(infoOf(push72), '2')));

  c.clear();
  await c.send(1970, { strValue: '2', intValue: 0, intValue2: 2 }, 0);
  const f70 = await c.waitFor(1970, 3000);
  t('1970 部位洗练 code=0 realId=1', !!f70 && f70.code === 0 && String(infoOf(f70).realId) === '1', JSON.stringify(f70 && f70.d));
  t('1970 回预览词条 + exp>=1', (infoOf(f70).chaCaoAttr ?? []).length === 1 && num(infoOf(f70).chaCaoLvExp?.it2) >= 1, JSON.stringify(infoOf(f70)));
  t('1970 扣部位材料 I0030108', c.frames(10).length >= 1 || c.frames(15).length >= 1, 'n10=' + c.frames(10).length + ' n15=' + c.frames(15).length);

  const previewAttr = (infoOf(f70).chaCaoAttr ?? [])[0] ?? {};
  c.clear();
  await c.send(1971, { strValue: '2', intValue: 0 }, 0);
  const f71 = await c.waitFor(1971, 3000);
  t('1971 保存部位洗练 code=0 且词条与预览一致', !!f71 && f71.code === 0 && String((infoOf(f71).chaCaoAttr ?? [])[0]?.strValue) === String(previewAttr.strValue) && String((infoOf(f71).chaCaoAttr ?? [])[0]?.strValue2) === String(previewAttr.strValue2), JSON.stringify(f71 && f71.d));
  const push71 = await c.waitFor(1966, 3000);
  t('1971 后推 1966 部位 2 词条已保存', !!push71 && String((partOf(infoOf(push71), '2')?.chaCaoAttr ?? [])[0]?.strValue) === String(previewAttr.strValue), JSON.stringify(push71 && partOf(infoOf(push71), '2')));

  /* ---------- ⑪ 1973 等级门槛（test1 lv52 < 60） ---------- */
  const lv = num(ME.lv);
  c.clear();
  await c.send(1973, { str: '3000' }, 0);
  const f73 = await c.waitFor(1973, 2500);
  if (lv < 60) {
    t('1973 lv' + lv + ' 未达 60 被拒 code=-1', !!f73 && f73.code === -1, 'code=' + (f73 && f73.code));
    t('1973 被拒后不推 1977', c.pushes(1977).length === 0, 'n=' + c.pushes(1977).length);
    ack = await gm('bsUnlock,3000');
    t('GM bsUnlock,3000 code=0', !!ack && ack.code === 0, 'code=' + (ack && ack.code));
  } else {
    t('1973 lv' + lv + ' 解锁成功 code=0', !!f73 && f73.code === 0, 'code=' + (f73 && f73.code));
  }

  /* ---------- ⑫ 1977 面板 + 1974 升级 ---------- */
  c.clear();
  await c.send(1977, null, 0);
  const f77a = await c.waitFor(1977, 3000);
  const duoPanel = infoOf(f77a);
  t('1977 code=0 且 4 颗多彩宝石', !!f77a && f77a.code === 0 && (duoPanel.duoCaiBaoShi ?? []).length === 4, 'n=' + (duoPanel.duoCaiBaoShi ?? []).length);
  t('1977 3000 已解锁 lv0 无词条', num(duOf(duoPanel, '3000')?.unlock) === 1 && num(duOf(duoPanel, '3000')?.lv) === 0 && (duOf(duoPanel, '3000')?.attr ?? []).length === 0, JSON.stringify(duOf(duoPanel, '3000')));
  t('1977 3001 未解锁', num(duOf(duoPanel, '3001')?.unlock) === 0, JSON.stringify(duOf(duoPanel, '3001')));

  c.clear();
  await c.send(1974, { strValue: '3000', intValue: 0 }, 0);
  const f74 = await c.waitFor(1974, 3000);
  t('1974 升级 code=0 且 lv=1', !!f74 && f74.code === 0 && num(infoOf(f74).lv) === 1, JSON.stringify(f74 && f74.d));
  t('1974 升级后带 4 条多彩词条', (infoOf(f74).attr ?? []).length === 4, JSON.stringify(infoOf(f74).attr));
  const push74 = await c.waitFor(1977, 3000);
  t('1974 后推 1977 且 3000 lv=1', !!push74 && num(duOf(infoOf(push74), '3000')?.lv) === 1, JSON.stringify(push74 && duOf(infoOf(push74), '3000')));
  t('1974 扣多彩材料 I0000001', c.frames(10).length >= 1 || c.frames(15).length >= 1, 'n10=' + c.frames(10).length + ' n15=' + c.frames(15).length);

  /* ---------- ⑬ 1975 改造预览（不推 1977） ---------- */
  c.clear();
  await c.send(1975, { strValue: '3000', intValue: -1 }, 0);
  const f75 = await c.waitFor(1975, 3000);
  t('1975 改造预览 code=0 lv=1 4 条 tempAttr', !!f75 && f75.code === 0 && num(infoOf(f75).lv) === 1 && (infoOf(f75).tempAttr ?? []).length === 4, JSON.stringify(f75 && f75.d));
  t('1975 后不推 1977（避免冲掉客户端预览）', c.pushes(1977).length === 0, 'n=' + c.pushes(1977).length);
  const tempAttr = (infoOf(f75).tempAttr ?? []).map((a) => num(a.it1) + ':' + num(a.it2));
  t('1975 tempAttr 条目 it1 在 0..4、it2 非负', (infoOf(f75).tempAttr ?? []).every((a) => num(a.it1) >= 0 && num(a.it1) <= 4 && num(a.it2) >= 0), JSON.stringify(tempAttr));

  /* ---------- ⑭ 1976 改造保存 ---------- */
  c.clear();
  await c.send(1976, { str: '3000' }, 0);
  const f76 = await c.waitFor(1976, 3000);
  t('1976 保存改造 code=0 且 tempAttr 清空', !!f76 && f76.code === 0 && (infoOf(f76).tempAttr ?? []).length === 0, JSON.stringify(f76 && f76.d));
  t('1976 保存后 attr 与预览一致', (infoOf(f76).attr ?? []).map((a) => num(a.it1) + ':' + num(a.it2)).join(',') === tempAttr.join(','), JSON.stringify(infoOf(f76).attr) + ' vs ' + JSON.stringify(tempAttr));
  const push76 = await c.waitFor(1977, 3000);
  t('1976 后推 1977 且 attr 已更新', !!push76 && (duOf(infoOf(push76), '3000')?.attr ?? []).length === 4, JSON.stringify(push76 && duOf(infoOf(push76), '3000')));

  /* ---------- ⑮ 1969 礼盒空 ack ---------- */
  c.clear();
  await c.send(1969, null, 0);
  const f69 = await c.waitFor(1969, 2000);
  t('1969 礼盒回空 ack code=0', !!f69 && f69.code === 0 && f69.d === null, 'code=' + (f69 && f69.code) + ' bytes=' + (f69 && f69.bytes));
} else {
  /* ---------- OLD：全族只 ack ---------- */
  const cases = [
    [1961, { strs: ['2'] }], [1962, { str1: '2', str2: '2001' }], [1963, { str: '2001' }],
    [1964, { str1: '2', str2: '2001' }], [1965, { strValue: '2', intValue: 0 }], [1966, null],
    [1967, { str: '2' }], [1968, { strValue: '2', intValue: 1 }], [1969, null],
    [1970, { strValue: '2', intValue: 0, intValue2: 2 }], [1971, { strValue: '2', intValue: 0 }],
    [1972, { strValue: '2', intValue: 0 }], [1973, { str: '3000' }], [1974, { strValue: '3000', intValue: 0 }],
    [1975, { strValue: '3000', intValue: -1 }], [1976, { str: '3000' }], [1977, null],
  ];
  for (const [id, body] of cases) {
    c.clear();
    await c.send(id, body, 0);
    const f = await c.waitFor(id, 2500);
    t('OLD ' + id + ' 空 ack code=0 bytes=14', !!f && f.code === 0 && f.bytes === 14 && f.d === null, 'code=' + (f && f.code) + ' bytes=' + (f && f.bytes));
  }
  t('OLD 侧 1966/1977 零推送', c.pushes(1966).length === 0 && c.pushes(1977).length === 0, 'n66=' + c.pushes(1966).length + ' n77=' + c.pushes(1977).length);
}

c.close();
console.log('BAOSHI_E2E ' + TABLE + (fail ? ' FAIL' : ' OK') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail ? 1 : 0);
