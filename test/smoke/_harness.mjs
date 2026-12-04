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

/** 载荷变体：protobuf 默认值 + 一组「常见值」（见 COMMON_STR 注释）。 */
export const VARIANTS = ['defaults', 'common'];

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

  // deps 桩：46 个字段全部显式给出「类型正确的空实现」。刻意不复制 index.ts 的业务逻辑——
  // 冒烟只关心 handler 体自身是否崩；但返回值形状必须对（数组/布尔/对象），否则会把
  // 「桩返回 undefined」误报成 handler 的 TypeError。consumeItems 恒 true、addItemToBag 恒 true：
  // 目的只是让「材料/背包充足」的成功分支可达（461/688/53 这类深路径只有成功分支才走到）。
  const deps = {
    world, liveCtxs,
    pushAttrs: noop, enterMapAt: noop,
    ackCode: (ctx, msgId, code, uuid = 0) => { if (code === 0) ctx.ack(msgId, uuid); else ctx.push(msgId, null, code, uuid); },
    countItem: (p, tempId) => (p.items ?? []).filter((i) => i.tempId === tempId).reduce((a, i) => a + (i.count ?? 0), 0),
    consumeItems: () => true,
    pushItemStock: noop, bagItemInfoOf: () => ({}), pushBag0: noop,
    grantFwItem: () => true, addItemToBag: () => true,
    pushMoneyAll: noop, pushGoldAll: noop, equipLvOf: () => 0, revivePlayer: noop, armGuaJiStop: noop,
    motaTickNotice: () => false, grantSignItems: noop, springGrantAwards: () => [],
    broadcastGuildState: noop, ctxsOfPlayer: () => [], addCangPinItem: () => true,
    auctionAll: () => world.auction(), auctionPage: () => ({}), broadcastAuction: noop, b4Commit: noop,
    dailyPush: () => 0, pushRedPoint: noop, pushWalletAll: noop, takeLastRawIds: () => [],
    noteColdStart: noop, pushMountInfo: noop, hjViewPlayer: (p) => ({ ...p }), scenePeersOf: () => [],
    pushBuff: noop, loginBatch: { pushExtend: noop, scheduleLoginBatch: noop }, pushFullPlayerSnapshot: noop,
    guildViews: () => [], boughtFund: () => false, springBag0Snapshot: () => [], springPushBag0Spend: noop,
    SPAWNS, PLOT_HOME_MAP: 'm1001', broadcastArenaRank: noop, sceneOthers: () => [],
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
  const pristine = structuredClone(player);

  const restore = () => {
    for (const k of Object.keys(player)) delete player[k];
    Object.assign(player, structuredClone(pristine));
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
    payloadOf, makeCtx, restore, proto, decodeFrame, COMMON_STR,
  };
}