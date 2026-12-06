// 账号接口的 HTTP 挂载点（Batch 16A）：与游戏 WS 共用 9100 端口。
//
// 路由（只认 POST，body 是 JSON）：
//   POST /api/account/register  {accId, pw, pw2?}  -> 注册新账号 / 老账号首登设密
//   POST /api/account/login     {accId, pw}        -> 校验账号/密码（不建 WS、不进角色）
//   GET  /api/account/ping                          -> 探活（客户端可选）
//
// 为什么不做成 C2S 号：见 core/accounts.ts 文件头（协议表是官方冻结数据，客户端本就带 XHR）。
// 为什么复用 9100：真机只能连宿主这一个口（docs/playground 里 9200/9280/9327 从设备侧 SYN 都到不了）。
import type http from 'node:http';
import { loginAccount, registerAccount, listRegistered, issueLoginTicket, type AccResult } from './accounts.ts';
import type { World } from './store.ts';

/** body 上限：账号+密码 最多几十字节，1KB 足够，防被打大包。 */
const MAX_BODY = 1024;

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(text)),
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

/** 把 AccResult 翻成 HTTP 响应：业务失败一律 200（客户端只读 body.code，非 200 会走 onerror 分支）。 */
function sendResult(res: http.ServerResponse, r: AccResult, ticket = ''): void {
  sendJson(res, 200, {
    ok: r.ok,
    code: r.code,
    msg: r.msg,
    accId: r.accId ?? '',
    legacyAdopted: !!r.legacyAdopted,
    // Batch 16B：成功才发票；票据只在这里出现一次，日志与存档都不落（客户端写回隐藏 txtPar，
    // 官方 onEnterGame 解析后进 PlatformManager.token，C2S_1 原样带回）。
    ...(ticket ? { ticket } : {}),
    ...(r.lockLeftSec !== undefined ? { lockLeftSec: r.lockLeftSec } : {}),
    ...(r.triesLeft !== undefined ? { triesLeft: r.triesLeft } : {}),
  });
}

function readBody(req: http.IncomingMessage, cb: (raw: string) => void): void {
  let size = 0;
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => {
    size += c.length;
    if (size > MAX_BODY) { req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => cb(Buffer.concat(chunks).toString('utf8')));
  req.on('error', () => cb(''));
}

/**
 * 账号接口处理函数。返回 true 表示「这个请求归我」，false 交回资源代理。
 * resproxy 在每个请求的最前面调用它（见 core/resproxy.ts 的 setApiHandler）。
 */
export function accountApiHandler(world: World): (req: http.IncomingMessage, res: http.ServerResponse) => boolean {
  return (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (!urlPath.startsWith('/api/account/')) return false;
    const route = urlPath.slice('/api/account/'.length);
    if (route === 'ping') { sendJson(res, 200, { ok: true, code: 'OK', msg: 'pong' }); return true; }
    if (route !== 'register' && route !== 'login') {
      sendJson(res, 404, { ok: false, code: 'BAD_BODY', msg: '未知接口' });
      return true;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, code: 'BAD_BODY', msg: '只接受 POST' });
      return true;
    }
    readBody(req, (raw) => {
      let body: Record<string, unknown> = {};
      try { body = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch {
        return sendJson(res, 200, { ok: false, code: 'BAD_BODY', msg: '请求格式不对', accId: '' });
      }
      const accId = body.accId;
      const pw = body.pw;
      // 密码明文只在本次调用的内存里，绝不写日志（连长度都不打，避免侧信道噪声）。
      if (route === 'register') {
        const pw2 = body.pw2;
        if (pw2 !== undefined && String(pw2) !== String(pw)) {
          return sendJson(res, 200, { ok: false, code: 'BAD_PW', msg: '两次输入的密码不一致', accId: '' });
        }
        const r = registerAccount(world, accId, pw);
        console.log(`[ACC] register acc=${String(accId ?? '')} -> ${r.code}${r.legacyAdopted ? ' (legacy-adopted)' : ''}`);
        return sendResult(res, r, r.ok && r.accId ? issueLoginTicket(r.accId) : '');
      }
      const r = loginAccount(world, accId, pw);
      // 只记结论与账号名，绝不记密码。
      console.log(`[ACC] login acc=${String(accId ?? '')} -> ${r.code}${r.triesLeft !== undefined ? ' triesLeft=' + r.triesLeft : ''}${r.lockLeftSec !== undefined ? ' lock=' + r.lockLeftSec + 's' : ''}`);
      return sendResult(res, r, r.ok && r.accId ? issueLoginTicket(r.accId) : '');
    });
    return true;
  };
}

/** 启动自检：把当前已登记 / 待迁移的老账号打一行（不带任何密码信息）。 */
export function logAccountSummary(world: World): void {
  const reg = listRegistered(world);
  const table = world.accounts();
  const all = new Set<string>();
  for (const p of world.allPlayers()) {
    const acc = String(p.accountId ?? '');
    if (acc && !table[acc]) all.add(acc);
  }
  console.log(`[ACC] registered=${reg.length} [${reg.join(',')}] legacy-unclaimed=${all.size} [${[...all].sort().join(',')}]`);
}
