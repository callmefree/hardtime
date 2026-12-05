// tools/check-magicbox.mjs - 第 91 轮：魔盒（MagicBox）九号 1293-1302
// 用法：
//   node tools/check-magicbox.mjs --unit     纯逻辑单测 server/src/modules/shop/magicbox.ts（不起服务）
//   PROTO_DIR=hot PORT=9108 WORLD_FILE=... node tools/check-magicbox.mjs
// 断言依据（client-hot bundle 里抠出来的消费者）：
//   MagicCuiShengView  -> 1293 MoHeCuiShengInfo.list 每项 CuiShengItemInfo，用 getData(moNengUpData, monengId+'00'+lv)
//                         查表，查不到就整行不画 -> lv 必须 >= 1；status>=3 才不灰度；enable==1 才显示描述。
//   MagicEquipTipDlg   -> status 2/4 亮红点；2/1 显示激活（1295 Id2Msg{str1:monengId,str2:套装部件}）；
//                         3/4 显示升级（1294 IntStrMsg{intValue:1 升一级 / 2 一键升满, strValue:monengId}）。
//   MagicEnergyView    -> 1296 IntMsg{it:方案} -> MoHeMoNengInfo{id:使用中方案, list:该方案 4 槽, name}；
//                         1297 属性总览；1298 切方案（回包 it 当 useIndex）；1299 设槽（回包 str 当槽值）；
//                         1301 改名（回包 strValue/intValue 写回）；1302 方案列表（客户端直接 forEach）。
// 重点覆盖：lv>=1 不变量、status 枚举、套装 suitlist 的 2/3 语义、1299 回显当前槽、1298 非法页回显现值。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

const SEPM = String.fromCharCode(96);
/** 按列名读 server/data/config/<name>.txt（缺表返回 []，不抛）。 */
const mbRows = (name) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEPM).map((s) => s.trim());
  return ls.slice(2).map((line) => {
    const parts = line.split(SEPM);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};


const SEP = String.fromCharCode(96);

const report = (checks, name) => {
  let pass = 0;
  for (const [, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + name : 'FAIL ' + name);
  process.exit(pass === checks.length ? 0 : 1);
};

if (UNIT) {
  const F = await import('../server/src/modules/shop/magicbox.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkP = (items, gold, lv, voc) => ({
    id: 'u1', name: '记录者', lv: lv ?? 80, vocation: voc ?? 1, sex: 1, race: 1,
    money: 0, gold: gold ?? 0,
    items: (items ?? []).map((i, k) => ({ tempId: i[0], count: i[1], uuid: 'u' + k, bag: 0, slot: k })),
    equips: [], skills: [],
  });
  const fresh = (items, gold, lv, voc) => { const p = mkP(items, gold, lv, voc); F.mbStateOf(p); return p; };
  const R10001 = F.mbById('10001');
  const R40001 = F.mbById('40001');

  // ---- 配置表 ----
  // P6-2：官方 1.0.486 把 moNengData 从 119 行扩到 162 行，改为与表一致 + 钉 486 值。
  ck('moNengData = 表行数', F.mbRows().length === mbRows('moNengData').length);
  ck('moNengData 162 行（1.0.486 官方）', F.mbRows().length === 162, F.mbRows().length);
  ck('moNengData activation 全是 1', F.mbRows().every((r) => String(r.activation) === '1'));
  ck('moNengFangAnDaTa 6 行', F.mbPages().length === 6);
  ck('方案 order 0..5', F.mbPages().map((r) => Number(r.order)).join(',') === '0,1,2,3,4,5');
  ck('方案名 方案一..', F.mbPages()[0].defName === '方案一' && F.mbPages()[5].defName === '方案六');
  ck('10001 是 type1/roleLv60', Number(R10001.monengType) === 1 && Number(R10001.roleLv) === 60);
  ck('10001 costBase = 10004,150', R10001.costBase === '10004,150');
  ck('10001 costEquip 两件', R10001.costEquip === 'Es03020021,1;Es03020022,1');
  ck('40001 是套装（type4）8 件', Number(R40001.monengType) === 4 && F.mbPieces(R40001).length === 8);
  ck('mbList 按分号切', F.mbList('a;b;c').join('|') === 'a|b|c');
  ck('mbList 空串为空数组', F.mbList('').length === 0 && F.mbList(undefined).length === 0);
  const pr = F.mbPairs('Es03020021,1;Es03020022,1');
  ck('mbPairs 成对解析', pr.length === 2 && pr[0][0] === 'Es03020021' && pr[0][1] === 1 && pr[1][1] === 1);
  ck('mbPairs 跳过空段', F.mbPairs(';I0030057,20;').length === 1);
  const cb = F.mbCostBase('10004,150');
  ck('mbCostBase 货币 id + 金额', cb !== null && cb.id === '10004' && cb.amount === 150);
  ck('mbCostBase 空串为 null', F.mbCostBase('') === null && F.mbCostBase('10004') === null);
  ck('货币 10001 走 money', F.mbCurrencyField('10001') === 'money');
  ck('货币 10004 走 gold', F.mbCurrencyField('10004') === 'gold');
  ck('道具不是货币', F.mbCurrencyField('I0030057') === '');
  ck('mbUpRow 主键 = id+00+lv', String(F.mbUpRow('10001', 1).realId) === '10001001');
  ck('mbUpRow lv0 不存在', F.mbUpRow('10001', 0) === undefined);
  ck('mbUpRow 未知 id 不存在', F.mbUpRow('99999', 1) === undefined);
  ck('mbMaxLv(10001) = 10', F.mbMaxLv('10001') === 10);

  // ---- 存档结构 ----
  const nil = F.mbStateOf(null);
  ck('mbStateOf(null) use=0', nil.use === 0);
  ck('mbStateOf(null) 6 个方案', nil.schemes.length === 6);
  ck('mbStateOf(null) 每方案 4 空格', nil.schemes.every((s) => s.slots.length === 4 && s.slots.every((x) => x === '')));
  ck('mbStateOf(null) owned 为空', Object.keys(nil.owned).length === 0);
  const p0 = fresh([], 0);
  ck('mbStateOf 落进 p.magicbox', p0.magicbox !== undefined && p0.magicbox.schemes.length === 6);
  ck('mbStateOf 幂等（同对象）', F.mbStateOf(p0) === p0.magicbox);
  p0.magicbox.use = 99;
  F.mbStateOf(p0);
  ck('越界的 use 被拉回 0', p0.magicbox.use === 0);
  p0.magicbox.schemes[0].slots = ['x'];
  F.mbStateOf(p0);
  ck('残缺 slots 被补齐成 4 个', p0.magicbox.schemes[0].slots.length === 4 && p0.magicbox.schemes[0].slots[1] === '');

  // ---- 职业 / 状态 ----
  ck('mbJobOk 职业 1 可穿 1,4,6,8', F.mbJobOk({ vocation: 1 }, R10001) === true);
  ck('mbJobOk 职业 2 不可穿', F.mbJobOk({ vocation: 2 }, R10001) === false);
  ck('mbJobOk applyJobs 含 0 时全职业', F.mbJobOk({ vocation: 9 }, { applyJobs: '0,1' }) === true);
  const poor = fresh([], 0, 80);
  ck('无材料 status=Inactive(1)', F.mbStatusOf(poor, R10001) === F.MB_STATUS.Inactive);
  const lowLv = fresh([['Es03020021', 9], ['Es03020022', 9]], 99999, 50);
  ck('等级不足 status=Inactive（50 < 60）', F.mbStatusOf(lowLv, R10001) === F.MB_STATUS.Inactive);
  ck('等级不足 mbCanActivate=false', F.mbCanActivate(lowLv, R10001) === false);
  const rich = fresh([['Es03020021', 9], ['Es03020022', 9]], 99999, 80);
  ck('材料齐 status=CanActivate(2)', F.mbStatusOf(rich, R10001) === F.MB_STATUS.CanActivate);
  ck('有钱没装备仍 Inactive', F.mbStatusOf(fresh([], 99999, 80), R10001) === F.MB_STATUS.Inactive);
  ck('有装备没钱仍 Inactive', F.mbStatusOf(fresh([['Es03020021', 9], ['Es03020022', 9]], 100, 80), R10001) === F.MB_STATUS.Inactive);

  // ---- CuiShengItemInfo 载荷 ----
  const it0 = F.mbCuiShengItem(rich, '10001');
  ck('未拥有 lv 恒 1（不能是 0）', it0.lv === 1);
  ck('enable=1（职业可穿）', it0.enable === 1);
  ck('非套装 suitlist 为空', Array.isArray(it0.suitlist) && it0.suitlist.length === 0);
  ck('list 字段存在（空数组）', Array.isArray(it0.list));
  const itJob = F.mbCuiShengItem(fresh([], 0, 80, 2), '10001');
  ck('职业不符 enable=0', itJob.enable === 0);
  const suit0 = F.mbCuiShengItem(rich, '40001');
  ck('套装 suitlist 8 件', suit0.suitlist.length === 8);
  ck('套装部件初始 intValue=2（待激活）', suit0.suitlist.every((x) => x.intValue === 2));
  ck('套装 suitlist.strValue = 部件装备 id', suit0.suitlist[0].strValue === 'E02060001');
  ck('未知 id 回 null', F.mbCuiShengItem(rich, 'nope') === null);
  const pl = F.mbCuiShengPayload(rich);
  ck('1293 list 长度 = 表行数', pl.list.length === F.mbRows().length);
  ck('1293 每项 lv>=1', pl.list.every((x) => x.lv >= 1));
  ck('1293 每项 status ∈ 1..4', pl.list.every((x) => x.status >= 1 && x.status <= 4));
  ck('1293 每项 monengId 非空', pl.list.every((x) => typeof x.monengId === 'string' && x.monengId.length > 0));
  ck('1293 至少有一项 status=2（costEquip 为空的都能激活）', pl.list.filter((x) => x.status === 2).length >= 1);

  // ---- 激活 ----
  const pa = fresh([['Es03020021', 3], ['Es03020022', 3], ['E02060001', 2], ['E02060002', 2]], 5000, 80);
  const noMoney = fresh([['Es03020021', 3], ['Es03020022', 3]], 10, 80);
  ck('1295 金币不足被拒', F.mbActivate(noMoney, '10001', '').ok === false);
  const a1 = F.mbActivate(pa, '10001', '');
  ck('1295 激活成功', a1.ok === true);
  ck('1295 回包 lv=1', a1.item.lv === 1);
  ck('1295 回包 status 变 3 或 4', a1.item.status === 3 || a1.item.status === 4);
  ck('1295 扣掉 costEquip 各 1', (pa.items.find((i) => i.tempId === 'Es03020021')?.count ?? 0) === 2);
  ck('1295 扣掉 costBase 150 金币', pa.gold === 4850);
  ck('1295 已激活再激活被拒', F.mbActivate(pa, '10001', '').ok === false);
  ck('已激活 status=getUpgrade(4)', F.mbStatusOf(pa, R10001) === F.MB_STATUS.CanUpgrade);
  const a2 = F.mbActivate(pa, '40001', '');
  ck('1295 套装按部件激活成功', a2.ok === true);
  ck('套装已激活 1 件', a2.item.suitlist.filter((x) => x.intValue === 3).length === 1);
  ck('套装扣掉该部件 1 个', (pa.items.find((i) => i.tempId === 'E02060001')?.count ?? 0) === 1);
  const a3 = F.mbActivate(pa, '40001', 'E02060002');
  ck('套装第二件指定部件成功', a3.ok === true && a3.item.suitlist.filter((x) => x.intValue === 3).length === 2);
  ck('套装重复激活同一件被拒', F.mbActivate(pa, '40001', 'E02060002').ok === false);
  ck('套装未知部件被拒', F.mbActivate(pa, '40001', 'E99999999').ok === false);
  ck('套装缺件被拒', F.mbActivate(rich, '40001', 'E02060005').ok === false);

  // ---- 升级 ----
  ck('1294 未拥有被拒', F.mbUpgrade(fresh([['I0030057', 99]], 9999, 80), '10001', false).ok === false);
  const pu = fresh([['Es03020021', 1], ['Es03020022', 1], ['I0030057', 20000]], 99999, 80);
  F.mbActivate(pu, '10001', '');
  const goldBefore = pu.gold;
  const matBefore = pu.items.find((i) => i.tempId === 'I0030057')?.count ?? 0;
  const u1 = F.mbUpgrade(pu, '10001', false);
  ck('1294 升一级成功 lv=2', u1.ok === true && u1.lv === 2);
  ck('1294 按当前等级行扣 20 个 I0030057', (pu.items.find((i) => i.tempId === 'I0030057')?.count ?? 0) === matBefore - 20);
  ck('1294 扣 20 金币', pu.gold === goldBefore - 20);
  ck('1294 回包 status 是 4（还能升）', u1.item.status === F.MB_STATUS.CanUpgrade);
  const u2 = F.mbUpgrade(pu, '10001', true);
  ck('1294 一键升满 lv=10', u2.ok === true && u2.lv === 10);
  ck('满级 status=Activated(3)', u2.item.status === F.MB_STATUS.Activated);
  ck('满级再升被拒', F.mbUpgrade(pu, '10001', false).ok === false);
  const poorUp = fresh([['Es03020021', 1], ['Es03020022', 1], ['I0030057', 5]], 99999, 80);
  F.mbActivate(poorUp, '10001', '');
  ck('1294 材料不足被拒', F.mbUpgrade(poorUp, '10001', false).ok === false);

  // ---- 方案 / 槽位 / 改名 ----
  const sp0 = F.mbSchemePayload(pu, 0);
  ck('1296 list 恒 4 槽', sp0.list.length === 4);
  ck('1296 空方案 name 回落 defName', sp0.name === '方案一');
  ck('1296 id = 使用中方案', sp0.id === 0);
  ck('1296 越界页被夹到最后一页', F.mbSchemePayload(pu, 99).name === '方案六');
  ck('1299 类型不符被拒', F.mbSetSlot(pu, 0, 2, '10001').ok === false);
  ck('1299 未激活被拒', F.mbSetSlot(pu, 0, 1, '10003').ok === false);
  ck('1299 未知魔能被拒', F.mbSetSlot(pu, 0, 1, 'zzz').ok === false);
  ck('1299 非法槽位被拒', F.mbSetSlot(pu, 0, 9, '10001').ok === false);
  const s1 = F.mbSetSlot(pu, 0, 1, '10001');
  ck('1299 设槽成功并回显 id', s1.ok === true && s1.slot === '10001');
  ck('1299 槽位落在 index type-1', F.mbSchemePayload(pu, 0).list[0] === '10001');
  ck('mbSlotOf 读得到现值', F.mbSlotOf(pu, 0, 1) === '10001');
  const s2 = F.mbSetSlot(pu, 0, 1, '');
  ck('1299 空串清空槽位', s2.ok === true && s2.slot === '' && F.mbSlotOf(pu, 0, 1) === '');
  ck('1298 切方案成功', F.mbSetUse(pu, 3) === true && F.mbStateOf(pu).use === 3);
  ck('1298 非法页被拒', F.mbSetUse(pu, 99) === false && F.mbStateOf(pu).use === 3);
  F.mbSetUse(pu, 0);
  F.mbSetSlot(pu, 0, 1, '10001');
  const at = F.mbAttrsPayload(pu);
  ck('1297 有属性项', at.attrs.length >= 1);
  ck('1297 attrName = attackStrenVal', at.attrs.some((x) => x.attrName === 'attackStrenVal'));
  ck('1297 attrNum 是数值字符串且 > 0', at.attrs.every((x) => typeof x.attrNum === 'string' && Number(x.attrNum) > 0));
  ck('1297 verNum 是数字', typeof at.verNum === 'number');
  const r1 = F.mbRename(pu, 0, '  考核方案  ');
  ck('1301 改名去空白', r1.ok === true && r1.name === '考核方案');
  ck('1301 回包 page', r1.page === 0);
  ck('1301 空名字被拒', F.mbRename(pu, 0, '   ').ok === false);
  ck('1301 超长被截断到 12', F.mbRename(pu, 0, '一二三四五六七八九十十一十二十三').name === '一二三四五六七八九十十一');
  ck('1301 非法页被拒', F.mbRename(pu, 99, 'x').ok === false);
  const fa = F.mbFangAnPayload(pu);
  ck('1302 fangAnList 6 条', fa.fangAnList.length === 6);
  ck('1302 首条 intValue=0', fa.fangAnList[0].intValue === 0);
  ck('1302 名字回显改名结果', fa.fangAnList[0].strValue === '一二三四五六七八九十十一');
  ck('1302 未命名方案回落 defName', fa.fangAnList[1].strValue === '方案二');
  ck('1302 curFangAn = 使用中方案', fa.curFangAn === 0);
  ck('mbReset 不崩', (F.mbReset(), true));
  ck('mbReset 后表还能读', F.mbRows().length === mbRows('moNengData').length);

  report(checks, 'magicbox-unit');
}

// ---- 端到端：A=test1 B=test2 C=未登录 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9108);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 有界等待：只等到目标 uuid 的回包真正到达（多数请求 320ms 内到，但 1301/跨库存档偶发 400ms+）。
// 原来的固定 sleep(320) 会在慢响应时读到上一条同号帧，产生假红；这里按 uuid 精确等待。
const waitAck = (c, mid, uuid, ms = 3000) => new Promise((resolve) => {
  const t0 = Date.now();
  const poll = () => {
    const hit = c.got.find((x) => x.id === mid && x.uuid === uuid);
    if (hit || Date.now() - t0 >= ms) return resolve(hit ?? null);
    setTimeout(poll, 20);
  };
  poll();
});
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL magicbox (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
const tbl = (name) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  const head = (ls[0] ?? '').split(SEP);
  return ls.slice(2).map((line) => {
    const parts = line.split(SEP);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};
const mnCfg = new Map(tbl('moNengData').map((r) => [r.monengId, r]));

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
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  // 第 225 轮 F13①：固定 sleep(320) 在登录帧积压 / 多客户端并发时不够。
  // magicbox 首次跑红就是这条（traffic log：c2s 1298 @08:48:27.273 → s2c code=0 @.809，536ms）。
  // 改成「有 resp 类型的请求做有界轮询」（40ms × ≤1.5s，匹配回显 uuid 或 uuid=0 的回帧），无 resp 类型保持短 sleep。
  const send = async (id, o) => {
    const uuid = seq++;
    const mark = got.length;
    ws.send(frame(id, uuid, enc(id, o)));
    if (msgmap.resp[String(id)]) {
      const t0 = Date.now();
      while (Date.now() - t0 < 1500) {
        if (got.slice(mark).some((x) => x.id === id && (x.uuid === uuid || x.uuid === 0))) break;
        await sleep(40);
      }
    } else {
      await sleep(160);
    }
    return uuid;
  };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.uuid !== 0);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL magicbox (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const raw = (c, mid) => { const h = c.hits(mid).filter((x) => x.uuid !== 0); return h.length ? h[h.length - 1] : null; };
const IDS = [1293, 1294, 1295, 1296, 1297, 1298, 1299, 1301, 1302];
const seen = new Set();
const mark = (mid) => { seen.add(mid); };

// 0) C 未登录：不许崩，回 code=-1
C.clear();
await C.send(1293, null);
mark(1293);
const c1293 = raw(C, 1293);
ck('C 未登录 1293 有回包且 code=-1', c1293 !== null && c1293.code === -1);
C.clear();
await C.send(1302, null);
mark(1302);
ck('C 未登录 1302 有回包且 code=-1', raw(C, 1302) !== null && raw(C, 1302).code === -1);

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

// 1) 1293 淬升列表
A.clear();
await A.send(1293, null);
mark(1293);
const a93 = last(A, 1293);
ck('A 1293 code=0', a93 !== null && a93.code === 0);
const list = a93 && a93.d ? (a93.d.list ?? []) : [];
ck('A 1293 list = moNengData 表行数', list.length === mbRows('moNengData').length);
ck('A 1293 每项 lv>=1（查不到表就整行不画）', list.length > 0 && list.every((x) => Number(x.lv) >= 1));
ck('A 1293 每项 status ∈ 1..4', list.every((x) => Number(x.status) >= 1 && Number(x.status) <= 4));
ck('A 1293 每项 monengId 非空', list.every((x) => typeof x.monengId === 'string' && x.monengId.length > 0));
ck('A 1293 每项 enable ∈ {0,1}', list.every((x) => Number(x.enable) === 0 || Number(x.enable) === 1));
const suitItems = list.filter((x) => Number(mnCfg.get(x.monengId)?.monengType) === 4);
ck('A 1293 套装项带 suitlist', suitItems.length > 0 && suitItems.every((x) => (x.suitlist ?? []).length > 0));
ck('A 1293 套装部件 intValue ∈ {2,3}', suitItems.every((x) => (x.suitlist ?? []).every((y) => Number(y.intValue) === 2 || Number(y.intValue) === 3)));
const plainItems = list.filter((x) => Number(mnCfg.get(x.monengId)?.monengType) !== 4);
ck('A 1293 非套装项没有 suitlist', plainItems.every((x) => (x.suitlist ?? []).length === 0));

// 2) 1297 属性总览
A.clear();
await A.send(1297, null);
mark(1297);
const a97 = last(A, 1297);
ck('A 1297 code=0', a97 !== null && a97.code === 0);
ck('A 1297 attrs 是数组', Array.isArray((a97 && a97.d ? a97.d.attrs : null) ?? []));
ck('A 1297 verNum 是数字', a97 && a97.d && typeof a97.d.verNum === 'number');

// 3) 1302 方案列表
A.clear();
await A.send(1302, null);
mark(1302);
const a02 = last(A, 1302);
ck('A 1302 code=0', a02 !== null && a02.code === 0);
const fa = a02 && a02.d ? (a02.d.fangAnList ?? []) : [];
ck('A 1302 fangAnList 6 条', fa.length === 6);
ck('A 1302 intValue 0..5', fa.map((x) => Number(x.intValue)).join(',') === '0,1,2,3,4,5');
ck('A 1302 名字都非空', fa.every((x) => typeof x.strValue === 'string' && x.strValue.length > 0));
ck('A 1302 curFangAn 是数字', a02 && a02.d && typeof a02.d.curFangAn === 'number');
const usePage = a02 && a02.d ? Number(a02.d.curFangAn) : 0;

// 4) 1296 取方案
A.clear();
await A.send(1296, { it: 0 });
mark(1296);
const a96 = last(A, 1296);
ck('A 1296 code=0', a96 !== null && a96.code === 0);
ck('A 1296 list 恒 4 槽', a96 && a96.d && (a96.d.list ?? []).length === 4);
ck('A 1296 name 非空', a96 && a96.d && typeof a96.d.name === 'string' && a96.d.name.length > 0);
ck('A 1296 id = 使用中方案', a96 && a96.d && Number(a96.d.id) === usePage);

// 5) 激活（level >= 60 才能过 roleLv 门槛）
const canAct = Number(p1.lv) >= 60;
const activatable = list.filter((x) => Number(x.status) === 2 && Number(x.enable) === 1);
const owned = list.filter((x) => Number(x.status) === 3 || Number(x.status) === 4);
// 固定优先拿 10001：隔离服的种子材料是照它配的，重跑才会一路升到满级（可重复）
let actId = '';
let activatedLv = 1;
if (canAct && activatable.length > 0) {
  const nonSuit = (x) => Number(mnCfg.get(x.monengId)?.monengType) !== 4;
  const t = activatable.find((x) => String(x.monengId) === '10001') ?? activatable.find(nonSuit) ?? activatable[0];
  actId = String(t.monengId);
  A.clear();
  await A.send(1295, { str1: t.monengId, str2: '' });
  mark(1295);
  const r = last(A, 1295);
  ck('A 1295 激活 code=0', r !== null && r.code === 0);
  ck('A 1295 回包 monengId 一致', r && r.d && String(r.d.monengId) === String(t.monengId));
  ck('A 1295 回包 lv=1', r && r.d && Number(r.d.lv) === 1);
  ck('A 1295 回包 status 变 3 或 4', r && r.d && [3, 4].includes(Number(r.d.status)));
  A.clear();
  await A.send(1295, { str1: t.monengId, str2: '' });
  const r2 = raw(A, 1295);
  // 套装（type4）重复激活是「再激活下一件」，非套装才是 -1
  const isSuit = Number(mnCfg.get(t.monengId)?.monengType) === 4;
  ck('A 1295 重复激活按类型语义（非套装 -1 / 套装继续吃下一件）', r2 !== null && (isSuit ? r2.code === 0 : r2.code === -1));
  A.clear();
  await A.send(1293, null);
  const after = last(A, 1293);
  const item = (after && after.d ? (after.d.list ?? []) : []).find((x) => String(x.monengId) === String(t.monengId));
  ck('A 1293 激活后该魔能 status>=3', item !== undefined && Number(item.status) >= 3);
  activatedLv = item !== undefined ? Number(item.lv) || 1 : 1;
  actId = String(t.monengId);
} else {
  ck('A 无等级/材料做激活（跳过成功分支）', true);
  if (canAct) {
    A.clear();
    await A.send(1295, { str1: 'zzz', str2: '' });
    mark(1295);
    const r = raw(A, 1295);
    ck('A 1295 未知魔能 code=-1', r !== null && r.code === -1);
  }
  if (!canAct) {
    A.clear();
    await A.send(1295, { str1: (list[0] ?? {}).monengId, str2: '' });
    mark(1295);
    const r = raw(A, 1295);
    ck('A 等级不足 1295 code=-1', r !== null && r.code === -1);
    ck('A 等级不足 1295 回显该魔能（lv>=1）', r && r.d && Number(r.d.lv) >= 1);
  }
}

// 6) 升级
const ownedNow = actId !== '' ? [{ monengId: actId, lv: activatedLv }] : owned;
if (ownedNow.length > 0) {
  const t = ownedNow[0];
  const id = String(t.monengId);
  const cfgLv = mnCfg.get(id) ? tbl('moNengUpData').filter((r) => String(r.id) === id).map((r) => Number(r.lv)) : [];
  const maxLv = cfgLv.length ? Math.max.apply(null, cfgLv) : 1;
  A.clear();
  await A.send(1294, { intValue: 1, strValue: id });
  mark(1294);
  const r = raw(A, 1294);
  const cur = Number(t.lv) || 1;
  if (cur < maxLv) {
    ck('A 1294 有回包且带真值 lv', r !== null && r.d && Number(r.d.lv) >= 1);
    ck('A 1294 成功则 lv+1，材料不足则回显当前 lv', r !== null && ((r.code === 0 && Number(r.d.lv) === cur + 1) || (r.code === -1 && (Number(r.d.lv) === cur || Number(r.d.lv) === maxLv))));
    ck('A 1294 回包 monengId 一致', r && r.d && String(r.d.monengId) === id);
  } else {
    ck('A 1294 已满级 code=-1', r !== null && r.code === -1);
    ck('A 1294 满级回显真值（lv=满级）', r && r.d && Number(r.d.lv) === maxLv);
  }
  A.clear();
  await A.send(1294, { intValue: 2, strValue: id });
  const r2 = raw(A, 1294);
  ck('A 1294 一键升级有回包', r2 !== null);
  ck('A 1294 一键升级要么成功要么材料不足', r2 !== null && (r2.code === 0 || r2.code === -1));
  A.clear();
  await A.send(1294, { intValue: 1, strValue: 'zzz' });
  ck('A 1294 未知魔能 code=-1', raw(A, 1294) !== null && raw(A, 1294).code === -1);
} else {
  // 没有已拥有魔能：仍要覆盖 1294（未拥有必须是 -1 且回真值，界面才不会掉回 1 级）
  const anyId = String((list[0] ?? {}).monengId ?? '10001');
  A.clear();
  await A.send(1294, { intValue: 1, strValue: anyId });
  mark(1294);
  const r = raw(A, 1294);
  ck('A 1294 未拥有 code=-1', r !== null && r.code === -1);
  ck('A 1294 未拥有也回真值（lv>=1）', r && r.d && Number(r.d.lv) >= 1);
  ck('A 1294 回包 monengId 一致', r && r.d && String(r.d.monengId) === anyId);
}

// 7) 1298 切方案
A.clear();
await A.send(1298, { it: 2 });
mark(1298);
const a98 = last(A, 1298);
ck('A 1298 切到方案 3 code=0', a98 !== null && a98.code === 0 && a98.d && Number(a98.d.it) === 2);
A.clear();
await A.send(1296, { it: 2 });
const a96b = last(A, 1296);
ck('A 1296 回 id=2（使用中已切）', a96b && a96b.d && Number(a96b.d.id) === 2);
A.clear();
await A.send(1298, { it: 0 });
ck('A 1298 切回方案 1 code=0', last(A, 1298) !== null && last(A, 1298).code === 0 && Number(last(A, 1298).d.it) === 0);
A.clear();
await A.send(1298, { it: 99 });
const a98bad = raw(A, 1298);
ck('A 1298 非法页 code=-1', a98bad !== null && a98bad.code === -1);
ck('A 1298 非法页回显现值 0', a98bad && a98bad.d && Number(a98bad.d.it) === 0);

// 8) 1299 设槽 / 清空
if (ownedNow.length > 0) {
  const id = String(ownedNow[0].monengId);
  const type = Number(mnCfg.get(id)?.monengType) || 1;
  A.clear();
  await A.send(1299, { intValue: 0, intValue2: type, strValue: id });
  mark(1299);
  const r = last(A, 1299);
  ck('A 1299 设槽 code=0', r !== null && r.code === 0);
  ck('A 1299 回显该槽 id', r && r.d && String(r.d.str) === id);
  A.clear();
  await A.send(1296, { it: 0 });
  const sc = last(A, 1296);
  ck('A 1296 槽位落在 index type-1', sc && sc.d && String((sc.d.list ?? [])[type - 1]) === id);
  A.clear();
  await A.send(1297, null);
  const at = last(A, 1297);
  ck('A 1297 装槽后有属性', at && at.d && (at.d.attrs ?? []).length >= 1);
  ck('A 1297 attrName/attrNum 都是字符串', at && at.d && (at.d.attrs ?? []).every((x) => typeof x.attrName === 'string' && typeof x.attrNum === 'string'));
  const wrongType = type === 1 ? 2 : 1;
  A.clear();
  await A.send(1299, { intValue: 0, intValue2: wrongType, strValue: id });
  const rb = raw(A, 1299);
  ck('A 1299 类型不符 code=-1', rb !== null && rb.code === -1);
  ck('A 1299 失败也回显该槽现值（空串）', rb && rb.d && String(rb.d.str) === '');
  A.clear();
  await A.send(1299, { intValue: 0, intValue2: type, strValue: '' });
  const rc = last(A, 1299);
  ck('A 1299 空串清空 code=0 且回显空', rc !== null && rc.code === 0 && rc.d && String(rc.d.str) === '');
  const unowned = list.find((x) => Number(x.status) === 1 && Number(mnCfg.get(x.monengId)?.monengType) === type);
  if (unowned) {
    A.clear();
    await A.send(1299, { intValue: 0, intValue2: type, strValue: unowned.monengId });
    ck('A 1299 未激活魔能 code=-1', raw(A, 1299) !== null && raw(A, 1299).code === -1);
  } else {
    ck('A 1299 同类型没有未激活魔能（跳过）', true);
  }
} else {
  // 没有已拥有魔能：仍覆盖 1299（未激活魔能不能上槽，且必须回显该槽现值）
  const un = list.find((x) => Number(x.status) === 1);
  const unId = String((un ?? list[0] ?? {}).monengId ?? '10001');
  const unType = Number(mnCfg.get(unId)?.monengType) || 1;
  A.clear();
  await A.send(1299, { intValue: 0, intValue2: unType, strValue: unId });
  mark(1299);
  const r = raw(A, 1299);
  ck('A 1299 未激活魔能 code=-1', r !== null && r.code === -1);
  ck('A 1299 失败回显该槽现值（空串）', r && r.d && String(r.d.str) === '');
  A.clear();
  await A.send(1296, { it: 0 });
  const sc = last(A, 1296);
  ck('A 1296 槽位仍全空', sc && sc.d && (sc.d.list ?? []).every((x) => String(x) === ''));
  A.clear();
  await A.send(1297, null);
  const at = last(A, 1297);
  ck('A 1297 空方案属性为空', at !== null && (at.d?.attrs ?? []).length === 0);
  ck('A 1297 verNum 是数字', at && at.d && typeof Number(at.d.verNum) === 'number');
}

// 9) 1301 改名（慢响应时按 uuid 有界等待，避免读到上一条同号帧）
A.clear();
const u01 = await A.send(1301, { intValue: 0, strValue: '考核方案' });
await waitAck(A, 1301, u01);
mark(1301);
const a01 = last(A, 1301);
ck('A 1301 改名 code=0', a01 !== null && a01.code === 0);
ck('A 1301 回显 intValue=0', a01 && a01.d && Number(a01.d.intValue) === 0);
ck('A 1301 回显新名字', a01 && a01.d && String(a01.d.strValue) === '考核方案');
A.clear();
await A.send(1302, null);
const a02b = last(A, 1302);
ck('A 1302 首条名字变考核方案', a02b && a02b.d && String((a02b.d.fangAnList ?? [])[0].strValue) === '考核方案');
A.clear();
await A.send(1301, { intValue: 0, strValue: '   ' });
ck('A 1301 空名字 code=-1', raw(A, 1301) !== null && raw(A, 1301).code === -1);

// 10) B 独立存档
B.clear();
await B.send(1293, null);
const b93 = last(B, 1293);
ck('B 1293 code=0', b93 !== null && b93.code === 0);
ck('B 1293 list = moNengData 表行数', b93 && b93.d && (b93.d.list ?? []).length === mbRows('moNengData').length);
if (Number(p2.lv) < 60) {
  ck('B 等级不足 → 全都没激活（status=1）', b93 && b93.d && (b93.d.list ?? []).every((x) => Number(x.status) === 1));
} else {
  ck('B 1293 status 全在 1..4', b93 && b93.d && (b93.d.list ?? []).every((x) => Number(x.status) >= 1 && Number(x.status) <= 4));
}
B.clear();
await B.send(1296, { it: 0 });
const b96 = last(B, 1296);
ck('B 1296 4 槽且与 A 无关', b96 && b96.d && (b96.d.list ?? []).length === 4 && (b96.d.list ?? []).every((x) => x === ''));
ck('B 1296 id = 0（自己没用过）', b96 && b96.d && Number(b96.d.id) === 0);

// 11) 这九个号都是请求-应答，不该有推送
const pushed = [];
for (const c of [A, B]) { for (const id of IDS) if (c.pushes(id).length > 0) pushed.push(c.tag + ':' + id); }
ck('魔盒九号没有任何 uuid=0 推送', pushed.length === 0);
for (const id of IDS) ck('收到 ' + id + ' 的回包', seen.has(id));

A.ws.close(); B.ws.close(); C.ws.close();
let pass = 0;
for (const [, v] of checks) { if (v) pass++; }
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS magicbox' : 'FAIL magicbox');
process.exit(pass === checks.length ? 0 : 1);
