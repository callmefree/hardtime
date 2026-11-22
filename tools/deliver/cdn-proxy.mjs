#!/usr/bin/env node
// 本地 CDN 代理（第 258 轮入库；原实现散落在 /workspace/.tmp/r230/cdn-proxy.mjs，仓库里没有副本，
// 换机器或清理 /workspace/.tmp 后整条真机链路会假红）。
//
// 作用：真机夹具 bundle 把 cdnUrl 指到 http://<宿主>:9200/，手机来取美术资源时
//   ① 命中本地缓存 → 直接返回（离线也能进图，且抓包稳定）；
//   ② 未命中 → 回源官方资源域，边回边落盘（下次命中①）。
//
// 用法：
//   node tools/deliver/cdn-proxy.mjs [--port 9200] [--root <缓存目录>] [--upstream <回源域名>] [--host 0.0.0.0]
// 环境变量：CDN_PORT / CDN_ROOT / CDN_UPSTREAM / CDN_HOST（默认 9200 / $DELIVER_ROOT/cdn / 官方 bsy2 域名 / 0.0.0.0）
//
// 日志：一行一次请求（LOCAL 命中 / PROXY 回源），由 tools/realdevice/rd-cycle.sh 读行数做「本轮新增请求」判据。
import http from 'http';
import https from 'https';
import fs from 'fs';
import path from 'path';

function argOf(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const ROOT = path.resolve(argOf('root', process.env.CDN_ROOT || (process.env.DELIVER_ROOT || '/workspace/.tmp') + '/cdn'));
const UPSTREAM = (argOf('upstream', process.env.CDN_UPSTREAM || 'https://bsy2.highgame.com.cn/azeroth_res')).replace(/\/+$/, '');
const PORT = Number(argOf('port', process.env.CDN_PORT || 9200));
const HOST = argOf('host', process.env.CDN_HOST || '0.0.0.0');

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.json': 'application/json',
  '.atlas': 'text/plain', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream', '.ver': 'text/plain',
  '.txt': 'text/plain', '.skel': 'application/octet-stream', '.plist': 'text/xml', '.fnt': 'text/plain' };

function localPathFor(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const p = path.normalize(path.join(ROOT, clean));
  if (!p.startsWith(ROOT)) return null; // traversal guard
  return p;
}

function serveLocal(res, file, req) {
  const stat = fs.statSync(file);
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

function fetchUpstream(urlPath, req, res, depth) {
  if (depth > 3) { res.writeHead(502); return res.end('too many redirects'); }
  const u = new URL(UPSTREAM + urlPath);
  const mod = u.protocol === 'https:' ? https : http;
  const up = mod.get(u, { method: req.method === 'HEAD' ? 'HEAD' : 'GET', timeout: 30000 }, (r) => {
    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
      r.resume();
      const loc = r.headers.location;
      const nextPath = loc.startsWith('http') ? loc.replace(/^https?:\/\/[^/]+/, '').replace('/azeroth_res', '') : loc;
      return fetchUpstream(nextPath, req, res, depth + 1);
    }
    const passHeaders = { 'Content-Type': r.headers['content-type'] || 'application/octet-stream' };
    if (r.headers['content-length']) passHeaders['Content-Length'] = r.headers['content-length'];
    res.writeHead(r.statusCode, passHeaders);
    if (r.statusCode !== 200 || req.method === 'HEAD') { r.resume(); return res.end(); }
    const file = localPathFor(urlPath);
    let sink = null;
    if (file) {
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); sink = fs.createWriteStream(file + '.part'); } catch (e) { sink = null; }
    }
    if (!sink) { r.pipe(res); return; }
    sink.on('finish', () => { try { fs.renameSync(file + '.part', file); } catch (e) {} });
    sink.on('error', () => { try { fs.unlinkSync(file + '.part'); } catch (e) {} });
    r.pipe(sink);
    r.pipe(res);
  });
  up.on('timeout', () => { up.destroy(new Error('timeout')); });
  up.on('error', (e) => { console.error('[upstream-error]', urlPath, e.message); if (!res.headersSent) { res.writeHead(502); } res.end('upstream error: ' + e.message); });
}

const server = http.createServer((req, res) => {
  const urlPath = req.url.split('?')[0];
  const file = localPathFor(urlPath);
  const when = new Date().toISOString();
  if (file && fs.existsSync(file) && fs.statSync(file).isFile()) {
    console.log(when, 'LOCAL', req.method, req.url, fs.statSync(file).size);
    return serveLocal(res, file, req);
  }
  console.log(when, 'PROXY', req.method, req.url);
  fetchUpstream(urlPath, req, res, 0);
});
server.listen(PORT, HOST, () => console.log('cdn-proxy listening', HOST + ':' + PORT, 'root=' + ROOT, 'upstream=' + UPSTREAM));
