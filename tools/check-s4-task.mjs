// 第 288 轮（Slice 4 任务与推进闭环）：任务接取 / 进度 / 提交 / 发奖 / 升级 的隔离服端到端探针。
//
// 为什么需要它：官服抓包里 **C2S_421 = 0 帧**（4 份 frames.jsonl），主线任务不是玩家点出来的，
// 而是服务端接好后用 S2C_421 推下来；422 的失败分支官服只给 S2C_20{errorNum:10012}。
// 这些口径没有可回放的官服样本，只能「客户端源码判据 + 服务端真实状态机」定回归：
//   · 客户端 TaskInfoDlg/TaskManager：addTask 吃 {strValue:id,intValue:status,strValue2:限时秒}，
//     intValue 必须 =1(TASK_ACCEPTED)，否则任务被塞进「可接取」页签；
//   · 任务进度只认 S2C_423 Accepttask{id,status,list[{it1,it2}]}，status=2(COMPLETE) 才出「提交」；
//   · 奖励发放必须真走 progress.applyExp 并推 S2C_11：客户端 PlayerAttrChangeManager 不本地重算等级；
//   · 交物品任务（F_SubmitItem）必须真扣道具并推 S2C_10，否则存档与客户端背包会分叉。
// 用法： bash tools/run-s4-task-e2e.sh   或   PORT=9114 WORLD=/path/world.json node tools/check-s4-task.mjs
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import { getTask, goalOf, TASK_ACCEPTED, TASK_COMPLETE } from '../server/src/modules/shared/task/tasks.ts';

const PORT = Number(process.env.PORT ?? 0);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const ACC = process.env.ACC ?? 'test1';
const MAIN = process.env.MAIN_TASK ?? 'TM1001002';
const SUBMIT = process.env.SUBMIT_TASK ?? 'TM1010033';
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
const countOf = (p, tempId) => (p.items ?? []).filter((x) => x.tempId === tempId).reduce((s, x) => s + Number(x.count ?? 0), 0);

if (!PORT) { console.log('SKIP s4_task（未给 PORT；用 bash tools/run-s4-task-e2e.sh 起隔离服）'); process.exit(0); }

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

const subDef = getTask(SUBMIT);
const mainDef = getTask(MAIN);
ok('前提：TaskData 有主线夹具 ' + MAIN, !!mainDef);
ok('前提：TaskData 有交物品夹具 ' + SUBMIT + '（F_SubmitItem）', !!subDef && String(subDef?.finishCondition) === 'F_SubmitItem', subDef ? String(subDef.finishCondition) : '');
if (!mainDef || !subDef) { console.log('S4_TASK FAIL（夹具任务缺失）'); process.exit(1); }
const subGoal = goalOf(subDef);
const needItem = String(subGoal.arg ?? '');
const needN = Math.max(1, Number(subGoal.need || 1));
const subRewardExp = (() => {
  for (const seg of String(subDef.finishResultPars ?? '').split(';')) if (seg.startsWith('10010,')) return Number(seg.split(',')[1]);
  return 0;
})();

const w0 = readWorld();
const base = (w0.players ?? []).filter((p) => p.accountId === ACC).sort((x, y) => (y.items?.length ?? 0) - (x.items?.length ?? 0))[0] ?? null;
ok('前提：存档里有 accountId=' + ACC, !!base);
if (!base) { console.log('S4_TASK FAIL（无可用角色）'); process.exit(1); }
const PID = base.id;

function connect() {
  return new Promise((res) => {
    const ws = new WebSocket('ws://' + HOST + ':' + PORT);
    const inbox = [];
    let seq = 900;
    const api = { ws, inbox, order: [], send: null, waitFor: null, close: null };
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
      const body = len > 0 ? Buffer.from(b.subarray(14)) : null;
      // r368 Batch 18Q：inbox 会被 waitFor 逐个 splice 掉，判不了帧序；另记一条只增不改的到达序列。
      api.order.push({ id, code, body });
      inbox.push({ id, uuid, code, body });
    });
    ws.on('error', () => { });
    ws.on('open', () => res(api));
    setTimeout(() => res(api), 4000);
  });
}

// 登录：先等 S2C_4（客户端先 initTask 建好 config），再等自动下发的 S2C_421。
// r368 Batch 18Q：新手开场首环（TM1001002）不再由服务端代接（官服 001：任务停在可接态，玩家点 NPC → 详情 → 接取）。
// 所以这里先断言「登录后没有自动 421」，再由探针补发 C2S_421 走完官服那条路。
async function login(api) {
  await api.send(1, { accId: ACC });
  await sleep(260);
  await api.send(3, { str: PID });
  const f4 = await api.waitFor(4, 8000);
  const f421auto = await api.waitFor(421, 2500);
  return { f4, f421auto };
}

const api = await connect();
ok('连上隔离服 ' + HOST + ':' + PORT, api.ws.readyState === 1);
const { f4, f421auto } = await login(api);

// ── A) 新手开场首环保持「可接」态，由玩家（探针代劳）C2S_421 接取 ──────────────
// 依据（官服 001 逐帧 + 18N/18O 报告）：登录后 HUD 是「点击前往接取新的主线任务」，
// 点西兰斯 → 任务行 → 详情 → 接取任务 ⇒ C2S_421。若服务端代接，TaskNpcDlg 列表恒空，
// GuideData2 的 firsttask1/firsttask2 找不到目标节点，welcome 链断在 firsttask3 之前。
ok('登录帧 S2C_4 到齐', !!f4);
ok('S2C_4.canAcceptTasks 里带主线（客户端 initTask 的输入）', ((f4?.data?.canAcceptTasks) || []).includes(MAIN), 'can=' + JSON.stringify((f4?.data?.canAcceptTasks) || []).slice(0, 80));
// 帧序（18P P0）：S2C_4 必须早于 S2C_11 全量快照（含 100026）与 S2C_24（含 20029）。
// 客户端 PlayerAttrChangeManager.setPlayerAttr 首句 if(null==n||null==l)return 会丢掉 GlobalData.player 之前的整帧
// ⇒ net_usingEquipIndex 停在 PlayerData 构造默认 2 ⇒ 首开角色面板读空页 bag2、紫短裤裸模。
{
  const i4 = api.order.findIndex((x) => x.id === 4);
  const i11 = api.order.findIndex((x) => x.id === 11 && x.body && (dec(11, x.body)?.attrs ?? []).some((a) => Number(a.key) === 100026));
  const i24 = api.order.findIndex((x) => x.id === 24 && x.body && (dec(24, x.body)?.attrs ?? []).some((a) => Number(a.key) === 20029));
  ok('帧序：S2C_4 早于全量 S2C_11(含 100026) 与 S2C_24(含 20029)',
    i4 >= 0 && i11 > i4 && i24 > i4, 'idx4=' + i4 + ' idx11=' + i11 + ' idx24=' + i24);
  const v20029 = i24 >= 0 ? (dec(24, api.order[i24].body)?.attrs ?? []).find((a) => Number(a.key) === 20029)?.value : null;
  // batch41（equippage1215）：20029 不再恒 3，按角色 equipUse 下发（equipUse=3→3，其余→2），
  // 与 S2C_1 currEquipUse 同口径（旧硬编码 3 让 equipUse=2 老号登录即显示空页 bag3）。
  const s1Order = api.order.find((x) => x.id === 1 && x.body);
  const currEquipUse = s1Order ? ((dec(1, s1Order.body)?.players ?? []).find((p) => p.id === PID)?.currEquipUse ?? 0) : null;
  const expectPage = Number(base.equipUse) === 3 ? 3 : 2;
  ok('S2C_24 的 20029 = 角色当前已穿页（equipUse===3?3:2，与 S2C_1 currEquipUse 同源）',
    String(v20029) === String(expectPage) && String(currEquipUse) === String(expectPage),
    '20029=' + v20029 + ' currEquipUse=' + currEquipUse + ' equipUse=' + base.equipUse);
  // 坏样本：把 11/24 放到 4 之前，同一条判据必须红。
  const badOrder = [{ id: 11, body: null }, { id: 24, body: null }, { id: 4, body: null }];
  const b4 = badOrder.findIndex((x) => x.id === 4);
  const b11 = badOrder.findIndex((x) => x.id === 11);
  const b24 = badOrder.findIndex((x) => x.id === 24);
  ok('坏样本：11/24 排在 S2C_4 之前 ⇒ 帧序判据必红', !(b11 > b4 && b24 > b4), 'bad.idx4=' + b4 + ' bad.idx11=' + b11 + ' bad.idx24=' + b24);
}
ok('登录后**不**自动下发 S2C_421（首环保持可接，与官服 001 一致）', !f421auto, f421auto ? '意外自动接取 str=' + f421auto.data?.strValue : 'none');
{
  const q = findPlayer(readWorld(), PID);
  ok('存档：首环在 acceptable 里且不在 tasks 里（TaskNpcDlg 任务行才有得点）',
    !!q && (q.acceptable ?? []).includes(MAIN) && !(q.tasks ?? []).some((t) => t.id === MAIN),
    'acceptable=' + JSON.stringify((q?.acceptable ?? []).slice(0, 4)) + ' tasks=' + JSON.stringify((q?.tasks ?? []).map((t) => t.id).slice(0, 4)));
}
// 坏样本自证：把「服务端代接」的旧口径写回夹具，同一组判据必须红。
{
  const bad = { acceptable: [], tasks: [{ id: MAIN, status: 1, count: [0] }] };
  ok('坏样本：代接后 acceptable 空 + tasks 有首环 ⇒ 上面两条判据必红',
    !(bad.acceptable ?? []).includes(MAIN) && (bad.tasks ?? []).some((t) => t.id === MAIN),
    'bad.acceptable=[] bad.tasks=[{id:' + MAIN + '}]');
}
api.inbox.length = 0;
await api.send(421, { str: MAIN });
const f421 = await api.waitFor(421, 4000);
ok('C2S_421 手动接取首环成功（官服 NPC 接取路径）', !!f421 && Number(f421.data?.intValue) === TASK_ACCEPTED && String(f421.data?.strValue) === MAIN, f421 ? 'int=' + f421.data?.intValue + ' str=' + f421.data?.strValue : 'no frame');
let w = await waitWorld((x) => {
  const q = findPlayer(x, PID);
  return !!q && (q.tasks ?? []).some((t) => t.id === MAIN && Number(t.status) === TASK_ACCEPTED) && !(q.acceptable ?? []).includes(MAIN);
});
let p = findPlayer(w, PID);
const mainTask = (p.tasks ?? []).find((t) => t.id === MAIN) ?? null;
ok('存档里主线状态 = ACCEPTED(1)', !!mainTask && Number(mainTask.status) === TASK_ACCEPTED, mainTask ? 'status=' + mainTask.status : 'missing');
ok('存档 acceptable 已移除主线（不再重复下发）', !(p.acceptable ?? []).includes(MAIN));

// ── B) 未完成的任务不许提交（P0：原来是直接发奖）──────────────────────────────
const exp0 = Number(p.exp ?? 0); const lv0 = Number(p.lv ?? 1);
api.inbox.length = 0;
await api.send(422, { str: MAIN });
const e20 = await api.waitFor(20, 3000);
const e422 = await api.waitFor(422, 1200);
ok('422 未完成任务回 S2C_20 错误', !!e20 && Number(e20.data?.errorNum) !== 0, e20 ? 'errorNum=' + e20.data?.errorNum : 'no frame');
ok('422 未完成任务不回成功包 S2C_422', !e422);
w = await waitWorld((x) => { const q = findPlayer(x, PID); return !!q && Number(q.exp ?? 0) === exp0 && Number(q.lv ?? 1) === lv0; });
p = findPlayer(w, PID);
ok('被拒后主线仍在进行中', (p.tasks ?? []).some((t) => t.id === MAIN && Number(t.status) === TASK_ACCEPTED));
ok('被拒后没进 doneTasks', !(p.doneTasks ?? []).includes(MAIN));
ok('被拒后经验未变（没白拿奖励）', Number(p.exp ?? 0) === exp0 && Number(p.lv ?? 1) === lv0, 'exp=' + p.exp + ' lv=' + p.lv);

// ── C) 交物品任务：接取 → 立刻 COMPLETE → 提交 → 扣道具 + 经验 + 升级 ───────────
w = readWorld(); p = findPlayer(w, PID);
const item0 = countOf(p, needItem);
ok('前提：背包里有交付道具 ' + needItem + ' x' + needN + '（夹具）', item0 >= needN, 'have=' + item0);
api.inbox.length = 0;
await api.send(421, { str: SUBMIT });
const c421 = await api.waitFor(421, 3000);
const c423 = await api.waitFor(423, 3000);
ok('C2S_421 手动接支线成功（intValue=1）', !!c421 && Number(c421.data?.intValue) === TASK_ACCEPTED && String(c421.data?.strValue) === SUBMIT, c421 ? 'int=' + c421.data?.intValue + ' str=' + c421.data?.strValue : 'no frame');
ok('接取即推 S2C_423 且 status=COMPLETE(2)（F_SubmitItem 按背包真实数量判定）', !!c423 && Number(c423.data?.status) === TASK_COMPLETE && String(c423.data?.id) === SUBMIT, c423 ? 'status=' + c423.data?.status + ' id=' + c423.data?.id : 'no frame');
const prog = (c423?.data?.list ?? [])[0] ?? null;
ok('S2C_423 进度 it2 == ' + needN, !!prog && Number(prog.it2) === needN, prog ? 'it1=' + prog.it1 + ' it2=' + prog.it2 : 'no entry');

api.inbox.length = 0;
await api.send(422, { str: SUBMIT });
const d422 = await api.waitFor(422, 3000);
const d10 = await api.waitFor(10, 2000);
const d11 = await api.waitFor(11, 2000);
ok('C2S_422 提交成功回 S2C_422 且 id 匹配', !!d422 && String(d422.data?.id) === SUBMIT, d422 ? 'id=' + d422.data?.id : 'no frame');
const delOrUpt = [...((d10?.data?.delList) || []), ...((d10?.data?.uptList) || [])].filter((x) => String(x.tempId) === needItem);
ok('提交后推 S2C_10 且覆盖交付道具（扣道具要让客户端同步）', !!d10 && delOrUpt.length > 0, d10 ? 'del=' + ((d10.data?.delList) || []).length + ' upt=' + ((d10.data?.uptList) || []).length : 'no frame');
ok('提交后推 S2C_11（经验/等级变化只走 11）', !!d11 && Array.isArray(d11.data?.attrs) && d11.data.attrs.length > 0, d11 ? 'attrs=' + d11.data?.attrs?.length : 'no frame');
w = await waitWorld((x) => {
  const q = findPlayer(x, PID);
  return !!q && (q.doneTasks ?? []).includes(SUBMIT) && !(q.tasks ?? []).some((t) => t.id === SUBMIT) && Number(q.exp ?? 0) > exp0;
});
p = findPlayer(w, PID);
const item1 = countOf(p, needItem);
ok('存档里交付道具真的被扣掉 ' + needN, item1 === item0 - needN, 'before=' + item0 + ' after=' + item1);
ok('存档 doneTasks 含 ' + SUBMIT, (p.doneTasks ?? []).includes(SUBMIT));
ok('存档 tasks 里已移除 ' + SUBMIT, !(p.tasks ?? []).some((t) => t.id === SUBMIT));
ok('经验真的加上去了（+' + subRewardExp + '）', subRewardExp > 0 && Number(p.exp ?? 0) > exp0, 'exp=' + p.exp);
ok('经验足够时真的升级（走 progress.applyExp，不是直接改字段）', Number(p.lv ?? 1) > lv0, 'lv ' + lv0 + ' -> ' + p.lv);

// ── D) 断线重登：任务与等级状态一致 ──────────────────────────────────────────
const lvAfter = Number(p.lv ?? 1); const expAfter = Number(p.exp ?? 0);
await api.close();
const api2 = await connect();
await api2.send(1, { accId: ACC });
await sleep(260);
await api2.send(3, { str: PID });
const g4 = await api2.waitFor(4, 8000);
const g421 = await api2.waitFor(421, 2500);  // 重登：acceptable 已清空 ⇒ 不该再有 421
ok('重登拿到 S2C_4', !!g4);
ok('重登 S2C_4.finishTasks 含已完成任务', ((g4?.data?.finishTasks) || []).includes(SUBMIT), 'finish=' + JSON.stringify((g4?.data?.finishTasks) || []).slice(0, 120));
ok('重登 S2C_4.acceptTasks 不含已完成/已接任务', !((g4?.data?.acceptTasks) || []).includes(SUBMIT) && !((g4?.data?.acceptTasks) || []).includes(MAIN), 'acc=' + JSON.stringify((g4?.data?.acceptTasks) || []).slice(0, 120));
ok('重登不再重复下发已接主线（acceptable 已清空）', !g421 || String(g421.data?.strValue) !== MAIN, g421 ? 'str=' + g421.data?.strValue : 'none');
w = await waitWorld((x) => {
  const q = findPlayer(x, PID);
  return !!q && Number(q.lv ?? 1) === lvAfter && Number(q.exp ?? 0) === expAfter && countOf(q, needItem) === item1;
});
p = findPlayer(w, PID);
ok('重登后等级/经验与提交后一致', Number(p.lv ?? 1) === lvAfter && Number(p.exp ?? 0) === expAfter, 'lv=' + p.lv + ' exp=' + p.exp);
ok('重登后交付道具数量不回滚', countOf(p, needItem) === item1, 'now=' + countOf(p, needItem));
await api2.close();

console.log(fails.length ? 'S4_TASK FAIL pass=' + pass + ' fail=' + fails.length + ' :: ' + fails.join(' / ') : 'S4_TASK OK pass=' + pass + ' fail=0');
process.exit(fails.length ? 1 : 0);