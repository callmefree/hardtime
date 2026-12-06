/** 第 268 轮：真机资源就地代理（HTTP 与游戏 WS 共用同一个端口）。
 *
 * 背景：MuMu 真机只能连到宿主的 22/80/443/7890/9090/9100 这几个端口（9200/9280/9327 这类
 * 自选端口从设备侧一律连不通，实测 SYN 都到不了宿主）。而客户端补丁的 `cdnUrl`/`resDownUrl`
 * 必须指向一个设备能访问的地址，否则进副本时缺地图资源会永久卡在加载条（实测 27%）。
 *
 * 做法：把 `/remote_data/*`、`/remote_res/*` 两类请求就地接在游戏端口上（同 9100），
 *  ① 本地缓存命中 → 直接返回（离线可玩）；
 *  ② 未命中 → 回源官方资源域，边回边落盘（下次命中①）。
 * 这样客户端只需要一个能用的端口，不用再赌 9200 通不通。
 *
 * 环境变量：
 *  - `RES_PROXY_ROOT`  缓存根（默认 /workspace/.tmp/cdnroot）
 *  - `RES_PROXY_OFF=1` 关闭（探针环境不需要时）
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';

const ROOT = path.resolve(process.env.RES_PROXY_ROOT || '/workspace/.tmp/cdnroot');
/** 官方资源域的根（**不含** remote_res/、remote_data/ 这两段——官方真实布局是
 *  `https://<host>/azeroth_res/remote_res/<rel>`，实测 bsy2 的 `…/azeroth_res/remote_res/` 返回 200，
 *  而 `…/azeroth_res/mouse/0.png` 这类少了段的一律 404）。 */
const UPSTREAM_DATA = process.env.RES_PROXY_DATA || 'https://bsy2.highgame.com.cn/azeroth_res';
const UPSTREAM_RES = process.env.RES_PROXY_RES || 'https://bsy2.highgame.com.cn/azeroth_res';
const UPSTREAM_DATA_ALT = process.env.RES_PROXY_DATA_ALT || 'https://cdn.highgame.com.cn/azeroth_res';

/** 配置包版本（第 283 轮）。官方真实链路是「热更配置 → libfilename → config.<libfilename>.json」，
 *  config.ver 只是本地测试兜底，官方 CDN 上早已 404（2026-11-24 实测 NoSuchKey）。
 *  官方 pid=yxmxttap 的 getGameverisonBypid 返回 version=1.0.486 / libfilename=94730，
 *  对应配置包 601 张表（含 UIFanYiData.txt 570,353 B、ScriptFanYiData.txt）；
 *  而兜底版本 031aa 只有 519 张表且没有这两张译文表，于是 UI 全量显示裸 key（UIFANYI000840 等）。
 *  这里直接按官方 libfilename 应答，避免客户端走兜底分支。 */
const CONFIG_VER = process.env.RES_CONFIG_VER || '94730';

const MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.json': 'application/json', '.atlas': 'text/plain', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.bin': 'application/octet-stream', '.ver': 'text/plain', '.txt': 'text/plain',
  '.skel': 'application/octet-stream', '.plist': 'text/xml', '.fnt': 'text/plain',
  '.js': 'application/javascript', '.cconb': 'application/octet-stream',
};

/** 返回该路径的上游候选列表（按序回源，先 bsy2 再 cdn 备用域）。null = 不是资源请求。 */
function upstreamsFor(urlPath: string): string[] | null {
  if (urlPath.startsWith('/remote_data/')) return [UPSTREAM_DATA + urlPath, UPSTREAM_DATA_ALT + urlPath];
  if (urlPath.startsWith('/remote_res/')) return [UPSTREAM_RES + urlPath, UPSTREAM_DATA_ALT + urlPath];
  return null;
}

function localFor(urlPath: string): string | null {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const p = path.normalize(path.join(ROOT, clean));
  if (!p.startsWith(ROOT)) return null;
  return p;
}

function serveFile(res: http.ServerResponse, file: string, req: http.IncomingMessage, urlPath: string): void {
  const stat = fs.statSync(file);
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const range = String(req.headers.range || '');
  if (range.startsWith('bytes=')) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    const start = m && m[1] ? Number(m[1]) : 0;
    const end = m && m[2] ? Number(m[2]) : stat.size - 1;
    res.writeHead(206, {
      'Content-Type': type, 'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Accept-Ranges': 'bytes',
    });
    if (req.method === 'HEAD') return void res.end();
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes' });
  if (req.method === 'HEAD') return void res.end();
  fs.createReadStream(file).pipe(res);
  console.log(`[RES] 200 local ${urlPath} ${stat.size}B`);
}

function fetchUpstream(urls: string[], file: string, res: http.ServerResponse, req: http.IncomingMessage, urlPath: string, depth = 0, tries = 0): void {
  if (depth > 6) { res.writeHead(502); return void res.end('redirect'); }
  const url = urls[0];
  if (!url) {
    console.log(`[RES] 404 upstream-gone ${urlPath}`);
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return void res.end('404');
  }
  const mod = url.startsWith('https:') ? https : http;
  const up = mod.get(url, { timeout: 30000, headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13)' } }, (r) => {
    if (r.statusCode && r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
      r.resume();
      return fetchUpstream([new URL(r.headers.location, url).toString()], file, res, req, urlPath, depth + 1);
    }
    if (r.statusCode !== 200) {
      r.resume();
      // 2026-11-24：官方 CDN 会偶发 404/5xx（同一 URL 前后两次一次 200 一次 404，实测 jq1001 地图瓦片），
      //   每个候选 URL 先原地重试一次再往下游候选走，避免把偶发失败写进客户端缓存（瓦片整块不渲染）。
      if (tries < 1 && !res.headersSent) {
        console.log(`[RES] retry(${r.statusCode}) ${urlPath}`);
        return void setTimeout(() => fetchUpstream(urls, file, res, req, urlPath, depth, tries + 1), 250);
      }
      if (urls.length > 1) return fetchUpstream(urls.slice(1), file, res, req, urlPath, depth + 1);
      console.log(`[RES] ${r.statusCode} upstream ${urlPath}`);
      res.writeHead(r.statusCode === 404 ? 404 : 502, { 'Content-Type': 'text/plain' });
      return void res.end(String(r.statusCode));
    }
    const type = r.headers['content-type'] || MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.part';
    const sink = fs.createWriteStream(tmp);
    r.pipe(res);
    r.pipe(sink);
    const size = Number(r.headers['content-length'] || 0);
    sink.on('finish', () => { try { fs.renameSync(tmp, file); } catch {} console.log(`[RES] 200 upstream ${urlPath} ${size}B`); });
    sink.on('error', () => { try { fs.unlinkSync(tmp); } catch {} });
  });
  up.on('timeout', () => { up.destroy(new Error('timeout')); });
  up.on('error', (e: Error) => {
    if (urls.length > 1 && !res.headersSent) return fetchUpstream(urls.slice(1), file, res, req, urlPath, depth + 1);
    console.log(`[RES] 502 ${urlPath} ${e.message}`);
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('upstream error');
  });
}

/**
 * Batch 16A：非静态资源类接口的挂载点（目前只有 账号接口 /api/account/*）。
 * 资源代理自己不认识这些路径，所以每个请求进来先问一遍；返回 true 表示已被处理。
 */
type ApiHandler = (req: http.IncomingMessage, res: http.ServerResponse) => boolean;
let apiHandler: ApiHandler | null = null;
export function setApiHandler(fn: ApiHandler): void { apiHandler = fn; }

/** 把 /remote_data|remote_res 的静态请求接到 ws 的内部 http.Server 上。 */
export function attachResourceProxy(wss: { _server?: http.Server }): void {
  if (process.env.RES_PROXY_OFF === '1') return;
  const srv = wss._server;
  if (!srv) { console.log('[RES] no http server on wss, proxy disabled'); return; }
  fs.mkdirSync(ROOT, { recursive: true });
  srv.removeAllListeners('request');
  srv.on('request', (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    // Batch 16A：账号接口优先（/api/account/*），命中就不再走资源分支。
    if (apiHandler && apiHandler(req, res)) return;
    const ups = upstreamsFor(urlPath);
    if (!ups) {
      res.writeHead(426, { 'Content-Type': 'text/plain', 'Content-Length': '16' });
      return void res.end('Upgrade Required');
    }
    if (urlPath === '/remote_data/config.ver') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Content-Length': String(Buffer.byteLength(CONFIG_VER)) });
      return void res.end(CONFIG_VER);
    }
    const file = localFor(urlPath);
    if (!file) { res.writeHead(403); return void res.end('forbidden'); }
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return void serveFile(res, file, req, urlPath);
    // v0.1：验收要求「断外网」也能证明快照自洽 —— 缺资源直接 404，绝不回源。
    if (process.env.RES_PROXY_NO_UPSTREAM === '1') {
      console.log(`[RES] 404 offline ${urlPath}`);
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return void res.end('404');
    }
    fetchUpstream(ups, file, res, req, urlPath);
  });
  console.log(`[RES] proxy on (root=${ROOT})`);
}
