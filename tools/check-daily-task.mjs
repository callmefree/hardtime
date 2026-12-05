// 第 290 轮（Slice 5）：每日任务 + 活跃度（424 / 422 领取 / 423 推进 / 重登保留）隔离服端到端探针。
//
// 为什么需要它：官服抓包给出了 424 的硬形状，但**没有任何一条「领取日常」的样本**
//   （4 份 frames.jsonl 里 C2S_421 对 TH* 恒 0 帧、422 领取只有主线样本），
//   所以口径只能由「客户端源码判据 + 服务端真实状态机」定：
//   · MeiRiRenWuDlg.updatePanel：listMeiri 每行 {id,status,count:[{it1,it2}]}，
//     pro_day.progress = dayHyd/100、pro_week.progress = weekHyd/600、txt_timereset.startTimer(Number(time))；
//   · renderTaskListItem：status 2 → btnLingQu 发 C2S_422{str:id}、status 3 → 显示「已完成」；
//   · dayHyd 只由领取累加（抓包里 TH002 已 1200/1200 但 dayHyd 仍 0）。
// 用法： bash tools/run-daily-task-e2e.sh   或   PORT=9117 WORLD=/path/world.json node tools/check-daily-task.mjs
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import { TASK_ACCEPTED, TASK_COMPLETE, TASK_PASSED } from '../server/src/modules/shared/task/tasks.ts';
import { dailyDayKey, dailyDefs, dailyHydOf, dailyOnKill, dailyStateOf } from '../server/src/modules/shared/task/dailytask.ts';
import { loadMonsters } from '../server/src/core/monsters.ts';

const PORT = Number(process.env.PORT ?? 0);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const ACC = process.env.ACC ?? 'test1';
const CLAIM_ID = process.env.CLAIM_TASK ?? 'TH001';
// r318 Stage 2a：第二条可领日常（默认 TH009，hyd=20）—— 只为把 dayHyd 顶到日档第一档（20）以验证 425。
const CLAIM2 = process.env.CLAIM_TASK2 ?? '';
const fails = [];
let pass = 0;
const ok = (name, cond, extra = '') => {
  if (cond) pass++; else fails.push(name);
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
// P0-1 存盘改造（r299）：world.save() 已从「同步全量写盘」降为 markDirty + 1s debounce 异步原子写
// ⇒ 「收到 ack 后立刻 readWorld() 断言落盘」必然读到旧内容。落盘断言一律改成有界轮询
// （40ms 步长 / 3000ms 上限），超时返回最后一次快照，让原断言照旧失败，绝不吞错。
const waitWorld = async (pred, timeoutMs = 3000) => {
  const t0 = Date.now();
  for (;;) {
    const w = readWorld();
    if (pred(w)) return w;
    if (Date.now() - t0 > timeoutMs) return w;
    await sleep(40);
  }
};
const findPlayer = (w, pid) => (w.players ?? []).find((p) => p.id === pid) ?? null;

// ── A) 静态表口径（不需要服务器）────────────────────────────────────────────
/** 当前 TaskData 里被隐藏（lv=99999999）的日常 id，随表变，不写死。 */
const dailyTaskHiddenIds = () => {
  const SEP = String.fromCharCode(96);
  let txt = '';
  try { txt = readFileSync('server/data/config/TaskData.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const h = ls[0].split(SEP).map((s) => s.trim());
  return ls.slice(2).map((l) => { const c = l.split(SEP); const o = {}; h.forEach((k, i) => o[k] = c[i] ?? ''); return o; })
    .filter((r) => String(r.type) === '3' && Number(r.lv) >= 99999999).map((r) => String(r.id));
};
const defs = dailyDefs();
ok('TaskData.type=3 上线日常 = 12 条', defs.length === 12, 'n=' + defs.length);
// P6-2：官方 1.0.486 把 TH009 标隐藏、TH010 上线，1.0.482 正好相反。
// 断言改为「= 当前表里 type=3 且 lv<99999999 的行，按 order 升序」，并钉 486 的 id 集合。
const expectIds486 = ['TH001', 'TH002', 'TH003', 'TH004', 'TH005', 'TH006', 'TH008', 'TH010', 'TH011', 'TH012', 'TH013', 'TH016'];
ok('日常 id 集合与官方 order 升序一致（1.0.486）', JSON.stringify(defs.map((d) => d.id)) === JSON.stringify(expectIds486), defs.map((d) => d.id).join(','));
const hiddenIds = dailyTaskHiddenIds();
ok('隐藏日常（lv=99999999）不下发', hiddenIds.length > 0 && !defs.some((d) => hiddenIds.includes(d.id)), hiddenIds.join(','));
ok('每条日常都有活跃度数值（finishResultPars）', defs.every((d) => dailyHydOf(d) > 0), defs.map((d) => d.id + ':' + dailyHydOf(d)).join(' '));

// kill 类日常：拿它在 MonsterData 里真命中一只怪，验证 dailyOnKill 的过滤与计数夹紧
const killDef = defs.find((d) => ['TH002', 'TH003'].includes(d.id)) ?? defs[0];
const fake = { daily: { dayKey: dailyDayKey(Date.now()), rows: Object.fromEntries(defs.map((d) => [d.id, { status: TASK_ACCEPTED, count: 0 }])) } };
let hitTid = '';
for (const m of loadMonsters().values()) {
  const rows = dailyOnKill(fake, m.id, Date.now());
  if (rows.length) { hitTid = m.id; break; }
}
ok('击杀能推进每日任务台账（' + killDef.id + ' 类）', !!hitTid, 'tid=' + hitTid);
const crossDay = { daily: { dayKey: '2000-01-01', rows: { TH001: { status: TASK_PASSED, count: 1 } } } };
const reset = dailyStateOf(crossDay, Date.now());
ok('跨本地日重置：全部回到「已接 + 0 进度」', reset.rows.TH001.status === TASK_ACCEPTED && reset.rows.TH001.count === 0, JSON.stringify(reset.rows.TH001));

if (!PORT) { console.log('SKIP daily_task（未给 PORT；用 bash tools/run-daily-task-e2e.sh 起隔离服）'); process.exit(fails.length ? 1 : 0); }

// ── 协议层 ──────────────────────────────────────────────────────────────────
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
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
  return Buffer.from(t.encode(t.fromObject(o ?? {})).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

const w0 = readWorld();
const base = (w0.players ?? []).filter((p) => p.accountId === ACC).sort((x, y) => (y.items?.length ?? 0) - (x.items?.length ?? 0))[0] ?? null;
ok('前提：存档里有 accountId=' + ACC, !!base);
if (!base) { console.log('DAILY_TASK FAIL（无可用角色）'); process.exit(1); }
const PID = base.id;

function connect() {
  return new Promise((res) => {
    const ws = new WebSocket('ws://' + HOST + ':' + PORT);
    const inbox = [];
    let seq = 900;
    const api = { ws, inbox, send: null, waitFor: null, close: null };
    api.send = async (id, obj) => {
      const uuid = seq++;
      ws.send(frame(id, uuid, enc(id, obj)));
      await sleep(160);
      return uuid;
    };
    api.waitFor = async (id, timeout = 4000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        const hit = inbox.findIndex((x) => x.id === id);
        if (hit >= 0) { const f = inbox.splice(hit, 1)[0]; return { ...f, data: f.body && f.body.length ? dec(id, f.body) : null }; }
        await sleep(60);
      }
      console.log('     [miss] msgId=' + id + ' inbox=' + JSON.stringify([...new Set(inbox.map((x) => x.id))]));
      return null;
    };
    api.close = () => new Promise((r) => { try { ws.close(); } catch { } setTimeout(r, 250); });
    ws.on('message', (raw) => {
      const b = Buffer.from(raw);
      const len = b.readInt32LE(0);
      const id = b.readUInt16LE(6);
      const uuid = b.readUInt16LE(8);
      const code = b.readInt32LE(10);
      if (!msgmap.resp[String(id)]) return;
      inbox.push({ id, uuid, code, body: len > 0 ? Buffer.from(b.subarray(14)) : null });
    });
    ws.on('error', () => { });
    ws.on('open', () => res(api));
    setTimeout(() => res(api), 4000);
  });
}

async function login(api) {
  await api.send(1, { accId: ACC });
  await sleep(260);
  await api.send(3, { str: PID });
  const f4 = await api.waitFor(4, 8000);
  return { f4 };
}

const api = await connect();
ok('连上隔离服 ' + HOST + ':' + PORT, api.ws.readyState === 1);
await login(api);

// ── B) 424 面板：真 12 行 + 剩余毫秒 + 可领行 ────────────────────────────────
api.inbox.length = 0;
await api.send(424, {});
const p1 = await api.waitFor(424, 4000);
ok('C2S_424 有回包', !!p1 && p1.code === 0, p1 ? 'code=' + p1.code : 'no frame');
const rows1 = (p1?.data?.listMeiri) ?? [];
ok('424 listMeiri = 12 行（官服恒 12）', rows1.length === 12, 'n=' + rows1.length);
ok('424 行 id 与静态表一致', JSON.stringify(rows1.map((r) => r.id)) === JSON.stringify(expectIds486), rows1.map((r) => r.id).join(','));
ok('424 每行带 list[{it1:0,it2:进度}]', rows1.every((r) => Array.isArray(r.list) && r.list.length === 1 && r.list[0].it1 === 0), JSON.stringify(rows1[0]?.list ?? null));
const claimRow = rows1.find((r) => r.id === CLAIM_ID);
ok('夹具日常 ' + CLAIM_ID + ' 在 424 里处于可领（status=2）', Number(claimRow?.status) === TASK_COMPLETE, 'status=' + claimRow?.status);
ok('其余日常都是已接（status=1）', rows1.filter((r) => r.id !== CLAIM_ID && r.id !== CLAIM2).every((r) => Number(r.status) === TASK_ACCEPTED),
  'claim2=' + (CLAIM2 || '-') + ' status=' + rows1.filter((r) => r.id === CLAIM2).map((r) => r.status).join(','));
const leftMs = Number(p1?.data?.time);
ok('424 time = 距重置的剩余毫秒（0 < t <= 86400000）', Number.isFinite(leftMs) && leftMs > 0 && leftMs <= 86400000, 'time=' + p1?.data?.time);
ok('424 dayHyd 起点为 0（不再按 doneTasks 种子化）', Number(p1?.data?.dayHyd) === 0, 'dayHyd=' + p1?.data?.dayHyd);

// ── C) C2S_422 领取：回 422 + 推 424 + 加活跃度 ───────────────────────────────
const hyd = dailyHydOf(defs.find((d) => d.id === CLAIM_ID));
api.inbox.length = 0;
await api.send(422, { str: CLAIM_ID });
const e422 = await api.waitFor(422, 3000);
const p2 = await api.waitFor(424, 3000);
ok('领取日常回 S2C_422 code=0 且 id 回显', !!e422 && e422.code === 0 && String(e422.data?.id ?? '') === CLAIM_ID, e422 ? 'code=' + e422.code + ' id=' + e422.data?.id : 'no frame');
ok('领取后服务端主动推 424（面板当帧刷新）', !!p2, p2 ? 'dayHyd=' + p2.data?.dayHyd : 'no frame');
ok('dayHyd 加上该任务的活跃度（' + CLAIM_ID + ' +' + hyd + '）', Number(p2?.data?.dayHyd) === hyd, 'dayHyd=' + p2?.data?.dayHyd);
const row2 = (p2?.data?.listMeiri ?? []).find((r) => r.id === CLAIM_ID);
ok('领取后该行 status=3（客户端显示「已完成」）', Number(row2?.status) === TASK_PASSED, 'status=' + row2?.status);
let w = await waitWorld((x) => {
  const q = findPlayer(x, PID);
  return !!q && Number(q?.daily?.rows?.[CLAIM_ID]?.status) === TASK_PASSED && Number(q?.huoYue?.day) === hyd;
});
let p = findPlayer(w, PID);
ok('存档 daily.rows.' + CLAIM_ID + '.status=3', Number(p?.daily?.rows?.[CLAIM_ID]?.status) === TASK_PASSED);
ok('存档 huoYue.day=' + hyd + '（活跃度真落盘）', Number(p?.huoYue?.day) === hyd, 'day=' + p?.huoYue?.day);

// 幂等：重复领取必须被拒且不重复加活跃度
api.inbox.length = 0;
await api.send(422, { str: CLAIM_ID });
const dup20 = await api.waitFor(20, 3000);
const dup422 = await api.waitFor(422, 1200);
ok('重复领取回 S2C_20 拒绝', !!dup20 && Number(dup20.data?.errorNum) !== 0, dup20 ? 'errorNum=' + dup20.data?.errorNum : 'no frame');
ok('重复领取不给成功包', !dup422);
w = await waitWorld((x) => { const q = findPlayer(x, PID); return !!q && Number(q?.huoYue?.day) === hyd; });
p = findPlayer(w, PID);
ok('重复领取后活跃度未变（无重复累加）', Number(p?.huoYue?.day) === hyd, 'day=' + p?.huoYue?.day);

// ── E) C2S_425 活跃度档位领取（r318 Stage 2a）──────────────────────────────────
// 客户端契约：MeiRiRenWuDlg.getPanelReward 在 code=0 时直接读 body.strs.length ——
// 「无可领」若回成功帧且 strs 为空，proto3 编码 0 字节 ⇒ 客户端 body=null ⇒ TypeError（第 222 轮红过）。
// 所以第一条断言就是：没达标时**必须回拒绝帧，且不能出现 425 帧**。
api.inbox.length = 0;
await api.send(425, { it: 1 });
const none20 = await api.waitFor(20, 3000);
const none425 = await api.waitFor(425, 900);
ok('E1 无可领档位时回 S2C_20 拒绝（不回空 strs 成功帧）', !!none20 && Number(none20.data?.errorNum) !== 0, none20 ? 'errorNum=' + none20.data?.errorNum : 'no frame');
ok('E1 无可领档位时绝不能收 S2C_425（防空 strs ⇒ 客户端 TypeError）', !none425);

// 把 dayHyd 顶到 30（TH001=10 + TH009=20）⇒ 日档第一档（hyd 20）可领
const hyd2 = dailyHydOf(defs.find((d) => d.id === CLAIM2));
api.inbox.length = 0;
await api.send(422, { str: CLAIM2 });
const e422b = await api.waitFor(422, 3000);
const p4 = await api.waitFor(424, 3000);
const totalHyd = hyd + hyd2;
ok('E2 领取第二条日常成功（' + CLAIM2 + ' +' + hyd2 + '）', !!e422b && e422b.code === 0, e422b ? 'code=' + e422b.code : 'no frame');
ok('E2 dayHyd=' + totalHyd, Number(p4?.data?.dayHyd) === totalHyd, 'dayHyd=' + p4?.data?.dayHyd);
ok('E2 达标但未领取时 dayIndex=0（面板档位仍「未领取」形态）', Number(p4?.data?.dayIndex) === 0, 'dayIndex=' + p4?.data?.dayIndex);

// 真领一次日档
api.inbox.length = 0;
await api.send(425, { it: 1 });
const e425 = await api.waitFor(425, 3000);
const granted = (e425?.data?.strs ?? []).map(String);
ok('E3 有可领档位时回 S2C_425 code=0', !!e425 && e425.code === 0, e425 ? 'code=' + e425.code : 'no frame');
ok('E3 strs 非空（客户端 getData(HuoYueDuData, id) 要能查到行）', granted.length >= 1, 'strs=[' + granted.join(',') + ']');
ok('E3 strs 只含已达标的日档（第一档 hyd=20）', granted.includes('1') && !granted.includes('2'), 'strs=[' + granted.join(',') + ']');
const p5 = await api.waitFor(424, 3000);
ok('E3 领取后服务端推 424', !!p5);
ok('E3 424.dayIndex = 已领档位最大 id（与 425 自洽）', Number(p5?.data?.dayIndex) === 1, 'dayIndex=' + p5?.data?.dayIndex);
ok('E3 领奖后活跃度不倒退（dayHyd 仍 ' + totalHyd + '）', Number(p5?.data?.dayHyd) === totalHyd, 'dayHyd=' + p5?.data?.dayHyd);

// 幂等：再领同档必须被拒且不重复发奖
api.inbox.length = 0;
await api.send(425, { it: 1 });
const dup425_20 = await api.waitFor(20, 3000);
const dup425 = await api.waitFor(425, 900);
ok('E4 重复领取同档回 S2C_20 拒绝', !!dup425_20 && Number(dup425_20.data?.errorNum) !== 0);
ok('E4 重复领取不产生第二个 425（不重复发奖）', !dup425);

// 周档：30 < 第一档 120 ⇒ 必须拒绝且无 425 帧
api.inbox.length = 0;
await api.send(425, { it: 2 });
const week20 = await api.waitFor(20, 3000);
const week425 = await api.waitFor(425, 900);
ok('E5 周活跃度未达标时回拒绝帧且无 425', !!week20 && !week425);

// 非法 it
api.inbox.length = 0;
await api.send(425, { it: 3 });
const badIt = await api.waitFor(20, 3000);
ok('E6 it=3（非法档位类型）回拒绝帧', !!badIt && Number(badIt.data?.errorNum) !== 0);

// 落盘：claimedDay 记下档位 id
w = await waitWorld((x) => {
  const q = findPlayer(x, PID);
  return !!q && Array.isArray(q?.huoYue?.claimedDay) && q.huoYue.claimedDay.includes('1');
});
p = findPlayer(w, PID);
ok('E7 存档 huoYue.claimedDay 记下已领档位', Array.isArray(p?.huoYue?.claimedDay) && p.huoYue.claimedDay.includes('1'), JSON.stringify(p?.huoYue?.claimedDay ?? null));

// ── D) 断线重登：日常状态与活跃度 100% 保留 ─────────────────────────────────
await api.close();
await sleep(300);
const api2 = await connect();
await login(api2);
api2.inbox.length = 0;
await api2.send(424, {});
const p3 = await api2.waitFor(424, 4000);
ok('重登后 424 仍回 12 行', ((p3?.data?.listMeiri) ?? []).length === 12);
ok('重登后 dayHyd 保留（' + totalHyd + '）', Number(p3?.data?.dayHyd) === totalHyd, 'dayHyd=' + p3?.data?.dayHyd);
ok('重登后已领行仍为 status=3', Number((p3?.data?.listMeiri ?? []).find((r) => r.id === CLAIM_ID)?.status) === TASK_PASSED);
ok('重登后 dayIndex 保留（活跃度档位已领状态 100% 保留）', Number(p3?.data?.dayIndex) === 1, 'dayIndex=' + p3?.data?.dayIndex);
api2.inbox.length = 0;
await api2.send(425, { it: 1 });
const re425_20 = await api2.waitFor(20, 3000);
const re425 = await api2.waitFor(425, 900);
ok('重登后重复领取同档仍被拒（跨连接幂等）', !!re425_20 && !re425);
await api2.close();

console.log(fails.length ? 'DAILY_TASK FAIL pass=' + pass + ' fail=' + fails.length + ' :: ' + fails.join(' | ') : 'DAILY_TASK OK pass=' + pass + ' fail=0');
process.exit(fails.length ? 1 : 0);
