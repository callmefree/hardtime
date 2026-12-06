// 账号登记表（Batch 16A）：world.json 顶层的 `accounts` 键。
//
// 为什么放 world.json 而不是 SQLite：本服是单进程单文件存档（store.ts 的 World 已是原子写 + 1s debounce），
// 再引入一个数据库只增加部署面（备份/回滚/容器卷），换不来任何收益 —— 全服账号量级是「几十个」。
// 为什么走 HTTP 而不是新开 C2S 号：协议表是官方 1.0.486 冻结数据（proto/hot 由官方包反解），
// 新增号要动 msgmap/proto + 覆盖率门禁（handlers 1065 / sends 1201 基线），而客户端本来就带
// `HttpUtils.requestByPost`（client-hot/HttpUtils.ts:102），登录场景在 WS 建连之前就能发 HTTP。
// 因此注册/校验密码走 `POST /api/account/{register,login}`，与游戏端口同一个 9100。
//
// 密码只存加盐 scrypt 哈希（node:crypto），任何路径都不落明文、不打日志。
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { AccountRecord, PlayerRecord } from './store.ts';

/** 新注册账号的格式：3-16 位字母数字（老账号如 `p1`/`v01` 只走登录，不受此限）。 */
export const ACC_ID_RE = /^[A-Za-z0-9]{3,16}$/;
/** 密码格式：6-32 位，不含空白。 */
export const ACC_PW_MIN = 6;
export const ACC_PW_MAX = 32;
/** 同一账号连续错误上限与锁定时长。 */
export const ACC_MAX_FAILS = 5;
export const ACC_LOCK_MS = 5 * 60 * 1000;

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 } as const;

export type AccCode =
  | 'OK'
  | 'BAD_ACC'
  | 'BAD_PW'
  | 'ACC_EXISTS'
  | 'NO_ACCOUNT'
  | 'WRONG_PW'
  | 'LOCKED'
  | 'BAD_BODY';

export interface AccResult {
  ok: boolean;
  code: AccCode;
  /** 给客户端直接显示的中文提示（客户端不做任何文案映射）。 */
  msg: string;
  accId?: string;
  /** 本次登录是否「老账号首次设密」。 */
  legacyAdopted?: boolean;
  /** 锁定剩余秒数（code=LOCKED 时）。 */
  lockLeftSec?: number;
  /** 还能再错几次（code=WRONG_PW 时）。 */
  triesLeft?: number;
}

const MSG: Record<AccCode, string> = {
  OK: '成功',
  BAD_ACC: '账号格式不对：3-16 位字母或数字',
  BAD_PW: '密码格式不对：6-32 位',
  ACC_EXISTS: '账号已存在',
  NO_ACCOUNT: '账号不存在',
  WRONG_PW: '密码错误',
  LOCKED: '密码错误次数过多，账号已临时锁定',
  BAD_BODY: '请求格式不对',
};

export function accFail(code: AccCode, extra: Partial<AccResult> = {}): AccResult {
  return { ok: false, code, msg: MSG[code], ...extra };
}

/** 账号名归一：去首尾空白。大小写敏感（老存档 accountId 原样比对）。 */
export function normAccId(raw: unknown): string {
  return String(raw ?? '').trim();
}

/** 注册用账号校验（新号必须 3-16 位字母数字）。 */
export function isNewAccId(id: string): boolean {
  return ACC_ID_RE.test(id);
}

/** 登录用账号校验：只要非空、不含 `&`（客户端用 `&` 分隔 账号&角色）、长度 ≤ 32。 */
export function isLoginAccId(id: string): boolean {
  return id.length > 0 && id.length <= 32 && !id.includes('&') && !/\s/.test(id);
}

export function isPassword(pw: string): boolean {
  if (pw.length < ACC_PW_MIN || pw.length > ACC_PW_MAX) return false;
  return !/\s/.test(pw);
}

export function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ?? randomBytes(16).toString('hex');
  const hash = scryptSync(password, Buffer.from(salt, 'hex'), SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, rec: AccountRecord): boolean {
  try {
    const got = scryptSync(password, Buffer.from(rec.salt, 'hex'), SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
    const want = Buffer.from(rec.hash, 'hex');
    if (want.length !== got.length) return false;
    return timingSafeEqual(got, want);
  } catch {
    return false;
  }
}

/** 账号登记表的读写门面：World 提供 `accounts()`（world.json 顶层 `accounts` 键）。 */
export interface AccStore {
  accounts(): Record<string, AccountRecord>;
  save(): void;
  listByAccount(accountId: string): PlayerRecord[];
}

/** 老账号判定：world.json 里已有该 accountId 的角色（v01/v09/p1–p5 等）。 */
export function isLegacyAccount(store: AccStore, accId: string): boolean {
  return store.listByAccount(accId).length > 0;
}

function nowMs(): number { return Date.now(); }

/** 锁定剩余毫秒（0 = 未锁定）。 */
export function lockLeftMs(rec: AccountRecord | undefined, now = nowMs()): number {
  const until = Number(rec?.lockUntil ?? 0);
  return until > now ? until - now : 0;
}

/** 注册：新账号必须 3-16 位字母数字；老账号（已有角色、无密码记录）按「首登设密」放行。 */
export function registerAccount(store: AccStore, rawId: unknown, rawPw: unknown, now = nowMs()): AccResult {
  const accId = normAccId(rawId);
  const password = String(rawPw ?? '');
  if (!isLoginAccId(accId)) return accFail('BAD_ACC');
  if (!isPassword(password)) return accFail('BAD_PW');
  const table = store.accounts();
  const exists = table[accId];
  if (exists) return accFail('ACC_EXISTS');
  const legacy = isLegacyAccount(store, accId);
  // 老账号（如 p1/v01）长度可能不足 3 位，注册通道要放行；全新账号必须过新号格式。
  if (!legacy && !isNewAccId(accId)) return accFail('BAD_ACC');
  const { salt, hash } = hashPassword(password);
  table[accId] = {
    accId, algo: 'scrypt', salt, hash, keylen: SCRYPT.keylen, N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p,
    createdAt: now, updatedAt: now,
    ...(legacy ? { migratedFrom: 'legacy' as const } : {}),
  };
  store.save();
  return { ok: true, code: 'OK', msg: MSG.OK, accId, legacyAdopted: legacy };
}

/** 登录校验（只校验账号/密码，不建 WS、不进角色）。 */
export function loginAccount(store: AccStore, rawId: unknown, rawPw: unknown, now = nowMs()): AccResult {
  const accId = normAccId(rawId);
  const password = String(rawPw ?? '');
  if (!isLoginAccId(accId)) return accFail('BAD_ACC');
  if (!isPassword(password)) return accFail('BAD_PW');
  const table = store.accounts();
  const rec = table[accId];
  if (!rec) {
    // 老账号首登设密：world.json 里有角色但没有密码记录 ⇒ 本次输入的密码就是它的密码。
    if (!isLegacyAccount(store, accId)) return accFail('NO_ACCOUNT');
    const { salt, hash } = hashPassword(password);
    table[accId] = {
      accId, algo: 'scrypt', salt, hash, keylen: SCRYPT.keylen, N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p,
      createdAt: now, updatedAt: now, lastLoginAt: now, migratedFrom: 'legacy',
    };
    store.save();
    return { ok: true, code: 'OK', msg: MSG.OK, accId, legacyAdopted: true };
  }
  const left = lockLeftMs(rec, now);
  if (left > 0) return accFail('LOCKED', { accId, lockLeftSec: Math.ceil(left / 1000) });
  if (!verifyPassword(password, rec)) {
    const fails = Number(rec.failCount ?? 0) + 1;
    rec.failCount = fails;
    rec.updatedAt = now;
    if (fails >= ACC_MAX_FAILS) {
      rec.lockUntil = now + ACC_LOCK_MS;
      rec.failCount = 0;
      store.save();
      return accFail('LOCKED', { accId, lockLeftSec: Math.ceil(ACC_LOCK_MS / 1000) });
    }
    store.save();
    return accFail('WRONG_PW', { accId, triesLeft: ACC_MAX_FAILS - fails });
  }
  rec.failCount = 0;
  rec.lockUntil = 0;
  rec.lastLoginAt = now;
  rec.updatedAt = now;
  store.save();
  return { ok: true, code: 'OK', msg: MSG.OK, accId };
}

/** 供文档/探针枚举：当前已登记（有密码）的账号名。 */
export function listRegistered(store: AccStore): string[] {
  return Object.keys(store.accounts()).sort();
}

/** 供文档/探针枚举：存档里存在角色、但还没设密码的老账号名。 */
export function listLegacyUnclaimed(store: AccStore, players: PlayerRecord[]): string[] {
  const table = store.accounts();
  const out = new Set<string>();
  for (const p of players) {
    const acc = String(p.accountId ?? '');
    if (acc && !table[acc]) out.add(acc);
  }
  return [...out].sort();
}

// ── 登录票据（Batch 16B）────────────────────────────────────────────────────
// 背景：16A 只做了 HTTP 层的密码校验，WS 的 C2S_1 仍只带 accId —— 知道账号名
// 就能伪造登录帧。本批在 HTTP 登录/注册成功时发一张短期票据，C2S_1 原样带回，服务端对
// **已设密**的账号强制验票；未设密的老号仍走首登设密（否则老号会被锁死在门外）。
//
// 票据规则（与 docs/login-account.md §2.3 一致）：
//   · 32 字节 crypto 随机数，hex 64 位；只存在进程内存，不落 world.json、不进日志；
//   · 绑定 accId；5 分钟过期；C2S_1 消费一次即作废（再用 → USED）；
//   · C2S_35 断线重连是同一客户端的续用：登录成功后给 24h 重连窗口，每次重连滑动续期。
//     不给窗口的话，玩家玩超过 5 分钟遇一次网络抖动就会被踢回登录页。
//   · ALLOW_TICKETLESS_LOGIN=1 仅给隔离实例/旧探针用；线上 compose 显式设 0。
export const TICKET_BYTES = 32;
export const TICKET_TTL_MS = 5 * 60 * 1000;
export const TICKET_RECONNECT_MS = 24 * 60 * 60 * 1000;

export type TicketCode = 'OK' | 'NO_TICKET' | 'BAD_TICKET' | 'EXPIRED' | 'USED' | 'WRONG_ACC';
export interface TicketCheck { ok: boolean; code: TicketCode; }

interface TicketRec {
  accId: string;
  expiresAt: number;
  /** 0 = 还没被 C2S_1 用过；非 0 = 已消费（C2S_35 仍可在重连窗口内续用）。 */
  usedAt: number;
  /** 登录成功后开始计时的重连窗口；0 = 尚未登录。 */
  reconnectUntil: number;
}

const LOGIN_TICKETS = new Map<string, TicketRec>();

function pruneTickets(now: number): void {
  for (const [t, rec] of LOGIN_TICKETS) {
    if (Math.max(rec.expiresAt, rec.reconnectUntil) <= now) LOGIN_TICKETS.delete(t);
  }
}

/** 发一张新票（注册成功 / 登录成功）。返回 64 位 hex；调用方只能放进 HTTP 响应，不得写日志。 */
export function issueLoginTicket(accId: string, now = nowMs()): string {
  pruneTickets(now);
  const ticket = randomBytes(TICKET_BYTES).toString('hex');
  LOGIN_TICKETS.set(ticket, { accId, expiresAt: now + TICKET_TTL_MS, usedAt: 0, reconnectUntil: 0 });
  return ticket;
}

function ticketLookup(ticket: unknown, accId: string): { token: string; rec?: TicketRec; code: TicketCode } {
  const token = typeof ticket === 'string' ? ticket : '';
  if (!token) return { token, code: 'NO_TICKET' };
  const rec = LOGIN_TICKETS.get(token);
  if (!rec) return { token, code: 'BAD_TICKET' };
  if (rec.accId !== accId) return { token, rec, code: 'WRONG_ACC' };
  return { token, rec, code: 'OK' };
}

/** C2S_1：一次性消费。未带票/错票/过期/复用/他人票据都返回 ok:false。 */
export function consumeLoginTicket(ticket: unknown, accId: string, now = nowMs()): TicketCheck {
  const { token, rec, code } = ticketLookup(ticket, accId);
  if (code !== 'OK' || !rec) return { ok: false, code };
  if (rec.usedAt) return { ok: false, code: 'USED' };
  if (now >= rec.expiresAt) { LOGIN_TICKETS.delete(token); return { ok: false, code: 'EXPIRED' }; }
  rec.usedAt = now;
  rec.reconnectUntil = now + TICKET_RECONNECT_MS;
  return { ok: true, code: 'OK' };
}

/** C2S_35：同一客户端的重连续用（未消费票按 5 分钟票期；已消费票按 24h 窗口，滑动续期）。 */
export function consumeReconnectTicket(ticket: unknown, accId: string, now = nowMs()): TicketCheck {
  const { token, rec, code } = ticketLookup(ticket, accId);
  if (code !== 'OK' || !rec) return { ok: false, code };
  const until = rec.usedAt ? rec.reconnectUntil : rec.expiresAt;
  if (now >= until) { LOGIN_TICKETS.delete(token); return { ok: false, code: 'EXPIRED' }; }
  if (!rec.usedAt) rec.usedAt = now;
  rec.reconnectUntil = now + TICKET_RECONNECT_MS;
  return { ok: true, code: 'OK' };
}

/** 该账号是否「已设密」——只有这种号才强制验票（老号首登设密前不受影响）。 */
export function accountHasPassword(store: AccStore, accId: string): boolean {
  return !!accId && !!store.accounts()[accId];
}

/** 测试专用开关：仅隔离实例可置 1；线上 compose 显式 0（见 docker/docker-compose.yml）。 */
export function ticketlessLoginAllowed(): boolean {
  return String(process.env.ALLOW_TICKETLESS_LOGIN ?? '') === '1';
}

/** 单测用：清空内存票根（不导出到生产调用点）。 */
export function resetLoginTickets(): void {
  LOGIN_TICKETS.clear();
}

/** 单测/诊断用：当前票根数（不暴露票据内容）。 */
export function loginTicketCount(): number {
  return LOGIN_TICKETS.size;
}
