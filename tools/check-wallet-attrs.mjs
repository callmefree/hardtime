import { readHandlerTables, readServerSource } from './lib/server-src.mjs';
// 第 226 轮：货币推送口径探针（方案 A：一袋双键镜像）。
// 依据 /workspace/.tmp/r226/currency-push-audit.md：store 只有 money/gold 两袋，客户端却是四个独立字段
//   10001 钻石 / 10002 绑钻 / 10003 金币 / 10004 绑金。历史上「扣费别名」被复用到「显示键」，
//   导致把 p.gold 推到 10004、把 p.money 推到 10002 ⇒ HUD 半边不刷新。
// 方案 A：只改显示键的选择 —— attrsOf 补镜像键，推送点统一走 pushMoneyAll/pushGoldAll/pushWalletAll；
//   扣费别名（shop.ts purseOf / bsCurrencyOf / DONATE / hecheng / tuoguanex）一律不动，经济零变化。
// 用法：node tools/check-wallet-attrs.mjs（只做静态）；PORT=9130 时追加运行时断言（连该端口的 HOT 服）。
import { readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
let pass = 0;
const fails = [];
const ck = (name, ok, extra = '') => { if (ok) pass++; else fails.push(name); console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); };

const idx = readServerSource();
const progress = read('server/src/core/progress.ts');

/** 取从 start 起、括号配平的一段源码（用于整体检查一次 pushAttrs 调用的实参）。 */
function callAt(src, start) {
  const open = src.indexOf('(', start);
  let depth = 0;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === '(') depth += 1;
    else if (src[i] === ')') { depth -= 1; if (depth === 0) return src.slice(start, i + 1); }
  }
  return src.slice(start, start + 400);
}
const attrCalls = [];
for (let i = idx.indexOf('pushAttrs('); i >= 0; i = idx.indexOf('pushAttrs(', i + 1)) attrCalls.push(callAt(idx, i));

// ---------- 静态 1：同一帧里不许出现「只有 10004 没有 10003」（反之亦然） ----------
const lone = attrCalls.filter((c) => {
  const has3 = /key: 10003/.test(c); const has4 = /key: 10004/.test(c);
  return has3 !== has4;
});
ck('静态：pushAttrs 帧里 10003/10004 必须成对出现', lone.length === 0, 'lone=' + lone.length + ' ' + (lone[0] ?? '').slice(0, 90));
const loneM = attrCalls.filter((c) => {
  const has1 = /key: 10001/.test(c); const has2 = /key: 10002/.test(c);
  return has1 !== has2;
});
ck('静态：pushAttrs 帧里 10001/10002 必须成对出现', loneM.length === 0, 'lone=' + loneM.length + ' ' + (loneM[0] ?? '').slice(0, 90));

// ---------- 静态 2：键与取值来源不得错配（String(value) 是 bsPushMoney 的值路由，键成对、允许） ----------
const pairs = [...idx.matchAll(/key:\s*(1000[1-4]),\s*value:\s*([^,\n}]+)/g)].map((m) => ({ key: m[1], val: m[2].trim() }));
ck('静态：能解析到货币推送点', pairs.length >= 20, 'pairs=' + pairs.length);
const badGold = pairs.filter((x) => x.key === '10004' && !/gold|value/i.test(x.val));
ck('静态：10004 的取值来自 gold（或值路由）', badGold.length === 0, JSON.stringify(badGold.slice(0, 3)));
const badMoney = pairs.filter((x) => x.key === '10002' && !/money|value/i.test(x.val));
ck('静态：10002 的取值来自 money（或值路由）', badMoney.length === 0, JSON.stringify(badMoney.slice(0, 3)));
ck('静态：没有 10004←p.money 交叉配错', !/key: 10004, value: String\([^)]*money/.test(idx));
ck('静态：没有 10002←p.gold 交叉配错', !/key: 10002, value: String\([^)]*gold/.test(idx));

// ---------- 静态 3：四键出现次数对称（镜像口径的最稳指纹） ----------
// Stage 0：只在 handler 表文件（index + modules）里数，避免把 progress.ts / store.ts 里的
// 同名字面量算进来（原口径就是只看 index.ts 的 handler 接线）。
const handlerSrc = readHandlerTables();
const countOf = (k) => [...handlerSrc.matchAll(new RegExp('key: ' + k, 'g'))].length;
const [c1, c2, c3, c4] = ['10001', '10002', '10003', '10004'].map(countOf);
ck('静态：10001 与 10002 出现次数相等', c1 === c2, c1 + ' vs ' + c2);
ck('静态：10003 与 10004 出现次数相等', c3 === c4, c3 + ' vs ' + c4);
ck('静态：四键都出现在源码里', c1 > 0 && c3 > 0, [c1, c2, c3, c4].join('/'));

// ---------- 静态 4：attrsOf 通道四键齐全且镜像 ----------
const aStart = progress.indexOf('export function attrsOf');
const aEnd = progress.indexOf('export function', aStart + 10);
const attrsBlock = progress.slice(aStart, aEnd > aStart ? aEnd : aStart + 4000);
for (const k of ['10001', '10002', '10003', '10004']) {
  ck('静态：progress.ts attrsOf 含货币键 ' + k, new RegExp('key: ' + k + '\\b').test(attrsBlock));
}
ck('静态：attrsOf 的 10002 用同一位 money 值', /10001[\s\S]{0,120}?10002[\s\S]{0,120}?extra\.money/.test(attrsBlock));
ck('静态：attrsOf 的 10004 用同一位 gold 值', /10003[\s\S]{0,120}?10004[\s\S]{0,120}?extra\.gold/.test(attrsBlock));

// ---------- 静态 5：三个统一入口存在且各自成对 ----------
// 取函数体：从 function 关键字到下一个行首 '}'（这三个入口都是单层实现，不能用 callAt——那只会取到形参表）
const helper = (name) => { const i = idx.indexOf('function ' + name); if (i < 0) return ''; const j = idx.indexOf('\n}', i); return idx.slice(i, j < 0 ? i + 700 : j + 2); };
ck('静态：pushMoneyAll 推 10001+10002', /10001[\s\S]{0,160}?10002/.test(helper('pushMoneyAll')));
ck('静态：pushGoldAll 推 10003+10004', /10003[\s\S]{0,160}?10004/.test(helper('pushGoldAll')));
ck('静态：pushWalletAll 推四键', /10001[\s\S]{0,300}?10004/.test(helper('pushWalletAll')));
ck('静态：调用点已统一（pushGoldAll ≥ 9）', (idx.match(/pushGoldAll\(/g) ?? []).length >= 10);
ck('静态：调用点已统一（pushMoneyAll ≥ 10）', (idx.match(/pushMoneyAll\(/g) ?? []).length >= 11);


// ---------- 静态 6：虚拟货币 id → 钱袋的映射口径（第 228 轮 wallet-push-gap 修完后的守卫） ----------
// 背景：store 只有 money/gold 两袋，但配置表里货币 id 有四个：10001/10002 → money，10003/10004 → gold。
// 历史上 732 签到只判 10003，10004（绑钻）落进 p.money（金币袋）——玩家领到的钱进错袋子且重登也改不回来。
const sliceBetween = (src, from, to) => { const a = src.indexOf(from); if (a < 0) return ''; const b = src.indexOf(to, a + from.length); return b < 0 ? src.slice(a) : src.slice(a, b); };
const signBlock = sliceBetween(idx, '  732: (d, ctx, uuid) => {', '  223: (_d, ctx, uuid) => {');
ck('静态：732 签到把 10004 归 gold（不再落进金币袋）', /'10003' \|\| tid === '10004'/.test(signBlock));
ck('静态：732 签到落库后有货币推送', signBlock.includes('pushWalletAll(ctx, p)'));
const signItemsBlock = sliceBetween(idx, 'function grantSignItems(', 'function pushQdInfo(');
ck('静态：grantSignItems 有货币推送（60+ 调用点共用）', signItemsBlock.includes('pushWalletAll(ctx, p)'));
ck('静态：grantSignItems 的 10004 归 gold', /tid === '10004'\).*p\.gold \+= n/.test(signItemsBlock));
const dropBlock = sliceBetween(idx, 'function grantDropRows(', 'function fubenIds(');
ck('静态：grantDropRows 认 10004 且归 gold', /tempId === '10003' \|\| tempId === '10004'/.test(dropBlock));
ck('静态：grantDropRows 改完钱袋会推送', dropBlock.includes('pushWalletAll(ctx, p)'));
// r309 官服掉落口径：钱不再杀怪即入账，而是作为 tId 10002 的地上掉落物（S2C_18）下发，
// 客户端 C2S_55 拾取时才入账并推 28 键货币包。静态断言随之改判「拾取路径补推货币」。
ck('静态：拾取钱后补推货币包（官服 15 帧 28 键，r309 起走 C2S_55→入账→pushCurrencyPack）', /gotMoney > 0\)[\s\S]{0,200}pushCurrencyPack\(ctx, p\);/.test(idx));
// r320 Stage 2 拍板 3：掉落改为 Free-for-All（先到先得），canPickup 由 0 → 1；
// owner 仍为空串（不设归属/保护期）。静态断言随语义更新，钱仍走地上实体 tId 10002。
ck('静态：杀怪掉落钱走地上实体 tId 10002（r320 canPickup=1 先到先得）', /tId: '10002'/.test(idx) && /canPickup: 1, owner: ''/.test(idx));
ck('静态：全仓不再有「else p.money += n」式兜底吞掉 10004', !/else p\.money \+= n;/.test(idx));

// ---------- 运行时（可选，连指定端口） ----------
const PORT = Number(process.env.PORT ?? 0);
if (!PORT) {
  console.log('');
  console.log('SKIP runtime (set PORT=9130 to enable)');
} else {
  const WebSocket = (await import('/workspace/hardtime/node_modules/ws/wrapper.mjs')).default;
  const protobuf = await import('/workspace/hardtime/node_modules/protobufjs/index.js');
  const root = protobuf.default.loadSync('/workspace/hardtime/proto/gamepb.proto');
  const msgmap = JSON.parse(read(process.env.PROTO_DIR === 'hot' ? 'proto/hot/msgmap.json' : 'proto/msgmap.json'));
  // 注意：proto 里的类型名按裸名解析（与 tools/check-partner.mjs 等现有探针一致），
  // 加 'gamepb.' 前缀会抛 no such type（包名不在 lookup 路径上）。
  const lookup = (name) => { try { return root.lookupType(name); } catch { return root.lookupType('gamepb.' + name); } };
  const bodyOf = (id, o) => {
    const name = msgmap.req?.[String(id)];
    if (!name) return Buffer.alloc(0);
    const typ = lookup(name);
    return Buffer.from(typ.encode(typ.fromObject(o ?? {})).finish());
  };
  const frame = (id, uuid, body) => {
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
    body.copy(b, 8); return b;
  };
  // 回包帧头 14 字节：id@6 / uuid@8 / code@10 / body@14（与 tools/check-partner.mjs 的实测格式一致）。
  // 发帧帧头 8 字节：len@0 / ver@2 / id@4 / uuid@6 / body@8。
  const dec = (buf) => {
    const id = buf.readUInt16LE(6); const uuid = buf.readUInt16LE(8); const code = buf.readInt32LE(10);
    const name = msgmap.resp?.[String(id)];
    let d = null;
    if (buf.length >= 14 && name) { try { const t = lookup(name); d = t.toObject(t.decode(buf.subarray(14)), { longs: Number, defaults: false }); } catch { d = null; } }
    return { id, uuid, code, d };
  };
  const worldFile = (process.env.WORLD ?? process.env.WORLD_FILE) ?? '/workspace/.tmp/r226/walletboot/world.json';
  const world = JSON.parse(readFileSync(worldFile, 'utf8'));
  const acc = process.env.WALLET_ACC ?? 'test1';
  const p = (world.players ?? []).filter((x) => x.accountId === acc || x.id === acc).sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0))[0];
  ck('运行时：存档里找到测试玩家', !!p, acc);
  const frames = [];
  const ws = new WebSocket('ws://127.0.0.1:' + PORT);
  let finResolve; const fin = new Promise((r) => (finResolve = r));
  // 登录序列与其它探针一致：C2S_1{accId} 登录账号 → C2S_3{str:roleId} 进角色
  ws.on('open', () => { ws.send(frame(1, 1, bodyOf(1, { accId: acc }))); ws.send(frame(3, 2, bodyOf(3, { str: p.id }))); });
  ws.on('message', (buf) => frames.push(dec(Buffer.from(buf))));
  const waitFor = async (pred, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = frames.find(pred); if (hit) return hit; await new Promise((r) => setTimeout(r, 40)); } return null; };
  ck('运行时：收到登录帧 S2C_3', !!(await waitFor((f) => f.id === 3)));
  const amap = {};
  // LoginPlayerRes 同时带 attrs 与 currencies：attrs 是属性增量（可能为空），currencies 是货币首屏。
  // 两者的 key 都是 net att id（10001/10002/10003/10004）。
  const absorb = (list) => { if (Array.isArray(list)) for (const a of list) if (a?.key) amap[String(a.key)] = a.value; };
  for (const f of frames) { absorb(f.d?.attrs); absorb(f.d?.currencies); }
  ck('运行时：登录后 attrs 含 10001', amap['10001'] !== undefined, JSON.stringify(amap['10001']));
  ck('运行时：10002 存在且 == 10001（绑钻镜像）', amap['10002'] !== undefined && String(amap['10002']) === String(amap['10001']), amap['10001'] + ' vs ' + amap['10002']);
  ck('运行时：登录后 attrs 含 10003', amap['10003'] !== undefined, JSON.stringify(amap['10003']));
  ck('运行时：10004 存在且 == 10003（绑金镜像）', amap['10004'] !== undefined && String(amap['10004']) === String(amap['10003']), amap['10003'] + ' vs ' + amap['10004']);
  ck('运行时：10001 == 存档 money', String(amap['10001']) === String(p.money), p.money + ' vs ' + amap['10001']);
  ck('运行时：10003 == 存档 gold', String(amap['10003']) === String(p.gold), p.gold + ' vs ' + amap['10003']);
  const pairBad = [];
  for (const f of frames) {
    if (!Array.isArray(f.d?.attrs)) continue;
    const m = {}; for (const a of f.d.attrs) if (a?.key) m[String(a.key)] = a?.value;
    if (m['10004'] !== undefined && String(m['10004']) !== String(m['10003'])) pairBad.push(f.id + ':' + JSON.stringify(m));
    if (m['10002'] !== undefined && String(m['10002']) !== String(m['10001'])) pairBad.push(f.id + ':' + JSON.stringify(m));
  }
  ck('运行时：任何属性帧的镜像键都与主键等值', pairBad.length === 0, pairBad.slice(0, 3).join(' | '));
  try { ws.close(); } catch {}
}

console.log('');
if (fails.length) { console.log('WALLET_ATTRS FAIL pass=' + pass + ' fail=' + fails.length + ' ' + fails.slice(0, 5).join(' | ')); process.exit(1); }
console.log('WALLET_ATTRS OK pass=' + pass + ' fail=0');
