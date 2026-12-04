// 第 189 轮 Batch-B1：13 个 C2S 缺失号的纯逻辑模块（9 / 12 / 29 / 30 / 40 / 56 / 57 / 87 / 89 / 123 / 172 / 215 / 314）。
// 第 189 轮 Batch-B1：本文件只做「请求归一化 / 校验 / 载荷形状」三件事，不碰 store 运行态、不 import index.ts，
// 第 189 轮 Batch-B1：唯一的 IO 是首次调用时读取 server/data/config/<Table>.txt 并缓存（与 decompose.ts / cang.ts 同惯例）。
// 第 189 轮 Batch-B1：每个函数上方的注释写明「客户端发送点 / 客户端读取点」，接线细则见 /workspace/.tmp/r189/impl-b1-wiring.md。
import { readFileSync } from 'node:fs';

// 第 189 轮 Batch-B1：配置表分隔符是反引号 U+0060（与 server/src/decompose.ts 的 SEP 一致），行尾是 CRLF。
const SEP = '\u0060';
const CONFIG_DIR = new URL('../../../../data/config/', import.meta.url);

export interface GmTable {
  head: string[];
  data: string[][];
}

// 第 189 轮 Batch-B1：读表统一走这里：行 0 表头、行 1 类型、数据从行 2 起，空行丢弃（与项目其他读表函数一致）。
function readTable(name: string): GmTable {
  const txt = readFileSync(new URL(name, CONFIG_DIR), 'utf8').replace(/\r\n/g, '\n');
  const lines = txt.split('\n');
  const head = (lines[0] ?? '').split(SEP).map((h) => h.trim());
  const data: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) continue;
    data.push(line.split(SEP));
  }
  return { head, data };
}

function colIndex(head: string[], name: string): number {
  return head.findIndex((h) => h.toLowerCase() === name.toLowerCase());
}

function asTable(rows: unknown, name: string): GmTable {
  if (rows && typeof rows === 'object' && Array.isArray((rows as GmTable).head) && Array.isArray((rows as GmTable).data)) {
    return rows as GmTable;
  }
  if (Array.isArray(rows)) {
    // 第 189 轮 Batch-B1：允许传裸数据行；表头列序按真实表头（调用方不给 head 时用内置列序兜底，见各函数）。
    return { head: [], data: rows as string[][] };
  }
  return readTable(name);
}

function toInt(v: unknown, dft = 0): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
  return Number.isFinite(n) ? Math.trunc(n) : dft;
}

// ── 9 IdMsg{str} GM 命令串 ───────────────────────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/GmDlg.ts:1 发 C2S_9，str 是整条命令（"addItem,I0030012,20"）。
// 第 189 轮 Batch-B1：GameData.txt 里同时存在半角 ','、全角 '，'（"clearCD，1"、"addAtt，moveSpeedVal，10000"）
// 第 189 轮 Batch-B1：和分号内联参数（"playerChange;1"、"huanhua;1"），因此三种分隔符都要切。
export interface GmCommand {
  cmd: string;
  args: string[];
}

export function gmParseCommand(str: unknown): GmCommand {
  const raw = typeof str === 'string' ? str.trim() : '';
  if (!raw) return { cmd: '', args: [] };
  const cut = raw.split(/[,，;]/);
  const cmd = (cut[0] ?? '').trim();
  const args = cut.slice(1).map((a) => a.trim()).filter((a) => a !== '');
  return { cmd, args };
}

// 第 189 轮 Batch-B1：GameData.txt 的真实 cmd 列（29 行）按语义分三类：
// 第 189 轮 Batch-B1：readonly = 纯客户端/无状态改动，可直接放行；write = 改玩家或世界状态，调用侧要二次确认；
// 第 189 轮 Batch-B1：danger = 破坏性/不可回滚（清空背包、重置计数、踢人）。表里没有的命令按「默认无害放行」记 readonly。
const GM_DANGER = new Set(['clearItem', 'resetArenaCount', 'kickOneself']);
const GM_WRITE = new Set([
  'addItem', 'addItem1', 'addResource', 'clearCD', 'date', 'lv', 'loot', 'hpChange', 'hpmpfull',
  'refreshBoss', 'hydChange', 'finishOtherTask', 'addAtt', 'addBuff', 'huanhua', 'setArenaScore',
  'playerChange', 'reTask', 'openAllSys', 'setlv', 'wearEquip', 'addDrop', 'setstat', 'setatk',
  // r322 Stage 2：天赋点追加（改玩家状态，不是只读）
  'addtalent',
]);
const GM_READONLY = new Set(['hh', 'hideRed']);

export function gmCommandAllow(cmd: unknown): 'readonly' | 'write' | 'danger' {
  const base = gmParseCommand(cmd).cmd;
  if (GM_DANGER.has(base)) return 'danger';
  if (GM_WRITE.has(base)) return 'write';
  // 第 189 轮 Batch-B1：GM_READONLY 里的与任何未登记的 cmd 都归 readonly（任务要求「默认只读/无害命令放行」）。
  return 'readonly';
}

let _gmCommands: string[] | null = null;
// 第 189 轮 Batch-B1：GameData.txt 的 cmd 基础名（切掉内联参数），给 handler 做「表里没这条命令就不执行」的门禁。
/**
 * 第 190 轮：GM 指令的发令口只对内网/本机开放（按 TCP 对端地址判定）。
 * 判据：127.0.0.0/8、::1、10/8、172.16/12、192.168/16、169.254/16（链路本地）、fe80::/10 与 fc00::/7（IPv6 ULA）。
 * 兼容 IPv4-mapped IPv6（::ffff:192.168.1.5）与空值（空值一律不放行）。
 */
export function gmIsLocalAddr(addr: unknown): boolean {
  let a = String(addr ?? '').trim().toLowerCase();
  if (!a) return false;
  if (a.startsWith('::ffff:')) a = a.slice(7);
  if (a === '::1' || a === 'localhost') return true;
  if (/^127\./.test(a)) return true;
  if (/^10\./.test(a)) return true;
  if (/^192\.168\./.test(a)) return true;
  const m = /^172\.(\d{1,3})\./.exec(a);
  if (m) { const n = Number(m[1]); if (n >= 16 && n <= 31) return true; }
  if (/^169\.254\./.test(a)) return true;
  if (a.includes(':') && /^(fe80|fc|fd)/.test(a)) return true;
  return false;
}

/**
 * v0.1 D2：GM 发令口总开关 + accId 白名单。
 *  - GM_ACCS 逗号分隔；命中即放行，**不受** ALLOW_GM / 对端网段影响（Docker NAT 后自测用）。
 *  - ALLOW_GM=0 关闭网段放行；缺省视为 1，保持本地开发与 189/189 门禁旧行为。
 *  - 网段判据仍走 gmIsLocalAddr（仅内网/本机）。
 */
export function gmAllowed(addr: unknown, accountId: unknown): boolean {
  const acc = String(accountId ?? '').trim();
  if (acc) {
    const list = String(process.env.GM_ACCS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.includes(acc)) return true;
  }
  if (String(process.env.ALLOW_GM ?? '1').trim() === '0') return false;
  return gmIsLocalAddr(addr);
}

export function gmKnownCommands(): string[] {
  if (_gmCommands) return _gmCommands;
  const t = readTable('GameData.txt');
  const i = colIndex(t.head, 'cmd');
  const out: string[] = [];
  for (const r of t.data) {
    const base = gmParseCommand(r[i] ?? '').cmd;
    if (base && !out.includes(base)) out.push(base);
  }
  _gmCommands = out;
  return out;
}

// ── 12 IntMsg{it} 装备页签 ──────────────────────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/RoleZhuangBeiView.ts:1 与 RoleZhuangBeiWxmjView.ts:1 发 C2S_12，
// 第 189 轮 Batch-B1：it = 整理按钮 ? 4 : 0（0 背包 / 4 宠物装备），客户端页签只有 0..6，其余一律非法。
export function gmEquipTabValid(it: unknown): boolean {
  if (typeof it !== 'number' || !Number.isInteger(it)) return false;
  return it >= 0 && it <= 6;
}

// ── 29 IntStrMsg{intValue,strValue} 改名 ────────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/ChangeNameDlg.ts:1 发 C2S_29 {strValue:新名字, intValue:type(0/1)}。
// 第 189 轮 Batch-B1：UserName1Data.txt(1784 行, id/man/woman/firstName) 与 UserName2Data.txt(10604 行, id/man/woman/common)
// 第 189 轮 Batch-B1：是「敏感词库」不是好名库：每一行的姓名列命中就拒绝，不是白名单校验。
let _words: Set<string> | null = null;

export function gmSensitiveWords(): Set<string> {
  if (_words) return _words;
  const set = new Set<string>();
  for (const name of ['UserName1Data.txt', 'UserName2Data.txt']) {
    const t = readTable(name);
    for (const r of t.data) {
      for (let i = 1; i < t.head.length; i++) {
        const w = (r[i] ?? '').trim();
        if (w) set.add(w);
      }
    }
  }
  _words = set;
  return set;
}

export interface GmNameResult {
  ok: boolean;
  reason?: string;
}

// 第 189 轮 Batch-B1：长度按码点计（[...name].length），2..12；不允许空白/逗号/分号/制表/换行；
// 第 189 轮 Batch-B1：命中敏感词 reason=sensitive；existingNames 里已有 reason=dup（调用方传同服角色名快照）。
export function gmNameCheck(strValue: unknown, existingNames: unknown = []): GmNameResult {
  const name = typeof strValue === 'string' ? strValue : '';
  if (!name) return { ok: false, reason: 'empty' };
  const len = [...name].length;
  if (len < 2) return { ok: false, reason: 'too_short' };
  if (len > 12) return { ok: false, reason: 'too_long' };
  if (/[\s,，;；、\t\n\r]/.test(name)) return { ok: false, reason: 'bad_char' };
  if (gmSensitiveWords().has(name.trim())) return { ok: false, reason: 'sensitive' };
  const list = Array.isArray(existingNames) ? existingNames : [];
  if (list.some((n) => typeof n === 'string' && n === name)) return { ok: false, reason: 'dup' };
  return { ok: true };
}

// 第 189 轮 Batch-B1：intValue 只有 0（普通改名）与 1（另一种入口）两种，其他值直接判非法。
export function gmNameTypeValid(intValue: unknown): boolean {
  return intValue === 0 || intValue === 1;
}

// ── 30 IdMsg{str} 礼包兑换码 ────────────────────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/ExchangeGiftCodeDlg.ts:1 发 C2S_30 {str:玩家输入的码}。
// 第 189 轮 Batch-B1：GiftData.txt 表头实测为 id/type/startTime/endTime/buyCondition/buyConditionPars/itemId/gold/limit/
// 第 189 轮 Batch-B1：version/goodId/price/showtvid/name/needSign/index/itemId2/itemId3/limitShare/verNum —— 没有任何
// 第 189 轮 Batch-B1：code/ma/cdkey 列，也就是说这个版本根本没有兑换码表，因此如实返回 no_code_table，不编造码。
export interface GmReward {
  tempId: string;
  count: number;
}

export function gmParseRewards(raw: unknown): GmReward[] {
  const txt = typeof raw === 'string' ? raw : '';
  const out: GmReward[] = [];
  for (const seg of txt.split(';')) {
    const part = seg.split(',');
    const tempId = (part[0] ?? '').trim();
    const count = toInt(part[1], 0);
    if (!tempId || count <= 0) continue;
    out.push({ tempId, count });
  }
  return out;
}

let _giftTable: GmTable | null = null;
function giftTable(): GmTable {
  if (!_giftTable) _giftTable = readTable('GiftData.txt');
  return _giftTable;
}

// 第 189 轮 Batch-B1：码表列判定：列名去分隔符后等于 code/giftcode/cdkey/redeemcode/cardno，或含 code/cdkey。
function giftCodeCol(head: string[]): number {
  const norm = head.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const exact = ['code', 'giftcode', 'cdkey', 'redeemcode', 'cardno', 'giftcdkey'];
  const i = norm.findIndex((h) => exact.includes(h));
  if (i >= 0) return i;
  return norm.findIndex((h) => h.includes('code') || h.includes('cdkey'));
}

export interface GmGiftResult {
  ok: boolean;
  rewards: GmReward[];
  reason?: string;
}

// 第 189 轮 Batch-B1：有码表就当真实码表查（码不区分大小写），奖励取 itemId（+ itemId2/itemId3 非空时）的 "id,count;..." 段。
export function gmGiftCodeCheck(code: unknown, table?: GmTable): GmGiftResult {
  const t = table ?? giftTable();
  const ci = giftCodeCol(t.head);
  if (ci < 0) return { ok: false, rewards: [], reason: 'no_code_table' };
  const key = typeof code === 'string' ? code.trim() : '';
  if (!key) return { ok: false, rewards: [], reason: 'empty' };
  const idx = [ci, colIndex(t.head, 'itemId'), colIndex(t.head, 'itemId2'), colIndex(t.head, 'itemId3')];
  const hit = t.data.find((r) => (r[ci] ?? '').trim().toLowerCase() === key.toLowerCase());
  if (!hit) return { ok: false, rewards: [], reason: 'not_found' };
  const rewards: GmReward[] = [];
  for (const i of [idx[1], idx[2], idx[3]]) {
    if (i < 0) continue;
    rewards.push(...gmParseRewards(hit[i]));
  }
  return { ok: true, rewards };
}

// ── 40 IntStrMsg{intValue,strValue} BUG 反馈 ────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/BugDlg.ts:1 发 C2S_40 {intValue:0(BUG)/1(建议), strValue:正文}，
// 第 189 轮 Batch-B1：客户端自己已拦 <7 字，服务端仍要复核（trim 后 7..2000 字）。
export interface GmFeedbackResult {
  ok: boolean;
  text: string;
  reason?: string;
}

export function gmFeedbackCheck(strValue: unknown): GmFeedbackResult {
  const text = typeof strValue === 'string' ? strValue.trim() : '';
  if (!text) return { ok: false, text, reason: 'empty' };
  const len = [...text].length;
  if (len < 7) return { ok: false, text, reason: 'too_short' };
  if (len > 2000) return { ok: false, text, reason: 'too_long' };
  return { ok: true, text };
}

// 第 189 轮 Batch-B1：intValue 只认 0(BUG)/1(建议)，其他值不写入反馈表（调用侧按非法处理）。
export function gmFeedbackTypeValid(intValue: unknown): boolean {
  return intValue === 0 || intValue === 1;
}

// ── 56 Int2StrMsg{intValue,intValue2,strValue} 装备锁切换 ───────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/EquipTipsBodyBigView.ts:1 与 EquipTipsBodyView.ts:1 发 C2S_56
// 第 189 轮 Batch-B1：{intValue:currIndexX, intValue2:currIndexY, strValue:装备 uuid}。
export interface GmLockReq {
  ok: boolean;
  x: number;
  y: number;
  uuid: string;
  reason?: string;
}

export function gmLockToggleReq(d: any): GmLockReq {
  const src = d && typeof d === 'object' ? d : {};
  const x = toInt(src.intValue, -1);
  const y = toInt(src.intValue2, -1);
  const uuid = typeof src.strValue === 'string' ? src.strValue.trim() : '';
  if (!uuid) return { ok: false, x, y, uuid, reason: 'no_uuid' };
  if (x < 0 || x > 20 || y < 0 || y > 20) return { ok: false, x, y, uuid, reason: 'bad_pos' };
  return { ok: true, x, y, uuid };
}

// ── 57 MoveItemReq 背包内两格交换 ───────────────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/ItemManager.ts:1 static movePosition 发 C2S_57
// 第 189 轮 Batch-B1：{Id:uuid, currIndexX:源 bag 维度, currIndexY:源 slot, tarIndexX:目标 bag, tarIndexY:目标 slot}；
// 第 189 轮 Batch-B1：ItemRecord 的 bag 是维度（ItemConst.ts:1 ItemIndex: pBag 0 / storage 1 / bodyEquip1 2 / bodyEquip2 3 /
// 第 189 轮 Batch-B1：pteEquipBag 4 ...），slot 是格号。存仓（tarIndexY=-1 的哨兵）走 51/52，不在本号。
export interface GmMoveReq {
  uuid: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export interface GmMoveParse {
  ok: boolean;
  req?: GmMoveReq;
  reason?: string;
}

export const GM_POS_MAX = 20;

export function gmMoveParse(d: any): GmMoveParse {
  const src = d && typeof d === 'object' ? d : {};
  const uuid = String(src.Id ?? src.uuid ?? '').trim();
  if (!uuid) return { ok: false, reason: 'no_uuid' };
  const nums = [src.currIndexX, src.currIndexY, src.tarIndexX, src.tarIndexY];
  const vals = nums.map((v) => toInt(v, -999));
  for (const v of vals) {
    if (!Number.isInteger(v) || v < 0 || v > GM_POS_MAX) return { ok: false, reason: 'bad_pos' };
  }
  const req: GmMoveReq = {
    uuid,
    from: { x: vals[0] as number, y: vals[1] as number },
    to: { x: vals[2] as number, y: vals[3] as number },
  };
  if (req.from.x === req.to.x && req.from.y === req.to.y) return { ok: false, req, reason: 'same_pos' };
  return { ok: true, req };
}

export interface GmItemPos {
  uuid: string;
  tempId: string;
  count: number;
  bag: number;
  slot: number;
  currIndexX?: number;
  currIndexY?: number;
}

export interface GmMoveApply {
  items: GmItemPos[];
  moved: boolean;
  changed: Array<{ uuid: string; slot: number }>;
}

// 第 189 轮 Batch-B1：纯函数：浅拷贝数组与元素后交换 slot（目标格有物品就互换成对，没有就单边搬过去），
// 第 189 轮 Batch-B1：入参数组与元素都不被修改；changed 只列真正变动的 uuid+新 slot。
export function gmMoveApply(items: unknown, req: GmMoveReq): GmMoveApply {
  const list = Array.isArray(items) ? items : [];
  const out: GmItemPos[] = list.map((it: any) => {
    const bag = toInt(it?.bag ?? it?.currIndexX, 0);
    const slot = toInt(it?.slot ?? it?.currIndexY, -1);
    return {
      ...(it && typeof it === 'object' ? it : {}),
      uuid: String(it?.uuid ?? ''),
      tempId: String(it?.tempId ?? ''),
      count: toInt(it?.count, 0),
      bag,
      slot,
      currIndexX: bag,
      currIndexY: slot,
    } as GmItemPos;
  });
  const mover = out.find((it) => it.uuid === req.uuid);
  if (!mover) return { items: out, moved: false, changed: [] };
  const from = { x: mover.bag, y: mover.slot };
  const to = req.to;
  if (from.x === to.x && from.y === to.y) return { items: out, moved: false, changed: [] };
  const occupant = out.find((it) => it !== mover && it.bag === to.x && it.slot === to.y);
  const changed: Array<{ uuid: string; slot: number }> = [];
  if (occupant) {
    occupant.bag = from.x;
    occupant.slot = from.y;
    occupant.currIndexX = from.x;
    occupant.currIndexY = from.y;
    changed.push({ uuid: occupant.uuid, slot: occupant.slot });
  }
  mover.bag = to.x;
  mover.slot = to.y;
  mover.currIndexX = to.x;
  mover.currIndexY = to.y;
  changed.unshift({ uuid: mover.uuid, slot: mover.slot });
  return { items: out, moved: true, changed };
}

// ── 87 IdMsgVer{str,verNum} 藏品卡片收集状态 ────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/CangPingShouJiView.ts:1 发 C2S_87 {str:type, verNum:cangpinVerNum}，
// 第 189 轮 Batch-B1：服务端回 S2C_87 CardSjResp{id,num,status,verNum}（HOT 表 87 有 req/resp，旧表两栏都是 "-"）。
// 第 189 轮 Batch-B1：CangPinData.txt 1038 行，type 列是第 13 列（index 12），实测只有两组：type=9 共 868 行、type=10 共 170 行。
export interface GmCardState {
  id: number;
  num: number;
  status: number;
}

export function gmCardCollectState(rows: unknown, typeStr: unknown): GmCardState | null {
  const raw = typeof typeStr === 'string' ? typeStr.trim() : typeof typeStr === 'number' ? String(typeStr) : '';
  if (!/^-?\d+$/.test(raw)) return null;
  const type = Number(raw);
  const t = asTable(rows, 'CangPinData.txt');
  const ti = t.head.length ? colIndex(t.head, 'type') : 12;
  if (ti < 0) return null;
  let num = 0;
  for (const r of t.data) if (toInt(r[ti], -1) === type) num += 1;
  return { id: type, num, status: 0 };
}

// ── 89 IntStrMsgList{list,hdEndTime} 分解预览 ───────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/DecomposeGoodsPreDlg.ts:1 发 C2S_89 {items:uuid[]}（键名是 items，不是 list），
// 第 189 轮 Batch-B1：回调里 t.list.length<=0 就关窗，所以空输入由 handler 回 code=-1，本函数只归一化并给 empty。
// 第 189 轮 Batch-B1：客户端 renderListItem/updateView 读 i.strValue(=tempId) 与 i.intValue(=数量)，
// 第 189 轮 Batch-B1：而 IntStrMsg 的 intValue 是 int32 —— 所以输出行必须是 {strValue:tempId 字符串, intValue:数量数字}。
export interface GmIntStrRow {
  intValue: number;
  strValue: string;
}

export interface GmDecomposeResult {
  rows: GmIntStrRow[];
  empty: boolean;
}

export function gmDecomposeItems(d: any): GmDecomposeResult {
  const src = d && typeof d === 'object' ? d : {};
  const list: unknown[] = Array.isArray(src.items) ? src.items : Array.isArray(src.list) ? src.list : [];
  const agg = new Map<string, number>();
  for (const el of list) {
    let tempId = '';
    let count = 1;
    if (typeof el === 'string') {
      tempId = el.trim();
    } else if (el && typeof el === 'object') {
      const e = el as any;
      const sInt = typeof e.intValue === 'string' ? e.intValue.trim() : '';
      const sStr = typeof e.strValue === 'string' ? e.strValue.trim() : '';
      if (e.id != null || e.tempId != null) {
        tempId = String(e.tempId ?? e.id).trim();
        count = toInt(e.count ?? e.intValue ?? 1, 1);
      } else if (sInt && !/^-?\d+$/.test(sInt)) {
        // 第 189 轮 Batch-B1：请求侧 {intValue:itemId, strValue:count} 形态。
        tempId = sInt;
        count = toInt(sStr || e.count, 1);
      } else if (sStr && !/^-?\d+$/.test(sStr)) {
        tempId = sStr;
        count = toInt(sInt || e.count, 1);
      } else {
        tempId = String(e.intValue ?? e.strValue ?? '').trim();
        count = toInt(e.count, 1);
      }
    }
    if (!tempId) continue;
    if (count <= 0) count = 1;
    agg.set(tempId, (agg.get(tempId) ?? 0) + count);
  }
  const rows: GmIntStrRow[] = [];
  for (const [tempId, count] of agg) rows.push({ strValue: tempId, intValue: count });
  return { rows, empty: rows.length === 0 };
}

// ── 123 DeathInfo 复活变强面板 ──────────────────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/ReliveBianQiangDlg.ts:1 发 C2S_123(null)，服务端回 S2C_123 DeathInfo，
// 第 189 轮 Batch-B1：回调要求 code=0 才 showDieInfo，并且裸读 e.damageInfo[e.damageInfo.length-1].targetId/targetName，
// 第 189 轮 Batch-B1：所以 damageInfo 至少 1 行；proto/hot/gamepb.proto:4090 DamageInfo 的真实字段是
// 第 189 轮 Batch-B1：{time,targetId(string),hurtHPNum(int32),targetName,curHp,type,attackResult,skillId}，没有 damage 字段。
export interface GmDamageInfo {
  time: string;
  targetId: string;
  hurtHPNum: number;
  targetName: string;
  curHp: number;
  type: number;
  attackResult: number;
  skillId: string;
}

export interface GmDeathInfo {
  totalDamage: number;
  overDamage: number;
  skillId: string;
  damageInfo: GmDamageInfo[];
  skillName: string;
}

export function gmDeathSnapshot(lastDeath: any): GmDeathInfo | null {
  if (!lastDeath || typeof lastDeath !== 'object') return null;
  const d = lastDeath as any;
  const total = Math.max(1, toInt(d.totalDamage, 0));
  const skillId = String(d.skillId ?? '');
  const rawList: unknown[] = Array.isArray(d.damageInfo) ? d.damageInfo : [];
  const list: GmDamageInfo[] = [];
  for (const el of rawList) {
    const e = (el && typeof el === 'object' ? el : {}) as any;
    list.push({
      time: String(e.time ?? ''),
      targetId: String(e.targetId ?? ''),
      hurtHPNum: toInt(e.hurtHPNum ?? e.damage, 0),
      targetName: String(e.targetName ?? ''),
      curHp: toInt(e.curHp, 0),
      type: toInt(e.type, 0),
      attackResult: toInt(e.attackResult, 0),
      skillId: String(e.skillId ?? ''),
    });
  }
  if (list.length === 0) {
    // 第 189 轮 Batch-B1：占位行（父任务给的 {targetId:1,damage:totalDamage} 语义），字段名按真实 proto 落地。
    list.push({ time: '', targetId: '1', hurtHPNum: total, targetName: '', curHp: 0, type: 0, attackResult: 0, skillId });
  }
  return {
    totalDamage: total,
    overDamage: Math.max(0, toInt(d.overDamage, 0)),
    skillId,
    damageInfo: list,
    skillName: String(d.skillName ?? ''),
  };
}

// ── 172 IdsMsg 拍卖行服务器类型列表 ────────────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/AuctionManager.ts:1 发 C2S_172(null)，回调 this.severType=t，
// 第 189 轮 Batch-B1：canBuyReq 里裸读 severType.strs，空 repeated 会当场抛错，所以空输入必须兜 ["s1"]。
export function gmAuctionServerIds(serverIds: unknown): string[] {
  const list = Array.isArray(serverIds) ? serverIds : [];
  const out: string[] = [];
  for (const v of list) {
    if (typeof v !== 'string') continue;
    const s = v.trim();
    if (!/^s\d+$/.test(s)) continue;
    if (!out.includes(s)) out.push(s);
  }
  return out.length ? out : ['s1'];
}

// ── 215 IdMsg{str} BOSS 挑战状态 ───────────────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/XiYouBossDlg.ts:1 发 C2S_215 {str:n.id}，n 来自 BossManager.getAllXiYouBoss，
// 第 189 轮 Batch-B1：n.id 就是 xiyoushuaxinData.txt 的 monsterId 键（客户端 T.getData(v.xiyoushuaxinData, n.id)），
// 第 189 轮 Batch-B1：表 32 行、表头 monsterId/name/cost，id 形如 Xy1003101 / BLXy1003101 / Xy_tbc102301；
// 第 189 轮 Batch-B1：cost 形如 "10;10,20,40,50,..."，客户端用 cost[1][refreshTimes] 当刷新花费。
export interface GmBossStatus {
  found: boolean;
  id: number;
  name?: string;
  monsterId?: string;
  refreshCost?: number[];
}

function numericSuffix(s: string): number {
  const m = /(\d+)$/.exec(s);
  return m ? Number(m[1]) : 0;
}

export function gmBossStatus(xiyouRows: unknown, bossIdStr: unknown): GmBossStatus {
  const key = typeof bossIdStr === 'string' ? bossIdStr.trim() : typeof bossIdStr === 'number' ? String(bossIdStr) : '';
  if (!key) return { found: false, id: 0 };
  const t = asTable(xiyouRows, 'xiyoushuaxinData.txt');
  const mi = t.head.length ? colIndex(t.head, 'monsterId') : 0;
  if (mi < 0) return { found: false, id: 0 };
  const ni = t.head.length ? colIndex(t.head, 'name') : 1;
  const ci = t.head.length ? colIndex(t.head, 'cost') : 2;
  const row = t.data.find((r) => (r[mi] ?? '').trim() === key);
  if (!row) return { found: false, id: 0 };
  const rawCost = ci >= 0 ? (row[ci] ?? '').split(';') : [];
  const refreshCost = (rawCost[1] ?? '').split(',').map((x) => toInt(x, 0)).filter((x) => x > 0);
  const out: GmBossStatus = { found: true, id: numericSuffix(key), monsterId: key };
  if (ni >= 0 && row[ni]) out.name = row[ni].trim();
  if (refreshCost.length) out.refreshCost = refreshCost;
  return out;
}

// ── 314 IdMsg{str} 副本扫荡 ────────────────────────────────────────────────
// 第 189 轮 Batch-B1：客户端 client-hot/FubenSweepDlg.ts:1 onBtnClick 发 C2S_314 {str:this.mapId}（refresh(mapId) 由外层带入），
// 第 189 轮 Batch-B1：mapId 必须真在 FubenConfig.txt 里（r316 起为 v115 的 157 行；普通副本是 f1001..f1033 这类 f+数字 id），
// 第 189 轮 Batch-B1：且以 f 开头 —— S_f1001 这类分组行（34 行）不算副本，直接拒。
export interface GmSweepResult {
  ok: boolean;
  mapId: string;
  reason?: string;
}

export function gmSweepCheck(mapIdStr: unknown, fubenRows?: unknown): GmSweepResult {
  const mapId = typeof mapIdStr === 'string' ? mapIdStr.trim() : typeof mapIdStr === 'number' ? String(mapIdStr) : '';
  if (!mapId) return { ok: false, mapId, reason: 'empty' };
  if (!/^f/.test(mapId)) return { ok: false, mapId, reason: 'not_fuben' };
  const t = asTable(fubenRows, 'FubenConfig.txt');
  const idCol = t.head.length ? Math.max(0, colIndex(t.head, 'id')) : 0;
  const hit = t.data.some((r) => (r[idCol] ?? '').trim() === mapId);
  if (!hit) return { ok: false, mapId, reason: 'not_found' };
  return { ok: true, mapId };
}

// ── 自检用：真实读表计数（单测据此证明每个函数读的是真表，不是硬编码） ──────
export interface GmConfigStats {
  gameData: number;
  userName1: number;
  userName2: number;
  sensitiveWords: number;
  cangPin: number;
  xiyou: number;
  fuben: number;
  gift: number;
  giftCodeCol: number;
}

export function gmConfigStats(): GmConfigStats {
  const g = readTable('GameData.txt');
  const u1 = readTable('UserName1Data.txt');
  const u2 = readTable('UserName2Data.txt');
  const cp = readTable('CangPinData.txt');
  const xy = readTable('xiyoushuaxinData.txt');
  const fb = readTable('FubenConfig.txt');
  const gift = giftTable();
  return {
    gameData: g.data.length,
    userName1: u1.data.length,
    userName2: u2.data.length,
    sensitiveWords: gmSensitiveWords().size,
    cangPin: cp.data.length,
    xiyou: xy.data.length,
    fuben: fb.data.length,
    gift: gift.data.length,
    giftCodeCol: giftCodeCol(gift.head),
  };
}
