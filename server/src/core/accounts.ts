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
