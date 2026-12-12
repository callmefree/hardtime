// test/smoke/_harness.mjs —— 全 handler 冒烟夹具（Batch 10A）
//
// 目标：对 router 里注册的**每一个** C2S handler 用「该号的 req 类型」构造最小合法载荷调用一次，
// 断言不抛 ReferenceError / TypeError / 未捕获异常，且下发的帧能用该号的 resp 类型解码。
// 业务拒绝（负码 / 空状态 / 直接 return）一律算通过 —— 这里只测「能跑不崩」。
//
// 三条边界（与 test/behavior 同口径）：
//   1. 不起网络服务：只 import modules/* 的 registerXxx + core/router，绝不 import index.ts；
//   2. 独立 world 副本：server/data/world.json 复制到 mkdtemp 临时目录后再 new World，真实存档零写入；
//   3. 需要 server/data 的配置表（模块 import 期就读表），干净树由调用方 skip。
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// PROTO_DROP_AUDIT 必须在 core/proto.ts 求值前设置：本文件顶层的 buildFixture() 才动态 import proto，
// 所以在这里设置能覆盖到（test/behavior/_env.mjs 只设 PROTO_DIR）。开启后 coerce() 丢字段会进 takeDrops()，
// 供 handlers.test.mjs 对冻结清单做「新增即红」断言；它只记录，不改编码字节。
process.env.PROTO_DROP_AUDIT = '1';

const DATA = new URL('../../server/data/', import.meta.url);
/** server/data 是否就绪（CI 干净树没有游戏数据；需要读配置表的冒烟据此 skip）。 */
export const HAS_DATA = existsSync(new URL('config/RechargeData.txt', DATA));

/** 「常见值」变体用的通用非空 id：真实坐骑 5000001（MountSystemData）。
 *  选它有两个理由：① 非空字符串让 `if (!want) return` 类早退分支继续往下走；
 *  ② 688 坐骑进阶只有在 id 真实存在且玩家已拥有时才会走到成功分支（那里的 `getMount()`
 *  正是 9H 查出的潜伏 ReferenceError），用假 id 会停在 no-cfg 早退，测不出问题。 */
export const COMMON_STR = '5000001';

/** 冒烟要注册的 14 个模块入口（与 index.ts 的 MODULE_REGISTRY 对齐，handlers.test.mjs 有源码对账）。 */
export const MODULES = [
  ['gm', 'registerGm'], ['social', 'registerSocial'], ['misc', 'registerMisc'], ['shop', 'registerShop'],
  ['blacksmith', 'registerBlacksmith'], ['skill_talent', 'registerSkillTalent'], ['bag_equip', 'registerBagEquip'],
  ['guild', 'registerGuildHandlers'], ['recharge_gift', 'registerRechargeGift'], ['activity', 'registerActivity'],
  ['task', 'registerTask'], ['fuben_room', 'registerFubenRoom'], ['combat_scene', 'registerCombatScene'],
  ['auth', 'registerAuth'],
];

/** 把载荷里所有 string 字段填成 val（嵌套深度 <= 3）。variant=common 用。 */
function fillStrings(obj, val, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 3) return;
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (typeof v === 'string') obj[k] = val;
    else if (Array.isArray(v)) for (const it of v) fillStrings(it, val, depth + 1);
    else if (v && typeof v === 'object') fillStrings(v, val, depth + 1);
  }
}

/** 载荷变体：默认值 / 常见值 / 稀疏（缺一半字段、数组为空）/ 边界值（0、负数、超大 id、空串）。 */
export const VARIANTS = ['defaults', 'common', 'sparse', 'boundary'];

/** protobufjs 的 message 字段带 fields；enum 字段只有 resolvedType 没有 fields。 */
const isMessageField = (f) => !!(f.resolvedType && f.resolvedType.fields);
const isEnumField = (f) => !!(f.resolvedType && !f.resolvedType.fields);

/** 稀疏变体：每层只保留一半字段（偶数下标），repeated/map 一律空数组/空对象。
 *  生产 decodeReq 用 { defaults: false }，客户端没发的键根本不存在；blank() 的「全量默认值」测不到
 *  `d.list.map(...)` 这类没判空的崩溃，故补这一组。 */
function sparseBody(t, depth = 0) {
  const out = {};
  Object.keys(t.fields).forEach((name, i) => {
    if (i % 2 === 1) return;
    const f = t.fields[name];
    if (f.map) out[name] = {};
    else if (f.repeated) out[name] = [];
    else if (isMessageField(f)) out[name] = depth > 2 ? {} : sparseBody(f.resolvedType, depth + 1);
    else if (f.type === 'string') out[name] = '';
    else if (f.type === 'bool') out[name] = false;
    else if (f.type === 'bytes') out[name] = Buffer.alloc(0);
    else out[name] = 0;
  });
  return out;
}

const SIGNED_INTS = new Set(['int32', 'int64', 'sint32', 'sint64', 'sfixed32', 'sfixed64']);
const UINT32 = new Set(['uint32', 'fixed32']);
const UINT64 = new Set(['uint64', 'fixed64']);

/** 边界变体：有符号整型填 -1、uint32 填 2^31-1、uint64 填 Number.MAX_SAFE_INTEGER，
 *  string 空串、bool false、enum 0；repeated/map 仍为空。0/空串已在 defaults 覆盖。
 *  只对「客户端确实能发」的取值做边界：uint32/uint64 不给负数（protobuf verify 会拒），
 *  避免把「非法载荷」误判成服务端崩溃。 */
function boundaryBody(t, depth = 0) {
  const out = {};
  for (const [name, f] of Object.entries(t.fields)) {
    if (f.map) out[name] = {};
    else if (f.repeated) out[name] = [];
    else if (isMessageField(f)) out[name] = depth > 2 ? {} : boundaryBody(f.resolvedType, depth + 1);
    else if (isEnumField(f)) out[name] = 0;
    else if (f.type === 'string') out[name] = '';
    else if (f.type === 'bool') out[name] = false;
    else if (f.type === 'bytes') out[name] = Buffer.alloc(0);
    else if (SIGNED_INTS.has(f.type)) out[name] = -1;
    else if (UINT32.has(f.type)) out[name] = 2147483647;
    else if (UINT64.has(f.type)) out[name] = 9007199254740991;
    else out[name] = -1;
  }
  return out;
}

export async function buildFixture() {
  const { World } = await import('../../server/src/core/store.ts');
  const { router } = await import('../../server/src/core/router.ts');
  const proto = await import('../../server/src/core/proto.ts');
  const mods = await Promise.all(MODULES.map(([name]) => import(`../../server/src/modules/${name}/index.ts`)));

  // 临时 world 副本目录：默认系统临时目录（体积 = 一份 world.json，用完即删）；需要留证时用 SMOKE_WORLD_DIR 指定。
  const dir = mkdtempSync(join(process.env.SMOKE_WORLD_DIR || tmpdir(), 'hardtime-smoke-'));
  const file = join(dir, 'world.json');
  if (existsSync(new URL('world.json', DATA))) copyFileSync(new URL('world.json', DATA), file);
  const world = new World(file);
  const liveCtxs = new Set();
  const noop = () => {};
  const spawnsFile = new URL('spawns.json', DATA);
  const SPAWNS = existsSync(spawnsFile) ? JSON.parse(readFileSync(spawnsFile, 'utf8')) : {};

  // 89/997 的 takeLastRawIds：生产由 index.ts 的帧解析器从 C2S 原始帧 field1 string 填入并取后清空
  // （index.ts:2978-2987）；冒烟直接调 handler，没有帧解析器，故由 primeRawIds() 按号预置真实值。
  let rawIds = [];
  const takeLastRawIds = () => { const v = rawIds; rawIds = []; return v; };

  // deps 桩：46 个字段全部显式给出「类型正确的空实现」。刻意不复制 index.ts 的业务逻辑——
  // 冒烟只关心 handler 体自身是否崩；但返回值形状必须对（数组/布尔/对象），否则会把
  // 「桩返回 undefined」误报成 handler 的 TypeError。consumeItems 恒 true、addItemToBag 恒 true：
  // 目的只是让「材料/背包充足」的成功分支可达（461/688/53 这类深路径只有成功分支才走到）。
  const deps = {
    world, liveCtxs,
    pushAttrs: noop, enterMapAt: noop, onClientSceneReady: noop,
    ackCode: (ctx, msgId, code, uuid = 0) => { if (code === 0) ctx.ack(msgId, uuid); else ctx.push(msgId, null, code, uuid); },
    countItem: (p, tempId) => (p.items ?? []).filter((i) => i.tempId === tempId).reduce((a, i) => a + (i.count ?? 0), 0),
    consumeItems: () => true,
    pushItemStock: noop, bagItemInfoOf: () => ({}), pushBag0: noop,
    grantFwItem: () => true, addItemToBag: () => true,
    pushMoneyAll: noop, pushGoldAll: noop, equipLvOf: () => 0, revivePlayer: noop, armGuaJiStop: noop,
    motaTickNotice: () => false, grantSignItems: noop, springGrantAwards: () => [],
    broadcastGuildState: noop, ctxsOfPlayer: () => [], addCangPinItem: () => true,
    auctionAll: () => world.auction(), auctionPage: () => ({}), broadcastAuction: noop, b4Commit: noop,
    dailyPush: () => 0, pushRedPoint: noop, pushWalletAll: noop, takeLastRawIds,
    noteColdStart: noop, pushMountInfo: noop, hjViewPlayer: (p) => ({ ...p }), scenePeersOf: () => [],
    pushBuff: noop, hasBuff: () => false, removeBuff: () => false, disperseBuffs: () => 0, hasControlBuff: () => false, loginBatch: { pushExtend: noop, scheduleLoginBatch: noop }, pushFullPlayerSnapshot: noop,
    guildViews: () => [], boughtFund: () => false, springBag0Snapshot: () => [], springPushBag0Spend: noop,
    SPAWNS, PLOT_HOME_MAP: 'm1001', broadcastArenaRank: noop, sceneOthers: () => [],
    // 21G：召唤技能落地（smoke 只验帧可编码，不跑召唤逻辑）
    onSummonCast: noop,
  };
  // 未列字段一律抛错：deps 接口扩了字段而夹具没跟，必须当场红（而不是静默 undefined）。
  const depsGuard = new Proxy(deps, {
    get(t, k) {
      if (k in t || typeof k === 'symbol' || k === 'then') return t[k];
      throw new Error(`[smoke] deps 缺字段 ${String(k)}（core/deps.ts 新增字段后需同步 test/smoke/_harness.mjs）`);
    },
  });
  for (let i = 0; i < MODULES.length; i++) mods[i][MODULES[i][1]](depsGuard);

  // 夹具玩家：优先用存档副本里等级最高的角色（真实 items/mounts/skills/任务状态），空档才新建。
  const players = world.allPlayers();
  let player = players.slice().sort((a, b) => (b.lv ?? 0) - (a.lv ?? 0))[0];
  if (!player) player = world.create({ accountId: 'acc-smoke', name: 'smoke1', race: 1 });
  // 让「资源不足」不再挡住成功分支：钱管够 + 拥有 5000001 坐骑（688 的成功分支前提）。
  player.money = Math.max(Number(player.money ?? 0), 1e9);
  player.gold = Math.max(Number(player.gold ?? 0), 1e9);
  player.mounts = [...new Set([...(player.mounts ?? []), COMMON_STR])];
  player.mountLvs = { ...(player.mountLvs ?? {}) };
  // 997 的「真实值路径」：取 FuWenFuliData 表第一行的真实 id（生产由客户端 C2S_997{str:id} 带上行）。
  // 存档里该角色 fuwen.total=2674，足够越过 finishConditionPars 的进度门槛，能走到领取成功分支。
  const { dspFuliRows } = await import('../../server/src/modules/shared/misc/fwdsp.ts');
  const FULI_ID = dspFuliRows(player)[0]?.id ?? '';
  const pristine = structuredClone(player);

  const restore = () => {
    for (const k of Object.keys(player)) delete player[k];
    Object.assign(player, structuredClone(pristine));
  };

  /** 按号预置 takeLastRawIds 的真实值（89=背包真实 uuid 前 3 个，997=FuWenFuliData 真实 id）。
   *  其它号清空，避免上一号的值泄漏到下一号（生产里每次 C2S 都会重填/清空）。 */
  const primeRawIds = (msgId) => {
    if (msgId === 89) rawIds = (player.items ?? []).map((i) => String(i?.uuid ?? '')).filter(Boolean).slice(0, 3);
    else if (msgId === 997) rawIds = FULI_ID ? [FULI_ID] : [];
    else rawIds = [];
  };

  const makeCtx = () => {
    const frames = [];
    const encodeErrors = [];
    const ctx = {
      ws: { send: noop, readyState: 1 }, connId: 1, peer: '127.0.0.1', accountId: 'acc-smoke', player,
      bagsAnswered: new Set(), monsters: new Map(), drops: new Map(), announced: new Set(),
      px: 50, py: 29, hp: 100, mp: 100, maxHp: 100, playerTimer: null,
      log: noop,
      send(msgId, body, code = 0, uuid = 0) {
        let buf;
        try { buf = proto.encodeResp(msgId, body); }
        catch (e) { encodeErrors.push({ msgId, via: 'send', msg: e.message }); return; }
        frames.push({ msgId, body, code, uuid, via: 'send', buf });
      },
      push(msgId, body, code = 0, uuid = 0) {
        let buf;
        try { buf = proto.encodePush(msgId, body); }
        catch (e) { encodeErrors.push({ msgId, via: 'push', msg: e.message }); return; }
        frames.push({ msgId, body, code, uuid, via: 'push', buf });
      },
      ack(msgId, uuid = 0) { frames.push({ msgId, body: null, code: 0, uuid, via: 'ack', buf: Buffer.alloc(0) }); },
      ackCode(msgId, code, uuid = 0) { if (code === 0) ctx.ack(msgId, uuid); else ctx.push(msgId, null, code, uuid); },
    };
    return { ctx, frames, encodeErrors };
  };

  /** 按变体构造该号的载荷：req 类型缺失（370 个纯推送/无表号）时按「空帧」传 null。 */
  const payloadOf = (msgId, variant) => {
    const name = proto.reqName(msgId);
    if (!name) return null;
    if (variant === 'sparse') return sparseBody(proto.reqType(msgId));
    if (variant === 'boundary') return boundaryBody(proto.reqType(msgId));
    const body = proto.blank(name);
    if (variant === 'common') fillStrings(body, COMMON_STR);
    return body;
  };

  // 临时目录只在进程退出时同步删除：World.save 是 1s debounce，测试跑完可能还挂着定时器；
  // 提前 rm 会让那次 flush 失败并重新排队（无限重试 ⇒ 进程不退出）。exit 钩子里删最稳。
  process.once('exit', () => {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* 临时目录，删不掉不影响结论 */ }
  });

  /** 帧回读：send 用 resp 类型；push 允许回退到 req 类型（与 core/proto.ts 的 encodePush 同口径）。 */
  const decodeFrame = (msgId, buf) => {
    const t = proto.respType(msgId) ?? proto.reqType(msgId);
    if (!t) return null;
    return t.toObject(t.decode(buf), { longs: Number, enums: Number, defaults: false });
  };

  return {
    world, player, routerIds: router.ids(), resolve: (id) => router.get(id),
    payloadOf, makeCtx, restore, primeRawIds, proto, decodeFrame, COMMON_STR, FULI_ID,
  };
}