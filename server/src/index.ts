// Hardtime local server — P1 (single player, local save).
// Speaks the client's WebSocket + protobuf protocol (see docs/p1-login-flow.md).
import { WebSocketServer, WebSocket } from 'ws';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { blankResp, decodeReq, encodeResp, reqName, respName } from './proto.ts';
import { parseC2S, buildS2C } from './frame.ts';
import { applyExp, attrsOf, maxExpOf, statsOf } from './progress.ts';
import { World, type PlayerRecord } from './store.ts';

const PORT = Number(process.env.PORT ?? 9100);
const ROOT = '/workspace/hardtime';
const LOGFILE = process.env.TRAFFIC_LOG ?? join(ROOT, 'captures', `traffic-${Date.now()}.jsonl`);
const WORLDFILE = process.env.WORLD_FILE ?? join(ROOT, 'server', 'data', 'world.json');
mkdirSync(dirname(LOGFILE), { recursive: true });

let nextConnId = 1;
const world = new World(WORLDFILE);
const ts = () => new Date().toISOString().slice(11, 23);

function record(kind: string, msgId: number, uuid: number, code: number | null, payload: Buffer, data: unknown) {
  appendFileSync(LOGFILE, JSON.stringify({
    t: new Date().toISOString(), kind, msgId, uuid, code,
    name: kind === 'c2s' ? reqName(msgId) : respName(msgId),
    hex: payload.toString('hex'), data,
  }) + '\n');
}

/** Attribute ids understood by PlayerData.updateAttr (client-js/NetAttConst.ts). */
const ATT = {
  lv: 20000, exp: 20006, maxExp: 20007,
  money: 10001, gold: 10003,
  maxHp: 18, maxMp: 23, currHp: 24, currMp: 25,
  speed: 32, name: 5013, x: 5001, y: 5002,
} as const;

/** Bags the client asks for right after S2C_3; we answer each with an empty bag. */
const BAG_IDS = [1, 2, 3, 4, 5, 6, 7, 8];

interface Ctx {
  ws: WebSocket;
  connId: number;
  accountId: string;
  player: PlayerRecord | null;
  bagsAnswered: Set<number>;
  extPushed: boolean;
  monsters: Map<string, MonsterState>;
  drops: Map<string, { tId: string; count: number; x: number; y: number }>;
  /** 玩家当前位置（逻辑格），由 C2S_13 MoveReq 更新 */
  px: number;
  py: number;
  hp: number;
  maxHp: number;
  /** 怪物 AI 定时器 */
  aiTimer: NodeJS.Timeout | null;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

interface MonsterState {
  id: string;
  tId: string;
  lv: number;
  hp: number;
  maxHp: number;
  x: number;
  y: number;
  dead: boolean;
}

type Handler = (data: Record<string, unknown> | null, ctx: Ctx, uuid: number) => void;

const authPlayer = (p: PlayerRecord) => ({
  lv: p.lv, race: p.race, vocation: p.vocation, sex: p.sex, id: p.id, name: p.name,
});

const handlers: Record<number, Handler> = {
  // C2S_1 LoginAuthReq -> S2C_1 LoginAuthRes {openTime, serverTime, players[]}
  1: (d, ctx, uuid) => {
    const accountId = String(d?.accId ?? '');
    ctx.accountId = accountId;
    const players = world.listByAccount(accountId);
    const now = Date.now();
    ctx.log(`auth account=${accountId} players=${players.length}`);
    ctx.send(1, { openTime: now, serverTime: now, players: players.map(authPlayer) }, 0, uuid);
  },

  // C2S_5 ping (IdMsg{str}) -> S2C_5 IdMsg{str: server time}; uuid must echo
  5: (_d, ctx, uuid) => ctx.send(5, { str: String(Date.now()) }, 0, uuid),

  // C2S_2 CreatePlayerReq -> S2C_2 LoginAuthRes with the new role list
  2: (d, ctx, uuid) => {
    if (!ctx.accountId) return ctx.send(2, null, -4, uuid);
    const p = world.create({
      accountId: ctx.accountId,
      name: String(d?.name ?? 'hero'),
      race: Number(d?.race ?? 1),
      vocation: Number(d?.vocation ?? 1),
      sex: Number(d?.sex ?? 1),
    });
    ctx.log(`created ${p.id} ${p.name} race=${p.race} voc=${p.vocation}`);
    const now = Date.now();
    ctx.send(2, {
      openTime: now, serverTime: now,
      players: world.listByAccount(ctx.accountId).map(authPlayer),
    }, 0, uuid);
  },

  // C2S_3 IdMsg{str: roleId} -> S2C_3 LoginPlayerRes, then the 8 bag replies + S2C_4
  3: (d, ctx, uuid) => {
    const id = String(d?.str ?? '');
    const p = world.byId(id);
    if (!p) {
      ctx.log(`login for unknown role ${id}`);
      return ctx.send(3, null, -4, uuid);
    }
    ctx.player = p;
    ctx.bagsAnswered.clear();
    ctx.log(`enter role ${p.id} ${p.name}`);
    ctx.send(3, {
      ...(blankResp(3) ?? {}),
      lv: p.lv, race: p.race, vocation: p.vocation, sex: p.sex,
      // PlayerData.init 用 name.split(".") 取 [1] 作为显示名，所以必须带前缀段
      id: p.id, name: `.${p.name}`, vipLv: 0,
      attrs: [
        { key: ATT.lv, value: String(p.lv) },
        { key: ATT.exp, value: String(p.exp) },
        { key: ATT.maxExp, value: '100' },
        { key: ATT.maxHp, value: '100' },
        { key: ATT.maxMp, value: '50' },
        { key: ATT.currHp, value: '100' },
        { key: ATT.currMp, value: '50' },
        { key: ATT.speed, value: '200' },
        { key: ATT.name, value: p.name },
      ],
      backageNum: 60,
      currencies: [
        { key: ATT.money, value: String(p.money) },
        { key: ATT.gold, value: String(p.gold) },
      ],
      mapId: String(p.mapId), mapX: p.mapX, mapY: p.mapY,
      group: 0, gm: 0, buffs: [],
      roleCreateTime: String(p.createdAt), serverId: 1,
    }, 0, uuid);
    // 真实服在角色登录后立刻下发扩展数据；客户端收到 S2C_3 后马上发 8 次 C2S_8，
    // 若 S2C_4 排在背包之后，背包初始化路径会因外观/技能数据缺失而崩溃。
    ctx.bagsAnswered.clear();
    pushExtend(ctx);
  },

  // C2S_8 IntMsg{it: bagId} -> S2C_8 ItemsResp (empty bag for now)
  8: (d, ctx, uuid) => {
    const it = Number(d?.it ?? 0);
    ctx.bagsAnswered.add(it);
    // weidu 0 = 主背包；其余（装备包/仓库/...）先回空表
    const items = it === 0 && ctx.player
      ? ctx.player.items.map((it2, i) => ({
          tempId: it2.tempId,
          uuid: it2.uuid,
          count: it2.count,
          createTime: String(ctx.player!.createdAt),
          // initItemInfo 用 itemsInfo[currIndexX][currIndexY] 存放，
          // 所以 currIndexX 是背包维度、currIndexY 才是格子序号
          currIndexX: it,
          currIndexY: i,
          tarIndexX: it,
          tarIndexY: i,
          isBind: 0,
          isLock: 0,
          itemLv: 1,
          zhanli: 0,
        }))
      : [];
    ctx.send(8, { weidu: it, items }, 0, uuid);
    if (ctx.bagsAnswered.size >= BAG_IDS.length && !ctx.extPushed) pushExtend(ctx);
  },

  // C2S_55 PickMsg{uuid[]}：拾取地面掉落。回包 uuid 是「还没捡起来的」，空数组表示全捡完。
  55: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const want = (Array.isArray(d?.uuid) ? d.uuid : []) as string[];
    const addList: Record<string, unknown>[] = [];
    for (const id of want) {
      const drop = ctx.drops.get(id);
      if (!drop) continue;
      ctx.drops.delete(id);
      let rec = p.items.find((it) => it.tempId === drop.tId);
      let slot = p.items.findIndex((it) => it.tempId === drop.tId);
      if (rec) rec.count += drop.count;
      else {
        rec = { uuid: id, tempId: drop.tId, count: drop.count };
        p.items.push(rec);
        slot = p.items.length - 1;
      }
      addList.push({
        tempId: rec.tempId, uuid: rec.uuid, count: rec.count,
        createTime: String(p.createdAt),
        // currIndexX = 背包维度(0=主背包)，currIndexY = 格子序号
        currIndexX: 0, currIndexY: slot, tarIndexX: 0, tarIndexY: slot,
        isBind: 0, isLock: 0, itemLv: 1, zhanli: 0,
      });
    }
    world.save();
    ctx.send(55, { uuid: [] }, 0, uuid);
    if (addList.length) ctx.send(10, { addList, delList: [], uptList: [], operate: 1 }, 0, 0);
  },

  // C2S_13/14 MoveReq：客户端权威移动，这里只记录坐标给怪物 AI 用
  13: (d, ctx) => {
    const pts = (d?.points ?? []) as any[];
    const last = pts[pts.length - 1];
    if (last && typeof last.x === 'number') { ctx.px = last.x; ctx.py = last.y; }
  },
  14: (d, ctx) => {
    const pts = (d?.points ?? []) as any[];
    const last = pts[pts.length - 1];
    if (last && typeof last.x === 'number') { ctx.px = last.x; ctx.py = last.y; }
  },

  // C2S_111 ReleaseSkill -> S2C_111 ReleaseSkillResp（伤害与死亡都走 actors）
  111: (d, ctx, uuid) => {
    if (!ctx.player || !d) return;
    const targets = (Array.isArray(d.targetList) && d.targetList.length
      ? d.targetList
      : d.targetId ? [d.targetId] : []) as string[];
    const actors = targets.map((id) => {
      const m = ctx.monsters.get(id);
      if (!m || m.dead) return null;
      const hurt = 10; // TODO: 按玩家攻击/目标防御算
      m.hp = Math.max(0, m.hp - hurt);
      const death = m.hp === 0 ? 1 : 0;
      if (death) m.dead = true;
      return {
        id: m.id,
        death,
        attackResult: 1, // Attack_Result.SUCCESS
        curHp: m.hp,
        hurt,
        dispX: 0,
        dispY: 0,
        status: 1,
        monsterExp: 0,
      };
    }).filter(Boolean);
    ctx.send(111, {
      ...(blankResp(111) ?? {}),
      ...d,
      id: ctx.player.id,
      source: 0,
      time: Date.now(),
      actors,
    }, 0, uuid);
    for (const a of actors as any[]) {
      if (!a.death) continue;
      onMonsterDead(ctx, a.id);
    }
  },
};

/** 学会 1 级技能并把技能放进快捷栏。必须在 S2C_4 建好主界面之后推，否则 UI 读到的是空表。 */
function pushSkills(ctx: Ctx) {
  ctx.send(193, {
    skillList: [{ id: '10004', lv: 1, exp: 0, talentPoint: 0, type: 0, cdTime: 0, releaseNum: 1 }],
  }, 0, 0);
  ctx.send(196, {
    index: 0, currSkillIndex: 0, indexName: '',
    talentList: [],
    skillQuick: [{ index: 0, skillId: '10004' }],
  }, 0, 0);
}

/** 怪物 AI：索敌（3 格内）→ 靠近（一格一跳）→ 相邻就砍。客户端只管播动作。 */
const AI_TICK = 2000;
const AGGRO_RANGE = 5;
const ATTACK_RANGE = 1.6;
const MONSTER_SKILL = '23001001'; // SkillData 里「近身攻击（怪物近身攻击）」
const MONSTER_HIT = 4;

function startMonsterAI(ctx: Ctx) {
  if (ctx.aiTimer) return;
  let busy = false;
  ctx.aiTimer = setInterval(() => {
    if (busy || !ctx.player) return;
    busy = true;
    try { aiStep(ctx); } catch (e) { ctx.log('AI ERROR', (e as Error).message); } finally { busy = false; }
  }, AI_TICK);
}

function aiStep(ctx: Ctx) {
  const p = ctx.player!;
  for (const m of ctx.monsters.values()) {
    if (m.dead) continue;
    const dx = ctx.px - m.x;
    const dy = ctx.py - m.y;
    const dist = Math.hypot(dx, dy);
    if (dist > AGGRO_RANGE) continue;
    if (dist <= ATTACK_RANGE) {
      // 相邻：放一次近身攻击
      ctx.hp = Math.max(0, ctx.hp - MONSTER_HIT);
      if (ctx.hp === 0) ctx.hp = ctx.maxHp; // 简化：死了立刻满血复活（后续接死亡流程）
      ctx.send(111, {
        ...(blankResp(111) ?? {}),
        id: m.id,
        skillId: MONSTER_SKILL,
        source: 0,
        time: Date.now(),
        dir: 0,
        targetId: p.id,
        targetX: 0, targetY: 0,
        actors: [{
          id: p.id, curHp: ctx.hp, hurt: MONSTER_HIT,
          attackResult: 1, status: 1, death: 0,
          dispX: 0, dispY: 0, monsterExp: 0,
        }],
      }, 0, 0);
      continue;
    }
    // 靠近一格（S2C_13 怪物寻路，客户端 addWalkPath + doWalk）
    const step = Math.min(1, dist);
    const nx = Math.round(m.x + (dx / dist) * step);
    const ny = Math.round(m.y + (dy / dist) * step);
    if (nx === m.x && ny === m.y) continue;
    m.x = nx; m.y = ny;
    ctx.send(13, {
      ...(blankResp(13) ?? {}),
      id: m.id,
      mapId: String(p.mapId),
      points: [{ x: nx, y: ny, px: nx * 60, py: -(ny * 60) }],
    }, 0, 0);
  }
}

/** 怪物死亡结算：掉钱 + 给经验 + 8 秒后原地重生。 */
function onMonsterDead(ctx: Ctx, id: string) {
  const m = ctx.monsters.get(id);
  const p = ctx.player;
  if (!m || !p) return;
  // 经验（服务端权威，等级/经验写回本地存档）
  const r = applyExp(p, 10);
  ctx.send(11, { id: p.id, attrs: attrsOf(r, { money: p.money, gold: p.gold }) }, 0, 0);
  if (r.leveled) {
    ctx.maxHp = r.maxHp;
    ctx.hp = r.maxHp;
    ctx.log(`LEVEL UP -> lv ${r.lv} maxHp ${r.maxHp}`);
  }
  // 掉落：一只怪固定掉一份硬肉干
  const dropId = `drop-${id}-${Date.now()}`;
  ctx.drops.set(dropId, { tId: 'I0050001', count: 1, x: m.x, y: m.y });
  ctx.send(18, {
    mapId: String(p.mapId),
    itemList: [{
      uuId: dropId,
      tId: 'I0050001', count: 1, x: m.x, y: m.y,
      canPickup: 1, owner: p.id, protectedTime: '0',
    }],
  }, 0, 0);
  world.save();
  // 重生
  setTimeout(() => {
    if (!ctx.monsters.has(id)) return;
    m.hp = m.maxHp;
    m.dead = false;
    ctx.send(17, {
      monsterMsgList: [{
        id: m.id, tId: m.tId, x: m.x, y: m.y, dir: 4, moveSpeed: 100, lv: m.lv,
        death: 0, canRelive: 0, curHp: String(m.hp), maxHp: String(m.maxHp),
        reliveTime: 0, monsterName: '', group: '', belongTo: '',
        buffs: [], canSeenPlayerIds: [], points: [],
      }],
    }, 0, 0);
  }, 8000);
}

/** 演示用刷怪：地图 m1001 本身没有刷怪点，这里手工塞两只 1 级怪验证战斗链路。 */
const DEMO_MONSTERS = [
  { tId: 'Mb1001003', x: 51, y: 29, hp: 30 },
  { tId: 'Mb1101001', x: 49, y: 30, hp: 30 },
];

function spawnDemoMonsters(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  ctx.monsters.clear();
  for (let i = 0; i < DEMO_MONSTERS.length; i++) {
    const m = DEMO_MONSTERS[i];
    ctx.monsters.set(`demo-m${i + 1}`, {
      id: `demo-m${i + 1}`, tId: m.tId, lv: 1, hp: m.hp, maxHp: m.hp,
      x: m.x, y: m.y, dead: false,
    });
  }
  ctx.send(17, {
    monsterMsgList: DEMO_MONSTERS.map((m, i) => ({
      id: `demo-m${i + 1}`,
      tId: m.tId,
      x: m.x,
      y: m.y,
      dir: 4,
      moveSpeed: 100,
      lv: 1,
      death: 0,
      canRelive: 0,
      curHp: String(m.hp),
      maxHp: String(m.hp),
      reliveTime: 0,
      monsterName: '',
      group: '',
      belongTo: '',
      buffs: [],
      canSeenPlayerIds: [],
      points: [],
    })),
  }, 0, 0);
}

/** Server-initiated S2C_4 LoginPlayerExtendRes: the client enters the map on this. */
function pushExtend(ctx: Ctx) {
  const p = ctx.player;
  if (!p || ctx.extPushed) return;
  ctx.extPushed = true;
  ctx.send(4, {
    ...(blankResp(4) ?? {}),
    bagNum: 60,
    storeNum: 60,
    day: 1,
    crossStatus: 0,
    // 外观管理器按 type 分桶，缺桶会让 getWaiGuanInfoByType 返回 null 并在
    // getShowCfgByType 里对 null 取 length 崩掉
    waiGuans: [
      { type: 0, waiGuan: [] },
      { type: 1, waiGuan: [] },
      { type: 2, waiGuan: [] },
    ],
    // updateSkillPreset 直接取 [0].index，缺元素会 undefined.index
    skillTalentSet: [{ index: 0, skillTalent: [] }],
  }, 0, 0);
  // 客户端要等 S2C_4 处理完才建场景，怪物必须晚一点推
  setTimeout(() => pushSkills(ctx), 800);
  setTimeout(() => spawnDemoMonsters(ctx), 1500);
  setTimeout(() => startMonsterAI(ctx), 2000);
}

const wss = new WebSocketServer({ port: PORT, host: '0.0.0.0' });

wss.on('listening', () => console.log(`${ts()} listening 0.0.0.0:${PORT}  world=${WORLDFILE}`));

wss.on('connection', (ws, req) => {
  const ctx: Ctx = {
    ws, connId: nextConnId++, accountId: '', player: null, bagsAnswered: new Set(),
    monsters: new Map(),
    drops: new Map(),
    px: 50, py: 29, hp: 100, maxHp: 100,
    aiTimer: null,
    log: (...a) => console.log(ts(), `[#${nextConnId - 1}]`, ...a),
    send(msgId, body, code = 0, uuid = 0) {
      let payload: Buffer;
      try {
        payload = encodeResp(msgId, body);
      } catch (e) {
        // 编码失败不能让进程挂掉：打日志、跳过这一帧
        this.log(`!! encode S2C_${msgId} failed:`, (e as Error).message);
        return;
      }
      record('s2c', msgId, uuid, code, payload, body);
      this.log(`-> S2C_${msgId} ${respName(msgId)} code=${code} uuid=${uuid} bytes=${payload.length}`);
      ws.send(buildS2C(msgId, uuid, code, payload));
    },
  };
  ctx.log('CONNECT', req.url, req.socket.remoteAddress);

  ws.on('message', (raw) => {
    const buf = Buffer.from(raw as Buffer);
    let f;
    try {
      f = parseC2S(buf);
    } catch (e) {
      return ctx.log('bad frame', (e as Error).message);
    }
    let data: Record<string, unknown> | null = null;
    try {
      data = decodeReq(f.msgId, f.payload);
    } catch (e) {
      ctx.log(`decode failed msg=${f.msgId}`, (e as Error).message);
    }
    record('c2s', f.msgId, f.uuid, null, f.payload, data);
    // heartbeats are noisy: log them compactly
    if (f.msgId !== 5) {
      ctx.log(`<- C2S_${f.msgId} ${reqName(f.msgId) ?? '??'} uuid=${f.uuid} bytes=${f.payload.length}`,
        data ? JSON.stringify(data) : '');
    }

    const h = handlers[f.msgId];
    if (!h) return ctx.log(`no handler for C2S_${f.msgId}`);
    try {
      h(data, ctx, f.uuid);
    } catch (e) {
      ctx.log(`handler C2S_${f.msgId} threw`, (e as Error).stack);
    }
  });

  ws.on('close', () => {
    if (ctx.aiTimer) { clearInterval(ctx.aiTimer); ctx.aiTimer = null; }
    ctx.log('CLOSE');
  });
  ws.on('error', (e) => ctx.log('ERR', e.message));
});

