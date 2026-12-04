// 账号/登录模块（11 个 C2S 号）：登录（1）、创角/选角（2/3）、心跳（5）、握手（7/23）、
// 账号校验（35/38/39/41）、冷启动标记（1344）。
//
// 为什么最后迁：1/3 是进角色主链路，触达几乎所有 push API（属性/背包/任务/红点/场景），
// 其余 13 个模块的 deps 先落地后，这里才能只补 authPlayer / enterRole 两个入口。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
import { type Handler } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { type B4Result } from '../shared/misc/b4misc.ts';
import { dspBindInvite } from '../shared/misc/fwdsp.ts';
import { getMap } from '../../core/maps.ts';
import { pmCrossLogin41 } from '../shared/recharge/paymisc.ts';
import { PLOT_MAP } from '../shared/task/plot.ts';
import { isHot } from '../../core/proto.ts';
import { hgStartType } from '../shared/activity/returnactivity.ts';
import { type PlayerRecord } from '../../core/store.ts';
import { wvMapChangeRes } from '../shared/combat/worldview.ts';

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let PLOT_HOME_MAP = null as unknown as ServerDeps['PLOT_HOME_MAP'];
let ackCode = null as unknown as ServerDeps['ackCode'];
let authPlayer = null as unknown as ServerDeps['authPlayer'];
let b4Commit = null as unknown as ServerDeps['b4Commit'];
let ctxsOfPlayer = null as unknown as ServerDeps['ctxsOfPlayer'];
let enterRole = null as unknown as ServerDeps['enterRole'];
let noteColdStart = null as unknown as ServerDeps['noteColdStart'];
let world = null as unknown as ServerDeps['world'];

const handlers: Record<number, Handler> = {
  1344: (_d, ctx, uuid) => {
    // r314 Stage 1：C2S_1344 是客户端「冷启动」标记 —— 全客户端只有 ReturnActivityManager._init→initEvent
    // 与 GuideManager._init 两个发送点（单例首次 getInstance 时无条件发，重连不重建单例 ⇒ 重连不发；
    // 回归活动面板开合走 1331/1336/1340/1349，不会误发 1344）。官服 32 连接闭环（去重后口径）：
    // 49>0 ⟺ 出现过 1344，且冷启动 1344 在 enterRole 后 +0.4~0.7s 到达。这里只记账不回推 49：
    // 49 的排定在 enterRole 批（见 enterRole 尾部的 Stage 1 块），锚定 1344 到达后 +500ms
    // （官服实测 1344 → 49 = +0.47~0.51s）。
    noteColdStart(ctx, '1344');
    ctx.send(1344, { it: hgStartType() }, 0, uuid);
  },
  7: (_d, ctx) => ctx.log('C2S_7 (无响应类型)'),
  23: (_d, ctx) => ctx.log('C2S_23 (无响应类型)'),

  39: (d, ctx, uuid) => ctx.send(39, { str: String(d?.str ?? '') }, 0, uuid),
  // ---- 第 150 轮：大使馆 DaShiGuan 481/482/483（481 双表、482/483 仅 HOT）----
  1: (d, ctx, uuid) => {
    const accountId = String(d?.accId ?? '');
    // v0.1 D3：ALLOW_ACC 留空=局域网自由建号；非空=仅放行白名单 accId。
    const allowAcc = String(process.env.ALLOW_ACC ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowAcc.length && !allowAcc.includes(accountId)) {
      ctx.log(`auth deny account=${accountId || '-'} (ALLOW_ACC)`);
      return ctx.send(1, null, -4, uuid);
    }
    ctx.accountId = accountId;
    const players = world.listByAccount(accountId);
    // 第 282 轮：兜底救出卡在剧情图的存档。剧情看完（plotDone=2）却仍停在 jq1001 的档
    //   （上次在过场里直接杀进程/断线）在登录时按官方落点拉回出生图，否则那块图没有瓦片，永远黑屏。
    for (const pl of players) {
      if (Number(pl.plotDone) === 2 && String(pl.mapId ?? '') === PLOT_MAP) {
        const home = getMap(PLOT_HOME_MAP);
        pl.mapId = PLOT_HOME_MAP;
        pl.x = Number(home?.x ?? pl.x ?? 0);
        pl.y = Number(home?.y ?? pl.y ?? 0);
        world.save();
        ctx.log(`PLOT FIX stuck plot map player=${pl.id} -> ${PLOT_HOME_MAP} at ${pl.x},${pl.y}`);
      }
    }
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
    // v0.1 D4：新号默认跳过主线剧情（plotDone=2），S2C_3.lookPlot 直接给 2。
    if (process.env.NEW_ROLE_SKIP_PLOT === '1') {
      p.plotDone = 2;
      world.save();
      ctx.log(`NEW ROLE skip plot ${p.id}`);
    }
    // v0.1：1 级新号出生即穿训练用剑 + 小盾牌，否则裸装攻击 10 打不过出生点外的 1 级怪
    //（MuMu 实测 2026-12-03：裸装 100HP 被 3 只鼠人围死）。只在 beta 环境变量开启，不碰 189 门禁。
    if (process.env.NEW_ROLE_STARTER_KIT === '1') {
      p.items.push(
        // 客户端装备背包维度是 pteEquipBag=4（不是 2/3；2/3 是 bodyEquip1/2 已穿页）。
        // 放 bag 4 才会被 C2S_8 it=4 取到并在角色面板「装备」页显示，玩家再点穿。
        { uuid: `kit-w-${p.id}`, tempId: 'E01000001', count: 1, bag: 4, slot: 0 },
        { uuid: `kit-s-${p.id}`, tempId: 'E00000004', count: 1, bag: 4, slot: 1 },
      );
      (p as PlayerRecord & { equipUse?: number }).equipUse = 2;
      world.save();
      ctx.log(`NEW ROLE starter kit ${p.id} weapon=E01000001 shield=E00000004`);
    }
    ctx.log(`created ${p.id} ${p.name} race=${p.race} voc=${p.vocation}`);
    // 第 189 轮 Batch-B3c：创角请求自带邀请码（CreatePlayerReq.yqm），角色建好后落绑定。
    const yqmCode = String((d as { yqm?: unknown })?.yqm ?? '').trim().toUpperCase();
    if (isHot() && yqmCode) {
      const inv = dspBindInvite(p, yqmCode, { players: world.allPlayers() });
      ctx.log(`Invite bind ${p.id} code=${yqmCode} -> ${inv.ok ? 'ok:' + String(inv.invitedBy ?? '') : 'reject ' + String(inv.code ?? '') + ' ' + String(inv.reason ?? '')}`);
    }
    const now = Date.now();
    ctx.send(2, {
      openTime: now, serverTime: now,
      players: world.listByAccount(ctx.accountId).map(authPlayer),
    }, 0, uuid);
  },

  // C2S_3 IdMsg{str: roleId} -> S2C_3 LoginPlayerRes, then the 8 bag replies + S2C_4
  // C2S_3 IdMsg{str: roleId} -> S2C_3 LoginPlayerRes, then the 8 bag replies + S2C_4
  3: (d, ctx, uuid) => {
    const rid = String(d?.str ?? '');
    // 第 189 轮：同一角色还有别的在线连接 → 先发 S2C_37（重连握手，客户端回 C2S_38 全量回放）。
    // 只在登录这条路上发；38 再发 37 会 37→38→37 死循环。
    if (rid && ctxsOfPlayer(rid).some((c) => c !== ctx)) ctx.send(37, wvMapChangeRes(), 0, 0);
    return enterRole(ctx, rid, uuid);
  },
  // C2S_35：断线/切后台恢复握手（ReLoginManager 订阅 S2C_37 code==0 后才发 C2S_38 全量恢复）。
  // 先回 S2C_37 并在新 WS 上补齐 ctx.accountId，不提前 enterRole（避免与紧随其后的 C2S_38 双重进入）。
  35: (d, ctx, uuid) => {
    const rid = String(d?.reconnetUseId || ctx.player?.id || '');
    const p = rid ? world.byId(rid) : undefined;
    if (!p) {
      ctx.log(`RELOGIN 35 reject unknown role=${rid}`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    // v0.1 D3：重连握手必须与存档归属一致，且同样受 ALLOW_ACC 约束；
    // 客户端 d.accId 只用于一致性校验，绝不作为新的身份来源。
    const owner = String(p.accountId ?? '');
    const claim = String(d?.accId ?? '');
    const allowAcc = String(process.env.ALLOW_ACC ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (claim && claim !== owner) {
      ctx.log(`RELOGIN 35 reject account mismatch claim=${claim} owner=${owner}`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    if (allowAcc.length && !allowAcc.includes(owner)) {
      ctx.log(`RELOGIN 35 reject account=${owner} (ALLOW_ACC)`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    if (ctx.accountId && ctx.accountId !== owner) {
      ctx.log(`RELOGIN 35 reject cross-account ${ctx.accountId} -> ${owner}`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    if (!ctx.accountId) ctx.accountId = owner;
    ctx.reconnectRoleId = p.id;
    ctx.log(`RELOGIN 35 ok role=${p.id} ${p.name} conn=#${ctx.connId} -> S2C_37`);
    ctx.send(37, wvMapChangeRes(), 0, 0);
  },
  // C2S_38：ReLoginManager.requestResetData() 回调帧；重放 enterRole(viaReconnect=true，不推 S2C_49) 后再回 ack。
  38: (d, ctx, uuid) => {
    const rid = String(d?.str || ctx.player?.id || ctx.reconnectRoleId || '');
    enterRole(ctx, rid, 0, { viaReconnect: true });
    ackCode(ctx, 38, ctx.player ? 0 : -4, uuid);
  },


  // C2S_22 ReliveReq{type}：客户端复活面板按钮（0=原地复活 / 其他=付费/回城）
  // 客户端 ReliveBianQiangDlg.sendRelive 用 sendMsgCallBack 发，回调按 uuid 匹配，
  // 所以响应必须回显请求 uuid，否则面板不会关闭。
  41: (d, ctx, uuid) => {
    const r = pmCrossLogin41(d, isHot());
    if (!r.ok) { ctx.log('B6 41 reject ' + String(r.reason)); return ackCode(ctx, 41, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ackCode(ctx, 41, 0, uuid);
    ctx.log('B6 41 cross-login ok hot=' + String(isHot()));
  },
};

export function registerAuth(deps: ServerDeps): void {
  PLOT_HOME_MAP = deps.PLOT_HOME_MAP;
  ackCode = deps.ackCode;
  authPlayer = deps.authPlayer;
  b4Commit = deps.b4Commit;
  ctxsOfPlayer = deps.ctxsOfPlayer;
  enterRole = deps.enterRole;
  noteColdStart = deps.noteColdStart;
  world = deps.world;
  registerHandlers(handlers, 'modules/auth.ts');
}
