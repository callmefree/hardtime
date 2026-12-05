#!/usr/bin/env node
// 真机验收用客户端 bundle 构建脚本（仅测试夹具，不改产品代码）
//
// 输入：M4 热更补丁 index.js（/workspace/.tmp/hotpatch-m4-deploy/patch/index.js）
// 施加三处替换，输出可直接 adb push 的 index.js：
//  1) cdnUrl：http://192.168.5.77/Azeroth/Game/subres/ -> http://192.168.1.36:9200/
//     （把美术资源指向本地 CDN 代理，官方域名结构与本地缓存见 docs/real-device-acceptance.md）
//  2) AIManager 挂机监听空指针守卫：d.player.node.on( -> d.player&&d.player.node.on(
//     依据：真机冷启动日志 assets/script/index.js:17:5546 抛 Uncaught Exception，
//     位置正是 AIManager 注册 AUTOMOVE_END 时读 p.player.node，而此时玩家实体尚未创建；
//     cc.EventTarget.emit 不 try/catch，一抛就中断 loginTest 的 ENTER_GAME 回调链，
//     结果永久停在加载页（现象与取证见 docs/real-device-acceptance.md）。
//     该守卫只是让挂机 AI 在实体缺失时跳过注册，不影响登录/进图/协议验收；
//     它掩盖的是客户端自身的时序假设，属测试夹具补丁，必须如实标注。
//  3) MyLog.FORCE_SHOW=!1 -> !0：出厂包 MyLog 静音，enterGameCallBack 与
//     HexGameManager.onMapRendererFinished 的进图标记都走 MyLog.log，不打开则 logcat 永远没有标记。
//
// 退出码：0 = 三处替换全部按预期命中且已写出；1 = 任一替换未命中（上游包变了）。
// 为什么必须硬失败：三处替换都没有闸时，上游一改（FORCE_SHOW 改名 / AIManager 段改名 / CDN 域名变）
// 脚本仍 exit 0 并写出缺补丁的 bundle，下游会拿到「加载页卡死」或「进图判据必然超时」的假现象，
// 排查方向被完全带偏（第 232 轮审计 D9）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
// 第 258 轮：命令行 > RD_BUNDLE_SRC/RD_BUNDLE_OUT 环境变量 > 旧硬编码默认值。
// rd-cycle.sh:27 已按 RD_BUNDLE_SRC 传参，这里补 env 退路让 tools/deliver.sh 与它共用同一工作根。
const SRC = process.argv[2] || process.env.RD_BUNDLE_SRC || '/workspace/.tmp/hotpatch-m4-deploy/patch/index.js';
const OUT = process.argv[3] || process.env.RD_BUNDLE_OUT || '/workspace/.tmp/r230/rd-bundle/index.js';
const die = (msg) => { console.error('RD_BUNDLE_FAIL ' + msg); process.exit(1); };
let s = fs.readFileSync(SRC, 'latin1');

// 1) cdnUrl：两种写法都认（完整赋值语句 或 裸 URL），命中数必须 >= 1
const rep1 = ['O.cdnUrl="http://192.168.5.77/Azeroth/Game/subres/"', 'O.cdnUrl="http://192.168.1.36:9200/"'];
let n1 = 0;
if (s.includes(rep1[0])) { s = s.split(rep1[0]).join(rep1[1]); n1 = 1; }
else if (s.includes('http://192.168.5.77/Azeroth/Game/subres/')) { s = s.split('http://192.168.5.77/Azeroth/Game/subres/').join('http://192.168.1.36:9200/'); n1 = 1; }
else if (s.includes('http://192.168.1.36:9200/')) { n1 = -1; }
if (n1 === 0) die('cdnUrl 未命中且不含本地 CDN 域名（源包域名变了？）');

// 2) AIManager 守卫：严格限定在 AIManager 段内替换，命中数必须恰为 1
const AI_HEAD = 'chunks:///_virtual/AIManager.ts';
const ai = s.indexOf(AI_HEAD);
if (ai < 0) die('未找到 AIManager 段（模块名变了？）');
const aiEnd = s.indexOf('System.register("chunks:///_virtual/', ai + 50);
if (aiEnd <= ai) die('AIManager 段边界缺失（找不到下一个 System.register）');
const aiBody = s.slice(ai, aiEnd);
const hits2 = (aiBody.match(/d\.player\.node\.on\(/g) || []).length;
if (hits2 !== 1) die('AIManager 守卫命中 ' + hits2 + ' 处，应为 1');
s = s.slice(0, ai) + aiBody.split('d.player.node.on(').join('d.player&&d.player.node.on(') + s.slice(aiEnd);

// 3) FORCE_SHOW：同样限定在 MyLog 段内，命中数必须恰为 1
const ML_HEAD = 'chunks:///_virtual/MyLog.ts';
const ml = s.indexOf(ML_HEAD);
if (ml < 0) die('未找到 MyLog 段（模块名变了？）');
const mlEnd = s.indexOf('System.register("chunks:///_virtual/', ml + 50);
if (mlEnd <= ml) die('MyLog 段边界缺失');
const mlBody = s.slice(ml, mlEnd);
const hits3 = mlBody.split('FORCE_SHOW=!1').length - 1;
if (hits3 !== 1) die('FORCE_SHOW=!1 在 MyLog 段命中 ' + hits3 + ' 处，应为 1（出厂包改名？不改则进图判据必然假红）');
const mlNew = mlBody.split('FORCE_SHOW=!1').join('FORCE_SHOW=!0');
s = s.slice(0, ml) + mlNew + s.slice(mlEnd);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const buf = Buffer.from(s, 'latin1');
fs.writeFileSync(OUT, buf);
const md5 = crypto.createHash('md5').update(buf).digest('hex');
console.log('RD_BUNDLE src=' + SRC);
console.log('RD_BUNDLE cdnUrl_replaced=' + n1 + ' aimanager_guard=' + hits2 + ' mylog_force_show=' + hits3);
console.log('RD_BUNDLE out=' + OUT + ' bytes=' + buf.length + ' md5=' + md5);
