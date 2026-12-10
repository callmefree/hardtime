export const LHZQ_BUFF_ID = 'lhzqDun';
export const LHZQ_DURATION_MS = 5000;
/** Inferred: VocationTalentData 25019 only states cap=15% maxHp and 5s duration; 10% of damage dealt follows WoW Soul Leech. */
export const LHZQ_DMG_TO_SHIELD_RATE = 0.1;

export interface LhzqShieldState {
  amount: number;
  expiresAt: number;
  uuid: string;
  timer?: ReturnType<typeof setTimeout>;
}

export interface LhzqCtx {
  player?: { id: string | number } | null;
  send: (msgId: number, body: Record<string, unknown>, flag?: number, seq?: number) => void;
  log?: (msg: string) => void;
  lhzqShield?: LhzqShieldState;
}

function sendLhzqBuff(ctx: LhzqCtx, uuid: string, type: 0 | 1, layer: number, leftMs: number): void {
  const pid = String(ctx.player?.id ?? '');
  ctx.send(112, {
    id: pid,
    buffs: [{
      layer,
      uuid,
      tId: LHZQ_BUFF_ID,
      letfTime: String(Math.max(0, Math.round(leftMs))),
      type,
      skillId: '',
      releaserId: pid,
      skillUUID: '',
      skillEffectId: '',
    }],
  }, 0, 0);
}

/** 23G: 灵魂榨取(25019) — 造成伤害时获得/补充吸收护盾，上限 maxHp * capRate (15%)，刷新 5s 持续时间。 */
export function grantLhzqShield(
  ctx: LhzqCtx,
  hurt: number,
  maxHp: number,
  capRate: number,
  now = Date.now(),
): number {
  if (capRate <= 0 || hurt <= 0 || maxHp <= 0) return 0;
  const cap = Math.max(1, Math.floor(maxHp * capRate));
  const add = Math.max(1, Math.round(hurt * LHZQ_DMG_TO_SHIELD_RATE));
  const prev = ctx.lhzqShield;
  const active = prev && prev.expiresAt > now && prev.amount > 0 ? prev : null;
  if (prev?.timer) clearTimeout(prev.timer);

  const amount = Math.min(cap, (active?.amount ?? 0) + add);
  const uuid = active?.uuid ?? `b-${LHZQ_BUFF_ID}-${now.toString(36)}`;
  const state: LhzqShieldState = {
    amount,
    expiresAt: now + LHZQ_DURATION_MS,
    uuid,
  };
  state.timer = setTimeout(() => {
    if (ctx.lhzqShield !== state) return;
    ctx.lhzqShield = undefined;
    sendLhzqBuff(ctx, uuid, 1, 1, 0);
    ctx.log?.(`BUFF EXPIRE ${LHZQ_BUFF_ID}`);
  }, LHZQ_DURATION_MS);
  if (typeof state.timer.unref === 'function') state.timer.unref();

  ctx.lhzqShield = state;
  sendLhzqBuff(ctx, uuid, 0, amount, LHZQ_DURATION_MS);
  ctx.log?.(`BUFF ADD ${LHZQ_BUFF_ID} ${LHZQ_DURATION_MS}ms shield=${amount}/${cap}`);
  return amount;
}

/** 23G: 灵魂榨取(25019) — 受到伤害时优先扣除护盾，返回实际吸收量与剩余伤害。 */
export function absorbLhzqDamage(
  ctx: LhzqCtx,
  hit: number,
  now = Date.now(),
): { absorbed: number; remainingHit: number } {
  if (hit <= 0) return { absorbed: 0, remainingHit: 0 };
  const state = ctx.lhzqShield;
  if (!state) return { absorbed: 0, remainingHit: hit };
  if (state.expiresAt <= now || state.amount <= 0) {
    if (state.timer) clearTimeout(state.timer);
    ctx.lhzqShield = undefined;
    sendLhzqBuff(ctx, state.uuid, 1, 1, 0);
    return { absorbed: 0, remainingHit: hit };
  }

  const absorbed = Math.min(hit, state.amount);
  state.amount -= absorbed;
  const remainingHit = hit - absorbed;
  if (state.amount <= 0) {
    if (state.timer) clearTimeout(state.timer);
    ctx.lhzqShield = undefined;
    sendLhzqBuff(ctx, state.uuid, 1, 1, 0);
    ctx.log?.(`BUFF BREAK ${LHZQ_BUFF_ID} absorbed=${absorbed}`);
  } else {
    sendLhzqBuff(ctx, state.uuid, 0, state.amount, state.expiresAt - now);
    ctx.log?.(`BUFF ABSORB ${LHZQ_BUFF_ID} absorbed=${absorbed} left=${state.amount}`);
  }
  return { absorbed, remainingHit };
}
