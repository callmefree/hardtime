#!/usr/bin/env node
// batch55 隔离探针：精造首次入口闭环（挑战装备掉落/存量自带初始精造属性 → 入口条件 → 61 打造保存 → 面板/重登）。
// 用法：PORT=9355 HOST=127.0.0.1 ACC=test2 ROLE=pm3test2 WORLD_FILE=/workspace/.tmp/batch55/e2e/world.json node tools/check-batch55-forge-entry.mjs
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import protobuf from 'protobufjs';
const PORT = Number(process.env.PORT ?? 9355);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = process.env.ACC ?? 'test2';
const ROLE = process.env.ROLE ?? 'pm3test2';
const WORLD = process.env.WORLD_FILE ?? '/workspace/.tmp/batch55/e2e/world.json';
const UUID = 'b55-forge-eq';
const PLAIN = 'b55-plain-eq';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const map = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const checks = [];
const ck = (n, c, extra = '') => { checks.push([n, !!c, extra]); if (!c) console.log('FAIL', n, extra); };
const panelKeys = [1, 2, 3, 5, 6, 7, 8, 16, 17, 18];
const forgePanelAttr = new Set(['attackStrenVal','magicStrenVal','attackStrenRate','magicStrenRate','naiLiVal','liLiangVal','minJieVal','zhiLiVal','hpVal','hpRate','defenseVal']);

function conn() {
  const c = { ws: null, got: [], seq: 30000 };
  c.ws = new WebSocket('ws://' + HOST + ':' + PORT);
  c.ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8);
    const code = b.readInt32LE(10);
    const name = map.resp[String(id)];
    let d = null;
    if (name && b.length > 14) {
      try { const t = root.lookupType(name); d = t.toObject(t.decode(b.subarray(14)), { defaults: false, arrays: true }); } catch { d = null; }
    }
    c.got.push({ id, uuid, code, d });
  });
  c.open = new Promise((res, rej) => { c.ws.on('open', res); c.ws.on('error', rej); });
  c.send = (id, o) => {
    const u = c.seq++;
    const nm = map.req[String(id)];
    let body = Buffer.alloc(0);
    if (nm && o) { const t = root.lookupType(nm); body = Buffer.from(t.encode(t.fromObject(o)).finish()); }
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(u, 6);
    body.copy(b, 8); c.ws.send(b); return u;
  };
  c.wait = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
  c.waitF = (id, u, ms = 6000) => c.wait(() => c.got.find((f) => f.id === id && f.uuid === u), ms);
  c.last = (id) => [...c.got].reverse().find((f) => f.id === id);
  return c;
}
const worldOf = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const diskItem = (uuid) => (worldOf().players ?? []).find((p) => p.id === ROLE)?.items?.find((x) => x.uuid === uuid) ?? null;
const attrsMap = (f) => Object.fromEntries((f?.d?.attrs ?? []).map((a) => [Number(a.key), String(a.value)]));

const c1 = conn();
await c1.open;
c1.send(1, { accId: ACC }); await sleep(250);
const ul = c1.send(3, { str: ROLE });
const login1 = await c1.waitF(3, ul, 8000);
ck('登录成功', !!login1 && login1.code === 0);
await sleep(800);
const u8a = c1.send(8, { it: 3 });
const f8a = await c1.waitF(8, u8a, 8000);
const it0 = (f8a?.d?.items ?? []).find((x) => x.uuid === UUID);
ck('初始 C2S_8 返回目标挑战装备', !!it0);
ck('存量挑战装备登录即补齐 forgeAttr 3 条', (it0?.forgeAttr ?? []).length === 3, JSON.stringify(it0?.forgeAttr));
ck('初始 forgeScore 10 项', (it0?.forgeScore ?? []).length === 10);
ck('初始 lucky/stone 为 0（不伪造已打造投入）', !Number(it0?.lucky ?? 0) && !Number(it0?.stone ?? 0));
// 客户端入口条件（EquipTipsBodyView / SelExtendEquipDlg.getCanUpgradeEquip1 同口径）：forgeAttr 非空且每项可渲染
const entryOk = (it0?.forgeAttr ?? []).length > 0 && (it0?.forgeAttr ?? []).every((a) => a.attrName && a.attrParam !== undefined && a.quality >= 1);
ck('客户端精造入口条件成立（forgeAttr 非空可渲染）', entryOk, JSON.stringify(it0?.forgeAttr));
const waitBackfill = await c1.wait(() => (diskItem(UUID)?.forgeAttr ?? []).length === 3, 5000);
ck('存量补齐已落盘 world.json（重登稳定）', !!waitBackfill && JSON.stringify(diskItem(UUID)?.forgeAttr ?? []) === JSON.stringify(it0?.forgeAttr ?? []));
const u8p = c1.send(8, { it: 4 });
const f8p = await c1.waitF(8, u8p, 8000);
const plainIt = (f8p?.d?.items ?? []).find((x) => x.uuid === PLAIN);
ck('非挑战装备不下发 forgeAttr（F 新兵装）', !!plainIt && !(plainIt.forgeAttr && plainIt.forgeAttr.length), JSON.stringify(plainIt?.forgeAttr));

const basePanelFrame = c1.last(11) ?? c1.got.find((f) => f.id === 3 && f.d?.attrs);
const basePanel = attrsMap(basePanelFrame);
ck('基线面板有战斗键', panelKeys.some((k) => basePanel[k] !== undefined), JSON.stringify(Object.keys(basePanel)));
// 61 首次打造：预览直到出现与初始不同的面板词条，再保存
let rolled = null;
for (let i = 0; i < 40; i++) {
  const u61 = c1.send(61, { type: 0, equipUUID: UUID, lockIndex: [] });
  const r61 = await c1.waitF(61, u61, 6000);
  if (r61?.code !== 0) { ck('61 预览 code=0', false, JSON.stringify(r61)); break; }
  const attrs = r61.d?.forgeAttr ?? [];
  if (attrs.some((a) => forgePanelAttr.has(String(a.attrName))) && JSON.stringify(attrs) !== JSON.stringify(it0?.forgeAttr ?? [])) { rolled = r61; break; }
}
ck('61 type=0 预览可掷出面板词条', !!rolled);
ck('61 预览 3 条', (rolled?.d?.forgeAttr ?? []).length === 3);
const u61s = c1.send(61, { type: 1, equipUUID: UUID, lockIndex: [] });
const r61s = await c1.waitF(61, u61s, 6000);
ck('61 type=1 保存 code=0', r61s?.code === 0, JSON.stringify(r61s));
const savedAttrs = r61s?.d?.forgeAttr ?? [];
ck('61 保存 3 条且与预览一致', savedAttrs.length === 3 && JSON.stringify(savedAttrs) === JSON.stringify(rolled?.d?.forgeAttr ?? []));
const echo = c1.got.slice().reverse().find((f) => f.id === 10 && (f.d?.addList ?? []).some((x) => x.uuid === UUID));
const echoItem = (echo?.d?.addList ?? []).find((x) => x.uuid === UUID);
ck('S2C_10 回推带保存后的 forgeAttr', JSON.stringify(echoItem?.forgeAttr ?? []) === JSON.stringify(savedAttrs));
ck('S2C_10 回推带 forgeScore 10 项', (echoItem?.forgeScore ?? []).length === 10);
await sleep(300);
const afterPanelMerged = {};
for (const f of c1.got.filter((f) => f.id === 11).slice(-4)) Object.assign(afterPanelMerged, attrsMap(f));
const changedKeys = panelKeys.filter((k) => afterPanelMerged[k] !== undefined && afterPanelMerged[k] !== basePanel[k]);
ck('保存后属性显示/面板战斗键变化', changedKeys.length > 0, 'changed=' + JSON.stringify(changedKeys));
const u61r = c1.send(61, { type: 1, equipUUID: UUID, lockIndex: [] });
const r61r = await c1.waitF(61, u61r, 4000);
ck('无 pending 再保存被拒绝（e_equip16）', r61r?.code === -1, JSON.stringify(r61r));
const waitDisk = await c1.wait(() => JSON.stringify(diskItem(UUID)?.forgeAttr ?? []) === JSON.stringify(savedAttrs), 5000);
ck('保存属性落盘 world.json', !!waitDisk);
const savedPanel = Object.fromEntries(panelKeys.filter((k) => afterPanelMerged[k] !== undefined).map((k) => [k, afterPanelMerged[k]]));
c1.ws.close();
await sleep(300);

const c2 = conn();
await c2.open;
c2.send(1, { accId: ACC }); await sleep(250);
const ul2 = c2.send(3, { str: ROLE });
const login2 = await c2.waitF(3, ul2, 8000);
ck('重登成功', !!login2 && login2.code === 0);
await sleep(900);
const u8b = c2.send(8, { it: 3 });
const f8b = await c2.waitF(8, u8b, 8000);
const it1 = (f8b?.d?.items ?? []).find((x) => x.uuid === UUID);
ck('重登后 C2S_8 保留保存的 forgeAttr（不被初始补齐覆盖）', JSON.stringify(it1?.forgeAttr ?? []) === JSON.stringify(savedAttrs), JSON.stringify(it1?.forgeAttr));
const loginPanel = {};
for (const f of c2.got.filter((f) => f.id === 11 || (f.id === 3 && f.d?.attrs))) Object.assign(loginPanel, attrsMap(f));
const samePanel = Object.entries(savedPanel).every(([k, v]) => String(loginPanel[k]) === String(v));
ck('重登后面板战斗键一致', samePanel, JSON.stringify(savedPanel) + ' vs ' + JSON.stringify(loginPanel));
c2.ws.close();
await sleep(200);

let n = 0;
for (const [k, v, extra] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k + (extra ? ' :: ' + extra : '')); }
console.log('BATCH55_FORGE_ENTRY_PROBE ' + n + '/' + checks.length);
console.log(n === checks.length ? 'BATCH55_FORGE_ENTRY_GREEN' : 'BATCH55_FORGE_ENTRY_RED');
process.exit(n === checks.length ? 0 : 1);
