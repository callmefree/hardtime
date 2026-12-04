#!/usr/bin/env node
// 第 256 轮：全量验收夹具复位/补给（只作用于被测存档；起服前跑一次，幂等）。
//
// 为什么需要它：全量验收里有 3 类断言依赖「已知初值」，而 world.json 是跨轮复用的活存档，
// 跑过若干轮之后初值会漂移，导致与代码无关的假红（第 256 轮实测两项）：
//   1) xinshou 1182 翻牌：每次翻牌扣 I0120015 ×1（xsFlipCost），票被历史跑测耗尽后
//      服务端按设计拒绝（code=-1），探针的「1182 翻牌 code=0」就红了 —— 逻辑没错，是没票。
//      HANDOVER 纪律「有成本写操作先 GM 补给」在起服前落到存档里，而不是放宽断言。
//   2) guildmine 1982/1981：报名态按周落盘（p.guildMine.week == 本周 weekKey）。
//      本周内先在报名窗口（周一 05:00 → 周六 12:00）跑过一次，之后窗口外的分支再问 1981
//      就会读到 isPlayerSignUp=1，与「窗口外未报名」的断言冲突 ⇒ 每轮起服前把报名态清掉。
// 不修改任何服务端逻辑，也不改探针断言，只把夹具推回可复验的初值。
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { firstFreeSlot } from '../server/src/core/bagslot.ts';

const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) || process.argv[2];
if (!WORLD) { console.log('SEED FAIL 缺少 WORLD 路径'); process.exit(1); }
/** 翻牌票补到多少张：一轮 40 格、探针一轮翻 ~21 张，留两轮余量 */
const FLIP_TICKET = 'I0120015';
const FLIP_WANT = Number(process.env.SEED_FLIP ?? 60);
const ACCOUNTS = (process.env.SEED_ACCOUNTS ?? 'test1,test2').split(',').filter(Boolean);

const data = JSON.parse(readFileSync(WORLD, 'utf8'));
const players = (data.players ?? []).filter((p) => p && ACCOUNTS.includes(String(p.accountId)));
if (!players.length) { console.log('SEED FAIL 存档里没有 ' + ACCOUNTS.join('/')); process.exit(1); }

let added = 0;
let cleared = 0;
for (const p of players) {
  p.items = p.items ?? [];
  const have = p.items.filter((i) => i && i.tempId === FLIP_TICKET).reduce((n, i) => n + Number(i.count ?? 0), 0);
  if (have < FLIP_WANT) {
    const slot = firstFreeSlot(p.items, 0);
    p.items.push({ uuid: 'e2e-xs-' + Date.now().toString(36) + '-' + p.id.slice(-4), tempId: FLIP_TICKET, count: FLIP_WANT - have, bag: 0, slot });
    added += FLIP_WANT - have;
  }
  // 报名态复位：week/awardWeek 同源（gmSigned 看 week，signUpAward 看 awardWeek），cancelWeek/cancelNum 是本周取消次数
  const gm = p.guildMine ?? {};
  if (gm.week || gm.awardWeek || gm.cancelWeek || gm.cancelNum) {
    delete gm.week;
    delete gm.awardWeek;
    delete gm.cancelWeek;
    delete gm.cancelNum;
    p.guildMine = gm;
    cleared += 1;
  }
}

const tmp = WORLD + '.seed.tmp';
writeFileSync(tmp, JSON.stringify(data));
renameSync(tmp, WORLD);
console.log('SEED OK players=' + players.map((p) => p.accountId + ':' + p.id.slice(-4)).join(',') + ' flipTicket+=' + added + ' guildMineReset=' + cleared);
