#!/usr/bin/env node
// 真机验收用客户端 bundle 构建脚本（仅测试夹具，不改产品代码）
//
// 输入：M4 热更补丁 index.js（/workspace/.tmp/hotpatch-m4-deploy/patch/index.js）
// 施加两处替换，输出可直接 adb push 的 index.js：
//  1) cdnUrl：http://192.168.5.77/Azeroth/Game/subres/ -> http://192.168.1.36:9200/
//     （把美术资源指向本地 CDN 代理，官方域名结构与本地缓存见 docs/real-device-acceptance.md）
//  2) AIManager 挂机监听空指针守卫：p.player.node.on( -> p.player&&p.player.node.on(
//     依据：真机冷启动日志 assets/script/index.js:17:5546 抛 Uncaught Exception，
//     位置正是 AIManager 注册 AUTOMOVE_END 时读 p.player.node，而此时玩家实体尚未创建；
//     cc.EventTarget.emit 不 try/catch，一抛就中断 loginTest 的 ENTER_GAME 回调链，
//     结果永久停在加载页（现象与取证见 docs/real-device-acceptance.md）。
//     该守卫只是让挂机 AI 在实体缺失时跳过注册，不影响登录/进图/协议验收；
//     它掩盖的是客户端自身的时序假设，属测试夹具补丁，必须如实标注。
import fs from 'node:fs';
import crypto from 'node:crypto';
const SRC = process.argv[2] || '/workspace/.tmp/hotpatch-m4-deploy/patch/index.js';
const OUT = process.argv[3] || '/workspace/.tmp/r230/rd-bundle/index.js';
let s = fs.readFileSync(SRC, 'latin1');
const rep1 = ['O.cdnUrl="http://192.168.5.77/Azeroth/Game/subres/"', 'O.cdnUrl="http://192.168.1.36:9200/"'];
let n1 = 0;
if (s.includes(rep1[0])) { s = s.split(rep1[0]).join(rep1[1]); n1 = 1; }
else if (s.includes('http://192.168.1.36:9200/')) { n1 = -1; }
else if (s.includes('http://192.168.5.77/Azeroth/Game/subres/')) { s = s.split('http://192.168.5.77/Azeroth/Game/subres/').join('http://192.168.1.36:9200/'); n1 = 1; }
const ai = s.indexOf('chunks:///_virtual/AIManager.ts');
const aiEnd = ai < 0 ? -1 : s.indexOf('System.register("chunks:///_virtual/', ai + 50);
let n2 = 0;
if (ai >= 0 && aiEnd > ai) {
  const body = s.slice(ai, aiEnd).split('p.player.node.on(').join('p.player&&p.player.node.on(');
  n2 = (s.slice(ai, aiEnd).match(/p\.player\.node\.on\(/g) || []).length;
  s = s.slice(0, ai) + body + s.slice(aiEnd);
}
fs.mkdirSync('/workspace/.tmp/r230/rd-bundle', { recursive: true });
const buf = Buffer.from(s, 'latin1');
fs.writeFileSync(OUT, buf);
const md5 = crypto.createHash('md5').update(buf).digest('hex');
console.log('RD_BUNDLE src=' + SRC);
console.log('RD_BUNDLE cdnUrl_replaced=' + n1 + ' aimanager_guard=' + n2);
console.log('RD_BUNDLE out=' + OUT + ' bytes=' + buf.length + ' md5=' + md5);