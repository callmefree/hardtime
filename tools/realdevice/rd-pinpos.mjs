#!/usr/bin/env node
// 把真机验收用 world 副本里主角色的出生机位钉到参考图机位（第 237 轮）。
//
// 为什么需要它：RD-3A.10 用单张参考图做模板相关判世界层是否渲染，判据只对
// 「同一张地图 + 同一机位」成立。实测存档里 定心丸千雁 是 m1001 (52,27)，而参考图
// 机位是 (50,29)（= server/src/store.ts:796-797 的默认出生点），机位一漂 corr 就从
// 0.9974 掉到 0.0885，被判成「世界层空白」——是假红，不是产品缺陷。
// 固定机位后判据恢复 0.9974（第 237 轮实测）。
//
// 用法：
//   node tools/realdevice/rd-pinpos.mjs --world /path/world.json
//   node tools/realdevice/rd-pinpos.mjs --world /path/world.json --role 定心丸千雁
//   node tools/realdevice/rd-pinpos.mjs --world /path/world.json --role <id> --map m1001 --x 50 --y 29
//   node tools/realdevice/rd-pinpos.mjs --selftest
//
// 默认：--map m1001 --x 50 --y 29（参考图机位）；--role 缺省取等级最高的角色
// （并列取文件里靠前的那个），并在输出里写明选中了谁——不做静默猜测。
//
// 必须在服务端启动之前跑：服务端启动时把 world 读进内存，之后 world.save() 会整写
// 内存副本，运行期改文件既不会生效、还会被下一次保存覆盖。
//
// 退出码：0 成功；2 参数错；3 world 文件不存在/不是文件；4 找不到指定角色；
//        5 world JSON 结构不认识；6 写盘失败。
// 输出：成功一行 PINPOS PINNED <0|1> role=<name> id=<id> map=<mapId> x=<x> y=<y> prev=<mapId>@<x>,<y>
//      失败一行 PINPOS FAIL <reason>

import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_MAP = 'm1001';
const DEFAULT_X = 50;
const DEFAULT_Y = 29;

function die(reason, code) {
  console.log('PINPOS FAIL ' + reason);
  process.exit(code);
}

function parseArgs(argv) {
  const o = { world: '', role: '', map: DEFAULT_MAP, x: DEFAULT_X, y: DEFAULT_Y, quiet: false, selftest: false, report: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const need = (name) => {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) die('missing value for ' + name, 2);
      i++;
      return v;
    };
    if (a === '--world') o.world = need('--world');
    else if (a === '--role') o.role = need('--role');
    else if (a === '--map') o.map = need('--map');
    else if (a === '--x') o.x = need('--x');
    else if (a === '--y') o.y = need('--y');
    else if (a === '--quiet') o.quiet = true;
    else if (a === '--selftest') o.selftest = true;
    // --report：只读，打印当前机位，不写盘。rd-cycle 用它记录「服务端启动时用的是哪个机位」——
    // 服务端启动即把 world 读进内存，运行期再钉无效，所以循环里只能取证不能修。
    else if (a === '--report') o.report = true;
    else if (a === '-h' || a === '--help') {
      console.log('usage: rd-pinpos.mjs --world <world.json> [--role <id|name>] [--map m1001] [--x 50] [--y 29]');
      console.log('       rd-pinpos.mjs --selftest');
      process.exit(0);
    } else die('unknown arg ' + a, 2);
  }
  // selftest 自己造夹具，不需要 --world；report/pin 才需要。
  if (o.selftest) return o;
  if (!o.world) die('--world required', 2);
  // 坐标必须是正整数：服务端 enterRole 用 Number.isFinite(mapX) && mapX > 0 才采信，
  // 写 0 或字符串会让 ctx.px/py 退回默认值，钉了等于没钉。
  for (const k of ['x', 'y']) {
    const n = Number(o[k]);
    if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) die('--' + k + ' must be a positive integer, got ' + o[k], 2);
    o[k] = n;
  }
  if (!/^[A-Za-z0-9_]+$/.test(o.map)) die('--map looks invalid: ' + o.map, 2);
  return o;
}

function pin(opt) {
  if (!fs.existsSync(opt.world)) die('world not found: ' + opt.world, 3);
  let st;
  try { st = fs.statSync(opt.world); } catch (e) { die('world stat failed: ' + e.message, 3); }
  if (!st.isFile()) die('world is not a file: ' + opt.world, 3);

  let raw;
  try { raw = fs.readFileSync(opt.world, 'utf8'); } catch (e) { die('world unreadable: ' + e.message, 3); }
  let world;
  try { world = JSON.parse(raw); } catch (e) { die('world is not valid JSON: ' + e.message, 5); }
  if (!world || typeof world !== 'object') die('world root is not an object', 5);
  // 存档里 players 是数组（World.data.players），但老存档/手改文件里出现过对象形式，
  // 两种都支持，避免为了钉机位去改存档结构。
  let players;
  if (Array.isArray(world.players)) players = world.players;
  else if (world.players && typeof world.players === 'object') players = Object.values(world.players);
  else die('world.players missing or not a list', 5);
  if (!players.length) die('world.players is empty', 4);

  function pick(role) {
    if (role) {
      // 先按 id 精确匹配，再按名字精确匹配：名字可能重名，id 不会。
      const byId = players.find((p) => p && String(p.id) === role);
      if (byId) return byId;
      const byName = players.filter((p) => p && String(p.name) === role);
      if (byName.length === 1) return byName[0];
      if (byName.length > 1) die('role name ambiguous (' + byName.length + ' players named ' + role + '), pass --role <id>', 4);
      die('role not found: ' + role + ' (players: ' + players.map((p) => (p && (p.id + '/' + p.name)) || '?').join(', ') + ')', 4);
    }
    // 缺省：等级最高者（并列取文件顺序靠前）。真机验收主角就是那个高等级角色。
    let best = null;
    for (const p of players) {
      if (!p) continue;
      if (!best) { best = p; continue; }
      if (Number(p.lv ?? 0) > Number(best.lv ?? 0)) best = p;
    }
    if (!best) die('no usable player record', 4);
    return best;
  }

  const target = pick(opt.role);
  const prev = String(target.mapId) + '@' + target.mapX + ',' + target.mapY;
  const changed = String(target.mapId) !== opt.map || Number(target.mapX) !== opt.x || Number(target.mapY) !== opt.y;
  target.mapId = opt.map;
  target.mapX = opt.x;
  target.mapY = opt.y;

  if (changed) {
    // 原子写：先写 .part 再 rename，避免半截 JSON 让服务端启动崩掉。
    const tmp = opt.world + '.pinpos.part';
    try {
      fs.writeFileSync(tmp, JSON.stringify(world));
      fs.renameSync(tmp, opt.world);
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* 清不掉也不掩盖原始错误 */ }
      die('write failed: ' + e.message, 6);
    }
  }
  if (!opt.quiet) {
    console.log('PINPOS PINNED ' + (changed ? 1 : 0) + ' role=' + target.name + ' id=' + target.id +
      ' map=' + opt.map + ' x=' + opt.x + ' y=' + opt.y + ' prev=' + prev +
      (changed ? '' : ' (already pinned)'));
  }
  process.exit(0);
}


// ============ --selftest：钉机位工具的十个边界场景 ============
// 为什么自带自检：这个工具会改存档副本。它自己出错（改错角色、把坐标写成字符串、
// 半截写盘、顺手丢字段）会让真机机位静默跑偏，而 RD-3A.10 只会报「EMPTY」，
// 看不出是工具问题。全部在 os.tmpdir 下的独立目录跑，不碰仓库里的任何 world 文件。
async function selftest() {
  const os = await import('node:os');
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pinpos-'));
  const self = new URL(import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [self, ...args], { encoding: 'utf8' });
  const write = (name, obj) => { const p = path.join(dir, name); fs.writeFileSync(p, JSON.stringify(obj)); return p; };
  const mk = () => write('w-' + Math.random().toString(36).slice(2) + '.json', {
    version: 1,
    players: [
      { id: 'p1', name: 'A', mapId: 'm1001', mapX: 52, mapY: 27, lv: 52 },
      { id: 'p2', name: 'B', mapId: 'f1001', mapX: 104, mapY: 62, lv: 50 },
      { id: 'p3', name: 'C', mapId: 'm1001', mapX: 1, mapY: 2, lv: 1 },
    ],
  });
  let pass = 0; const fails = [];
  const ck = (name, cond, info) => { if (cond) pass++; else fails.push(name + (info ? ' [' + info + ']' : '')); };
  const rd = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

  // 1. 缺省钉最高等级角色
  {
    const w = mk(); const r = run(['--world', w]);
    const j = rd(w); const a = j.players.find((x) => x.id === 'p1');
    ck('default-highest', r.status === 0 && /PINPOS PINNED 1 role=A /.test(r.stdout) && a.mapX === 50 && a.mapY === 29 && a.mapId === 'm1001',
      r.stdout.trim() + ' rc=' + r.status);
  }
  // 2. 幂等：已钉再跑一次必须 PINNED 0 且内容不变
  {
    const w = mk(); run(['--world', w]); const before = fs.readFileSync(w, 'utf8');
    const r = run(['--world', w]); const after = fs.readFileSync(w, 'utf8');
    ck('idempotent', r.status === 0 && /PINPOS PINNED 0 /.test(r.stdout) && before === after, r.stdout.trim());
  }
  // 3. 按名字指定
  {
    const w = mk(); const r = run(['--world', w, '--role', 'B', '--map', 'f1001', '--x', '7', '--y', '8']);
    const j = rd(w); const b = j.players.find((x) => x.id === 'p2');
    ck('by-name', r.status === 0 && b.mapX === 7 && b.mapY === 8 && b.mapId === 'f1001', r.stdout.trim());
  }
  // 4. 重名必须拒绝；按 id 必须唯一命中
  {
    const w = write('dup.json', { players: [{ id: 'x1', name: 'S', mapX: 1, mapY: 1, lv: 9 }, { id: 'x2', name: 'S', mapX: 2, mapY: 2, lv: 9 }] });
    const rName = run(['--world', w, '--role', 'S']);
    const rId = run(['--world', w, '--role', 'x2']);
    const j = rd(w); const x2 = j.players.find((x) => x.id === 'x2'); const x1 = j.players.find((x) => x.id === 'x1');
    ck('dup-name-ambiguous', rName.status === 4 && /ambiguous/.test(rName.stdout), rName.stdout.trim());
    ck('dup-by-id', rId.status === 0 && x2.mapX === 50 && x1.mapX === 1, rId.stdout.trim());
  }
  // 5. 坐标非法（0 / 负数 / 非数字 / 小数）必须拒绝，且不写盘
  {
    for (const bad of ['0', '-3', 'abc', '1.5']) {
      const w = mk(); const before = fs.readFileSync(w, 'utf8');
      const r = run(['--world', w, '--x', bad]);
      ck('bad-x-' + bad, r.status === 2 && fs.readFileSync(w, 'utf8') === before, r.stdout.trim());
    }
  }
  // 6. world 不存在 / 是目录 / 坏 JSON / players 空 / 缺 players 键 —— 各自退出码，且不改文件
  {
    const r1 = run(['--world', path.join(dir, 'nope.json')]);
    ck('missing-world', r1.status === 3, r1.stdout.trim());
    const r2 = run(['--world', dir]);
    ck('dir-world', r2.status === 3 && /not a file/.test(r2.stdout), r2.stdout.trim());
    const bad = path.join(dir, 'bad.json'); fs.writeFileSync(bad, 'notjson');
    const r3 = run(['--world', bad]);
    ck('bad-json', r3.status === 5 && fs.readFileSync(bad, 'utf8') === 'notjson', r3.stdout.trim());
    const emp = write('emp.json', { players: [] });
    const r4 = run(['--world', emp]);
    ck('empty-players', r4.status === 4, r4.stdout.trim());
    const noshape = write('noshape.json', { version: 1 });
    const r5 = run(['--world', noshape]);
    ck('no-players-key', r5.status === 5, r5.stdout.trim());
  }
  // 7. players 是对象（老存档形态）也要支持
  {
    const w = write('obj.json', { players: { a: { id: 'a', name: 'OA', mapX: 3, mapY: 4, lv: 5 } } });
    const r = run(['--world', w]); const j = rd(w);
    ck('players-object', r.status === 0 && j.players.a.mapX === 50 && j.players.a.mapY === 29, r.stdout.trim());
  }
  // 8. 写盘后不留 .part 临时文件（原子写的收尾）
  {
    const w = mk(); run(['--world', w]);
    ck('no-part-left', !fs.existsSync(w + '.pinpos.part'));
  }
  // 9. 不改其它角色
  {
    const w = mk(); run(['--world', w]); const j = rd(w);
    const b = j.players.find((x) => x.id === 'p2'); const c = j.players.find((x) => x.id === 'p3');
    ck('others-untouched', b.mapX === 104 && b.mapY === 62 && c.mapX === 1 && c.mapY === 2);
  }
  // 10. 存档其它顶层字段必须保留（钉机位不能顺手丢数据）
  {
    const w = write('keep.json', { version: 7, players: [{ id: 'k', name: 'K', mapX: 9, mapY: 9, lv: 3 }], auction: [{ id: 'auc1' }], extra: 'x' });
    run(['--world', w]); const j = rd(w);
    ck('preserve-other-keys', j.version === 7 && Array.isArray(j.auction) && j.auction.length === 1 && j.extra === 'x');
  }

  // 11. 原子写守卫（源码级，不是行为测试）：崩在半截写入会把存档变成坏 JSON，
  // 服务端启动直接崩；这个性质没法在本进程里可靠模拟，只能守源码形状。
  // 诚实标注：它防的是「有人图省事把 .part + rename 改成直接写」，不是运行时验证。
  {
    const src = fs.readFileSync(new URL(import.meta.url).pathname, 'utf8');
    const hasPart = /const tmp = opt\.world \+ '\.pinpos\.part'/.test(src);
    const hasRename = /fs\.renameSync\(tmp, opt\.world\)/.test(src);
    ck('atomic-write-guard', hasPart && hasRename, 'part=' + hasPart + ' rename=' + hasRename);
  }

  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 清不掉不影响判定 */ }
  for (const f of fails) console.log('PINPOS_SELFTEST_FAIL ' + f);
  console.log('PINPOS_SELFTEST pass=' + pass + ' fail=' + fails.length);
  process.exit(fails.length === 0 ? 0 : 1);
}

// 只读取证：打印目标角色当前机位，供 rd-cycle 记录进证据（不写盘、不改文件）。
function report(opt) {
  if (!fs.existsSync(opt.world)) die('world not found: ' + opt.world, 3);
  let world;
  try { world = JSON.parse(fs.readFileSync(opt.world, 'utf8')); } catch (e) { die('world unreadable: ' + e.message, 5); }
  const players = Array.isArray(world && world.players) ? world.players
    : (world && world.players && typeof world.players === 'object') ? Object.values(world.players) : null;
  if (!players) die('world.players missing or not a list', 5);
  // 参数在 pin 分支里被强制成整数，report 分支走的是原始字符串；这里统一成数字再比，
  // 否则 Number(50) === "50" 恒 false，match 永远是 0（第 237 轮实测踩到）。
  const px = Number(opt.x), py = Number(opt.y);
  if (!Number.isInteger(px) || !Number.isInteger(py)) die('--x/--y must be integers', 2);
  const want = opt.role;
  const t = want
    ? (players.find((p) => p && String(p.id) === want) || players.find((p) => p && String(p.name) === want))
    : players.reduce((b, p) => (!b || Number(p.lv ?? 0) > Number(b.lv ?? 0) ? p : b), null);
  if (!t) die('role not found: ' + want, 4);
  console.log('PINPOS STATE role=' + t.name + ' id=' + t.id + ' map=' + t.mapId + ' x=' + t.mapX + ' y=' + t.mapY +
    ' expect=' + opt.map + '@' + px + ',' + py +
    ' match=' + (String(t.mapId) === opt.map && Number(t.mapX) === px && Number(t.mapY) === py ? 1 : 0));
  process.exit(0);
}

const opt = parseArgs(process.argv.slice(2));
if (opt.selftest) await selftest();
else if (opt.report) report(opt);
else pin(opt);
