#!/usr/bin/env node
// batch53 隔离探针：精造（61）打造 → 精造属性下发 S2C_10/S2C_8 → 面板变化 → 重登保留。
// 用法：PORT=9353 HOST=127.0.0.1 ACC=test2 ROLE=pm3test2 WORLD_FILE=/workspace/.tmp/batch53/e2e/world.json node tools/check-batch53-forge.mjs
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import protobuf from 'protobufjs';
const PORT = Number(process.env.PORT ?? 9353);
const HOST = process.env.HOST ?? '127.0.0.1';
const ACC = process.env.ACC ?? 'test2';
const ROLE = process.env.ROLE ?? 'pm3test2';
const WORLD = process.env.WORLD_FILE ?? '/workspace/.tmp/batch53/e2e/world.json';
const UUID = 'b53-forge-eq';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const map = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const checks = [];
const ck = (n, c, extra = '') => { checks.push([n, !!c, extra]); if (!c) console.log('FAIL', n, extra); };
const panelKeys = [1, 2, 3, 5, 6, 7, 8, 16, 17, 18];
const forgePanelAttr = new Set(['attackStrenVal','magicStrenVal','attackStrenRate','magicStrenRate','naiLiVal','liLiangVal','minJieVal','zhiLiVal','hpVal','hpRate','defenseVal']);

function conn() {
  const c = { ws: null, got: [], seq: 20000 };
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
    c.got.push({ id, uuid, code, d, bodyLen: b.length - 14 });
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
const diskItem = () => (worldOf().players ?? []).find((p) => p.id === ROLE)?.items?.find((x) => x.uuid === UUID) ?? null;
const attrsMap = (f) => Object.fromEntries((f?.d?.attrs ?? []).map((a) => [Number(a.key), String(a.value)]));

// 第一次登录
const c1 = conn();
await c1.open;
c1.send(1, { accId: ACC }); await sleep(250);
const ul = c1.send(3, { str: ROLE });
const login1 = await c1.waitF(3, ul, 8000);
ck('登录成功', !!login1 && login1.code === 0);
await sleep(800);
// 初始装备页：batch55 起挑战装备（jingZao=1）掉落/存量自带初始精造属性（官服口径）
const u8a = c1.send(8, { it: 3 });
const f8a = await c1.waitF(8, u8a, 8000);
const it0 = (f8a?.d?.items ?? []).find((x) => x.uuid === UUID);
ck('初始 C2S_8 返回目标装备', !!it0);
ck('挑战装备初始自带 forgeAttr 3 条（精良品质）', (it0?.forgeAttr ?? []).length === 3, JSON.stringify(it0?.forgeAttr));
ck('挑战装备初始自带 forgeScore 10 项', (it0?.forgeScore ?? []).length === 10);
ck('初始 lucky/stone 为 0', !Number(it0?.lucky ?? 0) && !Number(it0?.stone ?? 0));

const basePanelFrame = c1.last(11) ?? c1.got.find((f) => f.id === 3 && f.d?.attrs);
const basePanel = attrsMap(basePanelFrame);
ck('基线面板有战斗键', panelKeys.some((k) => basePanel[k] !== undefined), JSON.stringify(Object.keys(basePanel)));

// 61 预览直到掷出带面板属性的词条（不落库不改变面板），再 type=1 保存
let rolled = null; let rollFrame = null;
for (let i = 0; i < 30; i++) {
  const u61 = c1.send(61, { type: 0, equipUUID: UUID, lockIndex: [] });
  const r61 = await c1.waitF(61, u61, 6000);
  if (r61?.code !== 0) { ck('61 预览 code=0', false, JSON.stringify(r61)); break; }
  const attrs = r61.d?.forgeAttr ?? [];
  if (attrs.some((a) => forgePanelAttr.has(String(a.attrName))) && JSON.stringify(attrs) !== JSON.stringify(it0?.forgeAttr ?? [])) { rolled = r61; rollFrame = r61; break; }
}
ck('61 type=0 掷出可进面板的精造属性', !!rolled, rolled ? '' : '30 次未出现面板词条');
ck('61 预览返回 3 条（精良品质最多 3 条）', (rolled?.d?.forgeAttr ?? []).length === 3, JSON.stringify(rolled?.d?.forgeAttr));
ck('61 预览 score 10 项（10 职业）', (rolled?.d?.score ?? []).length === 10, String((rolled?.d?.score ?? []).length));
ck('61 预览 attrParam 均为字符串', (rolled?.d?.forgeAttr ?? []).every((a) => typeof a.attrParam === 'string'));
const beforeSavePanel = attrsMap(c1.last(11));
const u61s = c1.send(61, { type: 1, equipUUID: UUID, lockIndex: [] });
const r61s = await c1.waitF(61, u61s, 6000);
ck('61 type=1 落库 code=0', r61s?.code === 0, JSON.stringify(r61s));
const savedAttrs = r61s?.d?.forgeAttr ?? [];
ck('61 落库 forgeAttr 3 条', savedAttrs.length === 3, JSON.stringify(savedAttrs));
ck('61 落库 score 10 项', (r61s?.d?.score ?? []).length === 10);
// S2C_10 回推该件实例带 forgeAttr
const echo = c1.got.slice().reverse().find((f) => f.id === 10 && (f.d?.addList ?? []).some((x) => x.uuid === UUID));
const echoItem = (echo?.d?.addList ?? []).find((x) => x.uuid === UUID);
ck('S2C_10 精造回推带 forgeAttr', (echoItem?.forgeAttr ?? []).length === 3, JSON.stringify(echoItem?.forgeAttr));
ck('S2C_10 精造回推 forgeAttr 与 61 回包一致', JSON.stringify(echoItem?.forgeAttr ?? []) === JSON.stringify(savedAttrs));
ck('S2C_10 精造回推带 forgeScore', (echoItem?.forgeScore ?? []).length === 10);
// 面板变化（S2C_11 在 type=1 后下发）
const afterPanelFrames = c1.got.filter((f) => f.id === 11).slice(-4);
const afterPanelMerged = {};
for (const f of afterPanelFrames) Object.assign(afterPanelMerged, attrsMap(f));
const changedKeys = panelKeys.filter((k) => afterPanelMerged[k] !== undefined && afterPanelMerged[k] !== basePanel[k]);
ck('精造落库后面板战斗键发生变化', changedKeys.length > 0, 'changed=' + JSON.stringify(changedKeys) + ' base=' + JSON.stringify(basePanel) + ' after=' + JSON.stringify(afterPanelMerged));
// 没有 pending 时再次保存应被拒绝（错误表 e_equip16）
const u61r = c1.send(61, { type: 1, equipUUID: UUID, lockIndex: [] });
const r61r = await c1.waitF(61, u61r, 4000);
ck('61 无待保存属性时保存被拒绝（code=-1）', r61r?.code === -1, JSON.stringify(r61r));
// 落盘
const waitDisk = await c1.wait(() => { const it = diskItem(); return it && JSON.stringify(it.forgeAttr ?? []) === JSON.stringify(savedAttrs); }, 5000);
const disk = diskItem();
ck('world.json 落盘 forgeAttr', !!waitDisk && JSON.stringify(disk?.forgeAttr ?? []) === JSON.stringify(savedAttrs));
const savedPanel = Object.fromEntries(panelKeys.filter((k) => afterPanelMerged[k] !== undefined).map((k) => [k, afterPanelMerged[k]]));
c1.ws.close();
await sleep(300);

// 重登：S2C_8 / S2C_11 保留精造属性与面板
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
ck('重登后 C2S_8 目标装备保留 forgeAttr', JSON.stringify(it1?.forgeAttr ?? []) === JSON.stringify(savedAttrs), JSON.stringify(it1?.forgeAttr));
ck('重登后保留 forgeScore', (it1?.forgeScore ?? []).length === 10);
const loginPanelFrames = c2.got.filter((f) => f.id === 11 || (f.id === 3 && f.d?.attrs));
const loginPanel = {};
for (const f of loginPanelFrames) Object.assign(loginPanel, attrsMap(f));
const samePanel = Object.entries(savedPanel).every(([k, v]) => String(loginPanel[k]) === String(v));
ck('重登后面板战斗键与精造后一致', samePanel, JSON.stringify(savedPanel) + ' vs ' + JSON.stringify(loginPanel));
// 69 精造重置：q3 装备精造一次(stone>0) → 重置重新随机属性 + lucky/stone 归 0
{
  const ru = 'b53-reset-eq';
  for (let i = 0; i < 10; i++) {
    const u = c2.send(61, { type: 0, equipUUID: ru, lockIndex: [] });
    const r = await c2.waitF(61, u, 6000);
    if (r?.code === 0) break;
  }
  const us = c2.send(61, { type: 1, equipUUID: ru, lockIndex: [] });
  const rs = await c2.waitF(61, us, 6000);
  ck('q3 装备首次精造落库 4 条', rs?.code === 0 && (rs?.d?.forgeAttr ?? []).length === 4 && Number(rs?.d?.stone ?? 0) > 0);
  const beforeAttrs = JSON.stringify(rs?.d?.forgeAttr ?? []);
  const u69 = c2.send(69, { str: ru });
  const r69 = await c2.waitF(69, u69, 6000);
  ck('69 重置 code=0', r69?.code === 0, JSON.stringify(r69));
  ck('69 重置后重新随机 4 条且非空', (r69?.d?.forgeAttr ?? []).length === 4, JSON.stringify(r69?.d?.forgeAttr));
  ck('69 重置 score 10 项', (r69?.d?.score ?? []).length === 10);
  ck('69 重置 lucky/stone 归零', Number(r69?.d?.lucky ?? -1) === 0 && Number(r69?.d?.stone ?? -1) === 0);
  ck('69 重置后属性与重置前不同（重新随机）', JSON.stringify(r69?.d?.forgeAttr ?? []) !== beforeAttrs, beforeAttrs + ' vs ' + JSON.stringify(r69?.d?.forgeAttr ?? []));
  const u8c = c2.send(8, { it: 4 });
  const f8c = await c2.waitF(8, u8c, 8000);
  const rit = (f8c?.d?.items ?? []).find((x) => x.uuid === ru);
  ck('69 重置后 C2S_8 下发新 forgeAttr', JSON.stringify(rit?.forgeAttr ?? []) === JSON.stringify(r69?.d?.forgeAttr ?? []), JSON.stringify(rit?.forgeAttr));
}
c2.ws.close();
await sleep(200);

let n = 0;
for (const [k, v, extra] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k + (extra ? ' :: ' + extra : '')); }
console.log('BATCH53_FORGE_PROBE ' + n + '/' + checks.length);
console.log(n === checks.length ? 'BATCH53_FORGE_GREEN' : 'BATCH53_FORGE_RED');
process.exit(n === checks.length ? 0 : 1);