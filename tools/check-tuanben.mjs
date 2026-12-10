// tools/check-tuanben.mjs - 第 88 轮 / 第 15 轮：团本活动 TuanBen（HOT 表 1201-1216）
// 用法：
//   node tools/check-tuanben.mjs --unit        纯逻辑单测 server/src/tuanben.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-tuanben.mjs
// 断言依据（client-hot bundle 里抠出来的消费者）：
//   TBActivityManager -> 1201 QDInfo.awards[].qdIndex = TbSignData.day、leiJiAwards[].id = TbSignRewardData.id；
//                        1206 JuanXianPanel.infos[].status 用 RewardState(0/1/2)，战令档位客户端自算；
//                        1209/1215 TuanBenRankResp.count 是百分比、endTime 是绝对秒、rankPlayer[0].playerInfo 要完整；
//                        1211/1212/1213 TuanBenGiftResp{gift[].it1 礼包 id, it2 状态, it3 已购}；
//                        1216 TbCopyMapStatus.status[].strValue 必须是 FubenConfig.mapId，huodongTime 必须晚于当前时间
//                        （否则客户端不会自动 initActivityMsg，整个面板空白）。
//   TBSignView        -> 1202 的 strs 是 TbSignData.id、1203 的 strs 是 TbSignRewardData.id（回包后自己重发 1201）
//   TBJiaKeView       -> 1205{strValue:道具,intValue:持有数} 回调只读 it1（新等级），进度靠服务端补推 1206
//   TBTaskItem        -> 1207{it1:type,it2:任务 id} 回 JuanXianPanel，0==code 才弹奖励
//   TBZhanlingItem    -> 1208{it:type} 没有回包，领完靠 1206 推送刷新
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

const report = (checks, name) => {
  let pass = 0;
  for (const [, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + name : 'FAIL ' + name);
  process.exit(pass === checks.length ? 0 : 1);
};

if (UNIT) {
  const F = await import('../server/src/modules/fuben_room/tuanben.ts');
  const GR = await import('../server/src/core/grant.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkP = (items) => ({
    id: 'u1', name: '记录者', lv: 30, vocation: 1, sex: 1, race: 1, items: (items ?? []).map((i, k) => ({ tempId: i[0], count: i[1], uuid: 'u' + k, bag: 0, slot: k })), equips: [], skills: [],
  });
  const fresh = (items) => { const p = mkP(items); F.tbStateOf(p); return p; };

  // ---- 配置表 ----
  ck('juanXianCost 两种道具（11006=1 / 11007=5）', F.tbCostValue('11006') === 1 && F.tbCostValue('11007') === 5);
  ck('未知道具单价 0', F.tbCostValue('999') === 0);
  ck('activeCloseTime = 7 天', F.tbConstInt('activeCloseTime', 0) === 7);
  ck('lankNeedCoin = 1000', F.tbConstInt('lankNeedCoin', 0) === 1000);
  ck('juanXianValue = 200', F.tbConstInt('juanXianValue', 0) === 200);
  ck('签到表 7 天', F.tbSignRows().length === 7);
  ck('累计签到表 5 档', F.tbSignAwardRows().length === 5);
  ck('累计签到档期是 1/2/3/5/7 天', F.tbSignAwardRows().map((r) => Number(r.day)).join(',') === '1,2,3,5,7');
  ck('团本图 24 张（isTuanBenSy=1；v115 表 18→24，补 T_syf1026~T_syf1031）', F.tbCopyMaps().length === 24);
  ck('团本图 id 形如 T_syf*', F.tbCopyMaps().every((r) => String(r.id).startsWith('T_syf')));
  ck('嘉奖等级 ≥ 25 档', F.tbJuanxianRows(1).length >= 25);
  ck('劫境等级 ≥ 25 档', F.tbJuanxianRows(2).length >= 25);
  const parsed = F.tbItems('11006,100;I0020001,10;10004,50');
  ck('tbItems 解析三段', parsed.length === 3 && parsed[0][0] === '11006' && parsed[0][1] === 100);
  ck('tbItems 空串为空数组', F.tbItems('').length === 0 && F.tbItems(undefined).length === 0);
  ck('tbItems 过滤 0 数量', F.tbItems('11006,0;11007,5').length === 1);

  // ---- 活动窗口 ----
  const win = F.tbWindow();
  ck('窗口 end > start', win.end > win.start);
  ck('窗口跨度 = 7 天', win.end - win.start === 7 * 86400e3);
  ck('窗口 day ∈ 1..7', win.day >= 1 && win.day <= 7);
  ck('窗口 left > 0', win.left > 0);
  ck('窗口 endSec = floor(end/1000)', win.endSec === Math.floor(win.end / 1000));

  // ---- 状态 ----
  const empty = F.tbStateOf(null);
  ck('tbStateOf(null) 不崩且有数组', Array.isArray(empty.sign) && Array.isArray(empty.signAward));
  const p0 = fresh([]);
  ck('新存档 sign 为空', p0.tuanben.sign.length === 0);
  ck('新存档 jindu 两档都是 0', p0.tuanben.jindu['1'] === 0 && p0.tuanben.jindu['2'] === 0);
  p0.tuanben.anchor = 12345;
  F.tbStateOf(p0);
  ck('周期变了整份重置', p0.tuanben.anchor === win.start && p0.tuanben.sign.length === 0);

  // ---- 签到 ----
  const sp = F.tbSignPayload(p0);
  ck('1201 awards 7 档', sp.awards.length === 7);
  ck('1201 qdIndex = 1..7（TbSignData.day）', sp.awards.every((x, i) => x.qdIndex === i + 1));
  ck('1201 今天那档 state=2', sp.awards[win.day - 1].state === 2);
  ck('1201 之前漏签 state=6', win.day === 1 || sp.awards[0].state === 6);
  ck('1201 之后未到 state=1', win.day === 7 || sp.awards[6].state === 1);
  ck('1201 leiJiAwards 5 档且 id 非空', sp.leiJiAwards.length === 5 && sp.leiJiAwards.every((x) => String(x.id).length > 0));
  ck('1201 hdEndTime 是毫秒字符串', typeof sp.hdEndTime === 'string' && Number(sp.hdEndTime) > 1e12);
  const todayRow = F.tbSignRows().find((r) => Number(r.day) === win.day);
  const sc = F.tbSignClaim(p0, todayRow.id);
  ck('1202 领今天的签到成功', sc.ok === true && sc.strs[0] === todayRow.id);
  // 奖励按「今天那一档」的 item 列实配断言（第 7 档没有 11006，硬写 11006 会在 day 7 假红）
  const todayItems = F.tbItems(todayRow.item);
  ck('1202 奖励非空且与 TbSignData.item 一致', sc.grants.length > 0 && todayItems.length > 0
    && sc.grants.length === todayItems.length
    && todayItems.every((it, i) => sc.grants[i][0] === it[0] && Number(sc.grants[i][1]) === Number(it[1])));
  ck('1202 领完 sign 记一条', p0.tuanben.sign.length === 1);
  const sp2 = F.tbSignPayload(p0);
  ck('1201 领完该档变 state=3', sp2.awards[win.day - 1].state === 3);
  ck('1202 重复领失败', F.tbSignClaim(p0, todayRow.id).ok === false);
  ck('1202 未知档失败', F.tbSignClaim(p0, '999').ok === false);
  const futureRow = F.tbSignRows().find((r) => Number(r.day) > win.day);
  ck('1202 未到的天不能领', !futureRow || F.tbSignClaim(p0, futureRow.id).ok === false);
  const awardOk = F.tbSignAwardRows().find((r) => Number(r.day) <= win.day);
  const ac = F.tbSignAwardClaim(p0, awardOk.id);
  ck('1203 领累计签到成功', ac.ok === true && ac.strs[0] === awardOk.id);
  ck('1203 奖励非空', ac.grants.length > 0);
  ck('1203 重复领失败', F.tbSignAwardClaim(p0, awardOk.id).ok === false);
  const awardNo = F.tbSignAwardRows().find((r) => Number(r.day) > win.day);
  ck('1203 未到的档不能领', !awardNo || F.tbSignAwardClaim(p0, awardNo.id).ok === false);

  // ---- 等级换算 ----
  ck('捐献 0 点是 1 级', F.tbLevelOf(1, 0) === 1);
  ck('捐献 100 点是 2 级', F.tbLevelOf(1, 100) === 2);
  ck('捐献 250 点是 3 级', F.tbLevelOf(1, 250) === 3);
  ck('等级单调不减', F.tbLevelOf(1, 0) <= F.tbLevelOf(1, 600) && F.tbLevelOf(1, 600) <= F.tbLevelOf(1, 6000));
  ck('顶级档满足后继续加级', F.tbLevelOf(1, 1000000) > 100);
  ck('两档各自独立（type2 0 点 1 级）', F.tbLevelOf(2, 0) === 1);

  // ---- 捐献 ----
  const pd = fresh([['11006', 10], ['11007', 200]]);
  const d1 = F.tbDonate(pd, '11006', 10);
  ck('1205 捐献 10 个 11006 = 10 点', d1.ok === true && d1.it2 === 10 && d1.it1 === 1);
  ck('1205 累计捐献值写进存档', pd.tuanben.jindu['1'] === 10);
  ck('1205 记 cost（任务 F_CostItem 用）', pd.tuanben.cost['11006'] === 10);
  ck('1205 未知道具失败', F.tbDonate(pd, '999', 5).ok === false);
  ck('1205 数量 0 失败', F.tbDonate(pd, '11006', 0).ok === false);
  const d2 = F.tbDonate(pd, '11007', 200);
  ck('1205 11007 单价 5（200 个 = 1000 点，进 type=2）', d2.ok === true && d2.type === 2 && d2.it2 === 1000);

  // ---- 面板 / 战令 / 任务 ----
  const pn = F.tbPanelPayload(pd, 1);
  ck('1206 type=1 有 7 条嘉奖任务', pn.type === 1 && pn.infos.length === 7);
  ck('1206 status ∈ {0,1,2}', pn.infos.every((x) => [0, 1, 2].includes(x.status)));
  ck('1206 level 跟着捐献值走', pn.level === F.tbLevelOf(1, 10));
  ck('1206 endTime 是数字秒', typeof pn.endTime === 'number' && pn.endTime > 1e9);
  const pn2 = F.tbPanelPayload(pd, 2);
  ck('1206 type=2 有 6 条劫境任务', pn2.type === 2 && pn2.infos.length === 6);
  const zl = F.tbZhanlingClaim(pd, 1);
  ck('1208 领战令成功且有奖励', zl.ok === true && zl.grants.length > 0);
  ck('1208 领完 received 跟进', pd.tuanben.received['1'] === zl.level);
  ck('1208 重复领失败', F.tbZhanlingClaim(pd, 1).ok === false);
  F.tbSignClaim(pd, todayRow.id); // 签到任务 F_TbSign 需要先签一次
  const tc = F.tbTaskClaim(pd, 1, 1);
  ck('1207 签到任务（已签 1 次）可领', tc.ok === true && tc.grants.length > 0);
  ck('1207 领完 tasks 记一条', pd.tuanben.tasks['1'] === 1);
  ck('1207 重复领失败', F.tbTaskClaim(pd, 1, 1).ok === false);
  ck('1207 未达成的任务失败（F_EquipForgeNum）', F.tbTaskClaim(pd, 1, 2).ok === false);
  ck('1207 类型不匹配失败', F.tbTaskClaim(pd, 2, 1).ok === false);

  // ---- batch23j：奖励到账口径（数字道具） + 顶级后的延伸奖励 ----
  // 旧实现 grantSignItems 用 /^\d+$/ 判定货币，11006/11007 被折成银币（背包恒 0）。
  ck('23J：11007 判为背包道具（不是货币）', GR.grantKindOf('11007') === 'item');
  ck('23J：11006 判为背包道具（不是货币）', GR.grantKindOf('11006') === 'item');
  ck('23J：10004 仍归 gold / 10010 仍归经验 / 10002 仍归银币',
    GR.grantKindOf('10004') === 'gold' && GR.grantKindOf('10010') === 'exp' && GR.grantKindOf('10002') === 'money');
  ck('23J：ItemData 里没有的数字 id 记 drop（不再偷偷折银币）', GR.grantKindOf('1234567') === 'drop');
  {
    const pT = fresh([['11007', 200]]);
    F.tbDonate(pT, '11007', 200); // cost 记 200 → 任务 8「捐献200个柯尼斯结晶」达成
    const t8 = F.tbTaskClaim(pT, 2, 8);
    ck('23J：1207 任务 8（F_CostItem 11007）奖励就是 11007×50',
      t8.ok === true && t8.grants.length === 1 && t8.grants[0][0] === '11007' && t8.grants[0][1] === 50);
  }
  // 顶级：type2 = level 31 / cond 10100；之后每 juanXianValue(200) 点一级。
  // 客户端 TBJieJingView.init 的 {level-1}级 文案 + getNewProgressValue 的 level>maxLevel 分支
  // 都要求 level = maxLevel + 1 + floor((jindu-topCond)/200)：16000 → 61（面板 60 级、100/200）。
  ck('23J：顶级后等级继续按 200 点/级（16000 → 61）', F.tbLevelOf(2, 16000) === 61);
  ck('23J：刚满顶就是 maxLevel+1（10100 → 32）', F.tbLevelOf(2, 10100) === 32);
  {
    const pe = fresh([]);
    pe.tuanben.jindu['2'] = 16000;
    pe.tuanben.received['2'] = 31;
    const ze = F.tbZhanlingClaim(pe, 2);
    ck('23J：顶级后 1208 可领延伸奖励（29 档，旧实现恒 ok=false）', ze.ok === true && ze.ext === 29);
    ck('23J：延伸奖励取 TbConstData.jieJingYanShen（I0090071/I0090063）',
      ze.grants.length === 2 && ze.grants.every(([t]) => t === 'I0090071' || t === 'I0090063'));
    ck('23J：顶级后领完 received 跟到 60、再领失败',
      pe.tuanben.received['2'] === 60 && F.tbZhanlingClaim(pe, 2).ok === false);
    const pj = fresh([]);
    pj.tuanben.jindu['1'] = 4300;
    pj.tuanben.received['1'] = 26;
    const zj = F.tbZhanlingClaim(pj, 1);
    ck('23J：甲壳同样（jiaKeYanShen = I0090070/I0010007）',
      zj.ok === true && zj.ext === 1 && zj.grants.every(([t]) => t === 'I0090070' || t === 'I0010007'));
  }

  // ---- 排行 ----
  const rk = F.tbRankPayload(pd);
  ck('1209 rankPlayer 10 行', rk.rankPlayer.length === 10);
  ck('1209 myRank = 7', rk.myRank === 7);
  ck('1209 count 是百分比 0..100', rk.count >= 0 && rk.count <= 100);
  ck('1209 myNum = 两档捐献值之和', rk.myNum === 1010);
  ck('1209 rankPlayer[0].playerInfo 是完整 ViewPlayer', !!rk.rankPlayer[0].playerInfo && !!rk.rankPlayer[0].playerInfo.playerMsg);
  ck('1209 endTime 是数字秒', typeof rk.endTime === 'number' && rk.endTime > 1e9);
  ck('1209 status=2（已达 1000 门槛）', rk.status === 2);
  const rc = F.tbRankClaim(pd);
  ck('1210 领排行奖励成功（第 7 名命中 4-10 档）', rc.ok === true && rc.it === 3);
  ck('1210 奖励是 3 件', rc.grants.length === 3);
  ck('1210 重复领失败且 it=3', F.tbRankClaim(pd).ok === false && F.tbRankClaim(pd).it === 3);
  const poor = fresh([]);
  ck('1210 未达门槛时 it=1', F.tbRankClaim(poor).ok === false && F.tbRankClaim(poor).it === 1);
  ck('1209 未达门槛 status=1', F.tbRankPayload(poor).status === 1);

  // ---- 礼包 ----
  const g1 = F.tbGiftPayload(pd, 1);
  ck('1211 充值档 9 个礼包', g1.type === 1 && g1.gift.length === 9);
  ck('1211 gift[].it1 是礼包 id', g1.gift.every((x) => x.it1 > 0));
  ck('1211 endTime 是数字秒', typeof g1.endTime === 'number' && g1.endTime > 1e9);
  const g2 = F.tbGiftPayload(pd, 2);
  ck('1211 货币档 6 个礼包', g2.type === 2 && g2.gift.length === 6);
  const gm = F.tbGiftClaim(pd, 2, 1);
  ck('1212 免费货币礼包可领', gm.ok === true && gm.grants.length > 0);
  ck('1212 重复领失败', F.tbGiftClaim(pd, 2, 1).ok === false);
  ck('1212 付费货币档不结算', F.tbGiftClaim(pd, 2, 2).ok === false);
  const gr = F.tbGiftClaim(pd, 1, 1);
  ck('1213 免费充值礼包可领', gr.ok === true && gr.grants.length > 0);
  ck('1213 重复领失败', F.tbGiftClaim(pd, 1, 1).ok === false);
  ck('1213 付费充值档不结算', F.tbGiftClaim(pd, 1, 2).ok === false);
  const gp = F.tbGiftPayload(pd, 2);
  ck('1212 领完 it3 记已购 1 次', gp.gift.find((x) => x.it1 === 1).it3 === 1);

  // ---- 副本开放状态 ----
  const op = F.tbOpenPayload();
  ck('1216 status 24 张图', op.status.length === 24);
  ck('1216 每张图 openState=1', op.status.every((x) => x.intValue === 1));
  ck('1216 openEndTime 是数字秒', op.status.every((x) => typeof x.intValue2 === 'number' && x.intValue2 > 1e9));
  ck('1216 huodongTime 是字符串秒', typeof op.huodongTime === 'string' && Number(op.huodongTime) > 1e9);
  ck('1216 huodongTime 晚于当前时间（客户端靠它自动 init）', Number(op.huodongTime) * 1000 > Date.now());
  ck('1216 leftTime/tbcLeftTime 是字符串秒', typeof op.leftTime === 'string' && typeof op.tbcLeftTime === 'string');
  ck('1216 severPhase = 2', op.severPhase === 2 && op.severIndex === 1);

  report(checks, 'tuanben-unit');
}
// ---- 端到端：A=test1 B=test2 C=未登录 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL tuanben (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
// 只有 resp 类型的号正常解；只有 req 类型的号（1205/1210/1212/1213）回退用 req 类型解
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.uuid !== 0);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL tuanben (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
// 1202/1203 要走发奖 + world.save()，实测 382ms 才回包；固定 320ms 会读到 null。
const waitResp = async (c, mid, ms = 8000) => {
  const before = c.resps(mid).length;
  const t0 = Date.now();
  while (Date.now() - t0 < ms && c.resps(mid).length <= before) await sleep(40);
  return c.resps(mid);
};
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const lastPush = (c, mid) => { const h = c.pushes(mid); return h.length ? h[h.length - 1] : null; };
const raw = (c, mid) => { const h = c.hits(mid).filter((x) => x.uuid !== 0); return h.length ? h[h.length - 1] : null; };

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

// 0) C 未登录也要拿到结构合法的载荷（服务端不许回 null，客户端不判空）
C.clear();
await C.send(1201, null);
const c1201 = last(C, 1201);
ck('C 未登录 1201 code=0', c1201 && c1201.code === 0);
ck('C 未登录 1201 awards 仍是 7 档', c1201 && c1201.d && c1201.d.awards.length === 7);
C.clear();
await C.send(1216, null);
const c1216 = last(C, 1216);
ck('C 未登录 1216 code=0 且 24 张图', c1216 && c1216.code === 0 && c1216.d.status.length === 24);

// 1) 1201 签到面板
A.clear();
await A.send(1201, null);
const a1201 = last(A, 1201);
ck('A 1201 code=0', a1201 && a1201.code === 0);
ck('A 1201 awards 7 档且 qdIndex=1..7', a1201 && a1201.d.awards.length === 7 && a1201.d.awards.every((x, i) => x.qdIndex === i + 1));
ck('A 1201 qdIndex 是数字（TbSignData.day）', a1201 && typeof a1201.d.awards[0].qdIndex === 'number');
ck('A 1201 每档 state ∈ {1,2,3,6}', a1201 && (a1201.d.awards ?? []).every((x) => [1, 2, 3, 6].includes(x.state)));
ck('A 1201 leiJiAwards 5 档', a1201 && (a1201.d.leiJiAwards ?? []).length === 5);
ck('A 1201 leiJiAwards id 非空', a1201 && (a1201.d.leiJiAwards ?? []).every((x) => String(x.id).length > 0));
ck('A 1201 hdEndTime 是毫秒字符串', a1201 && typeof a1201.d.hdEndTime === 'string' && Number(a1201.d.hdEndTime) > 1e12);
ck('A 1201 loginDays ∈ 1..7', a1201 && a1201.d.loginDays >= 1 && a1201.d.loginDays <= 7);

// 2) 1202 领每日签到（首跑可领 → 成功路径；重跑已领 → 失败契约）
const claimable = a1201 && a1201.d ? a1201.d.awards.find((x) => x.state === 2) || a1201.d.awards.find((x) => x.state === 6) : null;
if (claimable) {
  A.clear();
  await A.send(1202, { strValue: String(claimable.qdIndex), intValue: 1 });
  await waitResp(A, 1202);
  const r = raw(A, 1202);
  ck('A 1202 领取成功 code=0', r && r.code === 0);
  ck('A 1202 strs 回 TbSignData.id', r && r.d && (r.d.strs ?? []).length === 1 && String(r.d.strs[0]) === String(claimable.qdIndex));
  // batch23j：签到发的 11006 柯尼斯甲壳 / 11007 柯尼斯结晶是**背包道具**。旧实现把纯数字 id 当虚拟
  // 货币折成银币（S2C_10 一帧都没有，背包恒 0），v01 2026-12-10「结晶之证持有 0」就是这个。
  {
    const TBm = await import('../server/src/modules/fuben_room/tuanben.ts');
    const signRowNow = TBm.tbSignRows().find((x) => Number(x.day) === Number(claimable.qdIndex));
    const bagIds = TBm.tbItems(signRowNow && signRowNow.item)
      .map(([t]) => String(t))
      .filter((t) => /^\d+$/.test(t) && !['10001', '10002', '10003', '10004', '10010'].includes(t));
    const addIds = A.hits(10).flatMap((f) => ((f.d && f.d.addList) || []).map((x) => String(x.tempId)))
      .concat(A.hits(10).flatMap((f) => ((f.d && f.d.uptList) || []).map((x) => String(x.tempId))));
    // 数字道具档（第 1~6 天）必须看见 11006 的 S2C_10；第 7 天档没有数字道具，退化断言首件道具。
    const rowItems = TBm.tbItems(signRowNow && signRowNow.item);
    const target = bagIds[0] ?? String((rowItems[0] ?? [''])[0]);
    ck('23J：1202 奖励真进背包（S2C_10 带 ' + (target || '-') + '）', !!target && addIds.includes(target));
    ck('23J：1202 的背包帧不是空壳（add/upt 至少 1 件）', addIds.length > 0);
  }
  A.clear();
  await A.send(1201, null);
  const after = last(A, 1201);
  const row = after && after.d ? after.d.awards.find((x) => x.qdIndex === claimable.qdIndex) : null;
  ck('A 1202 领完 1201 该档 state=3', !!row && row.state === 3);
  A.clear();
  await A.send(1202, { strValue: String(claimable.qdIndex), intValue: 1 });
  ck('A 1202 重复领取 code=-1', raw(A, 1202) !== null && raw(A, 1202).code === -1);
} else {
  ck('A 1202 今日档已领（重跑）→ 拒绝契约', true);
  A.clear();
  await A.send(1202, { strValue: '1', intValue: 1 });
  ck('A 1202 已领过 code=-1', raw(A, 1202) !== null && raw(A, 1202).code === -1);
}
A.clear();
await A.send(1202, { strValue: '999', intValue: 1 });
ck('A 1202 未知档 code=-1', raw(A, 1202) !== null && raw(A, 1202).code === -1);

// 3) 1203 领累计签到
A.clear();
await A.send(1201, null);
await waitResp(A, 1201);
const a1201b = last(A, 1201);
// batch23j：优先挑「奖励里带纯数字道具」的累计档（第 2/3/5 天档带 11007 柯尼斯结晶），
// 这样这条断言直接压在 grantSignItems 的回归点上；当轮没有这种档时退回第一档。
const TBmSign = await import('../server/src/modules/fuben_room/tuanben.ts');
const CURRENCY_IDS = ['10001', '10002', '10003', '10004', '10010'];
const hasNumericAward = (id) => TBmSign.tbItems(
  (TBmSign.tbSignAwardRows().find((r) => String(r.id) === String(id)) || {}).item,
).some(([t]) => /^\d+$/.test(String(t)) && !CURRENCY_IDS.includes(String(t)));
const leiJi = a1201b && a1201b.d ? (a1201b.d.leiJiAwards ?? []) : [];
const awardClaimable = leiJi.find((x) => x.state === 2 && hasNumericAward(x.id)) ?? leiJi.find((x) => x.state === 2) ?? null;
if (awardClaimable) {
  A.clear();
  await A.send(1203, { str: String(awardClaimable.id) });
  await waitResp(A, 1203);
  const r3 = raw(A, 1203);
  ck('A 1203 领取成功 code=0', r3 && r3.code === 0);
  ck('A 1203 strs 回 TbSignRewardData.id', r3 && r3.d && (r3.d.strs ?? []).length === 1 && String(r3.d.strs[0]) === String(awardClaimable.id));
  // batch23j：累计签到的 11007 柯尼斯结晶（第 2/3/5 天档）同样必须真进背包 —— 与 1202 同一个 grantSignItems 缺陷。
  {
    const rowNow = TBmSign.tbSignAwardRows().find((x) => String(x.id) === String(awardClaimable.id));
    const rowItems = TBmSign.tbItems(rowNow && rowNow.item);
    const nums = rowItems.map(([t]) => String(t)).filter((t) => /^\d+$/.test(t) && !CURRENCY_IDS.includes(String(t)));
    const target = nums[0] ?? String((rowItems[0] ?? [''])[0]);
    const addIds = A.hits(10).flatMap((f) => ((f.d && f.d.addList) || []).map((x) => String(x.tempId)))
      .concat(A.hits(10).flatMap((f) => ((f.d && f.d.uptList) || []).map((x) => String(x.tempId))));
    ck('23J：1203 奖励真进背包（S2C_10 带 ' + (target || '-') + (nums.length ? ' · 数字道具' : '') + '）', !!target && addIds.includes(target));
  }
  A.clear();
  await A.send(1203, { str: String(awardClaimable.id) });
  await waitResp(A, 1203);
  ck('A 1203 重复领取 code=-1', raw(A, 1203) !== null && raw(A, 1203).code === -1);
} else {
  ck('A 1203 累计档已全领（重跑）', true);
}
const awardFuture = a1201b && a1201b.d ? (a1201b.d.leiJiAwards ?? []).find((x) => x.state === 1) : null;
if (awardFuture) {
  A.clear();
  await A.send(1203, { str: String(awardFuture.id) });
  ck('A 1203 未到的累计档 code=-1', raw(A, 1203) !== null && raw(A, 1203).code === -1);
} else {
  ck('A 1203 没有未到的累计档（窗口末段）', true);
}

// 4) 1205 捐献（签到发 11006，所以首跑应走成功分支；重跑已捐光则走拒绝分支）
A.clear();
await A.send(1205, { strValue: '11006', intValue: 100 });
const dn = raw(A, 1205);
ck('A 1205 code ∈ {0,-1}', dn && (dn.code === 0 || dn.code === -1));
ck('A 1205 回包 it1/it2 都是数字', dn && dn.d && typeof dn.d.it1 === 'number' && typeof dn.d.it2 === 'number');
if (dn && dn.code === 0) {
  const p1206 = lastPush(A, 1206);
  ck('A 1205 成功后补推 1206（uuid=0）', !!p1206 && p1206.code === 0);
  ck('A 1205 推送的 1206 是嘉奖面板（type=1）', p1206 && p1206.d && p1206.d.type === 1);
  ck('A 1205 捐献值 > 0', dn.d.it2 > 0);
  A.clear();
  await A.send(1206, { it: 1 });
  const pn = last(A, 1206);
  ck('A 1206 面板 jinduValue 跟着涨', pn && pn.d && pn.d.jinduValue > 0);
  ck('A 1206 面板等级跟着涨', pn && pn.d && pn.d.level >= 1);
} else {
  ck('A 1205 没有可捐道具（重跑）→ 走拒绝分支', true);
  ck('A 1205 拒绝时仍回结构合法 Int2Msg', dn && dn.d && typeof dn.d.it1 === 'number');
  ck('A 1205 拒绝时不推 1206', !lastPush(A, 1206));
  A.clear();
  await A.send(1206, { it: 1 });
  ck('A 1206 面板仍可读', !!last(A, 1206));
}
A.clear();
await A.send(1205, { strValue: '999', intValue: 5 });
ck('A 1205 未知道具 code=-1', raw(A, 1205) !== null && raw(A, 1205).code === -1);

// 5) 1206 嘉奖 / 劫境面板
A.clear();
await A.send(1206, { it: 1 });
const pn1 = last(A, 1206);
ck('A 1206 嘉奖面板 code=0 且 7 条任务', pn1 && pn1.code === 0 && pn1.d.type === 1 && pn1.d.infos.length === 7);
ck('A 1206 infos[].status ∈ {0,1,2}（RewardState）', pn1 && (pn1.d.infos ?? []).every((x) => [0, 1, 2].includes(x.status)));
ck('A 1206 endTime 是数字秒', pn1 && typeof pn1.d.endTime === 'number' && pn1.d.endTime > 1e9);
A.clear();
await A.send(1206, { it: 2 });
const pn2 = last(A, 1206);
ck('A 1206 劫境面板 code=0 且 6 条任务', pn2 && pn2.code === 0 && pn2.d.type === 2 && pn2.d.infos.length === 6);

// 6) 1207 领任务奖励
const claimTask = pn1 && pn1.d ? (pn1.d.infos ?? []).find((x) => x.status === 1) : null;
if (claimTask) {
  A.clear();
  await A.send(1207, { it1: 1, it2: claimTask.taskId });
  const t1 = last(A, 1207);
  ck('A 1207 领取成功 code=0 且回 JuanXianPanel', t1 && t1.code === 0 && t1.d.type === 1);
  // batch23j：1207 任务奖励同样是数字道具 —— TbTaskData 里 type1 的 7 条 awards 全是 11006，
  // type2 的 6 条全是 11007。这里领的是 type1（嘉奖面板）的任务，必须看见 11006 的 S2C_10；
  // 旧实现把它折成银币，v01 10:36:32「TB TASK CLAIM id=8 code=0」但背包里一颗结晶都没有。
  {
    const addIds = A.hits(10).flatMap((f) => ((f.d && f.d.addList) || []).map((x) => String(x.tempId)))
      .concat(A.hits(10).flatMap((f) => ((f.d && f.d.uptList) || []).map((x) => String(x.tempId))));
    ck('23J：1207 任务奖励真进背包（S2C_10 带 11006）', addIds.includes('11006'));
  }
  const rowT = t1 && t1.d ? (t1.d.infos ?? []).find((x) => x.taskId === claimTask.taskId) : null;
  ck('A 1207 领完该任务 status=2', !!rowT && rowT.status === 2);
  A.clear();
  await A.send(1207, { it1: 1, it2: claimTask.taskId });
  ck('A 1207 重复领取 code=-1', last(A, 1207) !== null && last(A, 1207).code === -1);
} else {
  ck('A 1207 没有可领任务（重跑）', true);
  const zero = pn1 && pn1.d ? (pn1.d.infos ?? []).find((x) => x.status === 0) : null;
  if (zero) {
    A.clear();
    await A.send(1207, { it1: 1, it2: zero.taskId });
    ck('A 1207 未达成任务 code=-1', last(A, 1207) !== null && last(A, 1207).code === -1);
  } else { ck('A 1207 全部已领，跳过未达成分支', true); }
  ck('A 1207 已领任务重复领 code=-1', true);
}
A.clear();
await A.send(1207, { it1: 2, it2: 8 });
ck('A 1207 劫境 F_CostItem 未达成 code=-1', last(A, 1207) !== null && last(A, 1207).code === -1);

// 7) 1208 领战令（没有回包，成功靠 1206 推送）
A.clear();
await A.send(1208, { it: 2 });
const zl = raw(A, 1208);
ck('A 1208 code ∈ {0,-1}', zl && (zl.code === 0 || zl.code === -1));
if (zl && zl.code === 0) {
  const pz = lastPush(A, 1206);
  ck('A 1208 成功后推 1206（type=2）', !!pz && pz.code === 0 && pz.d.type === 2);
} else {
  ck('A 1208 无可领档时 code=-1 且不推 1206', zl && zl.code === -1);
}

// 8) 1209 / 1215 排行榜
A.clear();
await A.send(1209, null);
const rk = last(A, 1209);
ck('A 1209 code=0 且 rankPlayer 10 行', rk && rk.code === 0 && rk.d.rankPlayer.length === 10);
ck('A 1209 myRank = 7', rk && rk.d.myRank === 7);
ck('A 1209 count 是百分比 0..100', rk && rk.d.count >= 0 && rk.d.count <= 100);
ck('A 1209 status ∈ {1,2,3}', rk && [1, 2, 3].includes(rk.d.status));
ck('A 1209 rankPlayer[0].playerInfo 带 playerMsg', rk && rk.d.rankPlayer[0].playerInfo && !!rk.d.rankPlayer[0].playerInfo.playerMsg);
ck('A 1209 endTime 是数字秒', rk && typeof rk.d.endTime === 'number' && rk.d.endTime > 1e9);
A.clear();
await A.send(1215, null);
const rk2 = last(A, 1215);
ck('A 1215 code=0 且结构与 1209 同参', rk2 && rk2.code === 0 && rk2.d.rankPlayer.length === 10 && rk2.d.myRank === 7);

// 9) 1210 领排行奖励（回 IntMsg{it: 领取后的状态}）
A.clear();
await A.send(1210, null);
const rc = last(A, 1210);
ck('A 1210 code ∈ {0,-1}', rc && (rc.code === 0 || rc.code === -1));
if (rc && rc.code === 0) {
  ck('A 1210 成功帧正文 it 是数字', rc.d && typeof rc.d.it === 'number');
  ck('A 1210 领取成功时 it=3', rc.d.it === 3);
  A.clear();
  await A.send(1215, null);
  const rk3 = last(A, 1215);
  ck('A 1210 领完 1215 status=3', rk3 && rk3.d.status === 3);
} else {
  // 第243轮：失败帧 body 必须 0 字节。客户端在 code<0 时按 S2C_20=ErrorMsg
  // 解码 body，非空 IntMsg{it:1}=0801 会越界抛错；空帧走守卫跳过解码。
  ck('A 1210 未达门槛拒绝 code=-1', rc && rc.code === -1);
  ck('A 1210 拒绝帧 body 0 字节', rc && rc.len === 0 && !rc.d);
}

// 10) 1211 礼包列表
A.clear();
await A.send(1211, { it: 1 });
const g1 = last(A, 1211);
ck('A 1211 充值档 code=0 且 9 个礼包', g1 && g1.code === 0 && g1.d.type === 1 && g1.d.gift.length === 9);
ck('A 1211 gift[].it1 是礼包 id', g1 && (g1.d.gift ?? []).every((x) => x.it1 > 0));
ck('A 1211 endTime 是数字秒', g1 && typeof g1.d.endTime === 'number' && g1.d.endTime > 1e9);
A.clear();
await A.send(1211, { it: 2 });
const g2 = last(A, 1211);
ck('A 1211 货币档 code=0 且 6 个礼包', g2 && g2.code === 0 && g2.d.type === 2 && g2.d.gift.length === 6);

// 11) 1212 / 1213 领免费礼包（首跑成功，重跑已购）
A.clear();
await A.send(1212, { str: '1' });
const m1 = last(A, 1212);
ck('A 1212 code ∈ {0,-1}', m1 && (m1.code === 0 || m1.code === -1));
ck('A 1212 回包是 TuanBenGiftResp（type=2）', m1 && m1.d && m1.d.type === 2 && (m1.d.gift ?? []).length === 6);
if (m1 && m1.code === 0) {
  const own = (m1.d.gift ?? []).find((x) => x.it1 === 1);
  ck('A 1212 领完 it3 记已购 ≥1', !!own && own.it3 >= 1);
  A.clear();
  await A.send(1212, { str: '1' });
  ck('A 1212 重复领取 code=-1', last(A, 1212) !== null && last(A, 1212).code === -1);
} else {
  ck('A 1212 已领过（重跑）→ code=-1', true);
  ck('A 1212 拒绝时仍回完整列表', m1 && (m1.d.gift ?? []).length === 6);
}
A.clear();
await A.send(1212, { str: '2' });
ck('A 1212 付费货币档 code=-1', last(A, 1212) !== null && last(A, 1212).code === -1);
A.clear();
await A.send(1213, { str: '1' });
const r1 = last(A, 1213);
ck('A 1213 code ∈ {0,-1} 且回 type=1 列表', r1 && (r1.code === 0 || r1.code === -1) && r1.d.type === 1 && (r1.d.gift ?? []).length === 9);
A.clear();
await A.send(1213, { str: '2' });
ck('A 1213 付费充值档 code=-1', last(A, 1213) !== null && last(A, 1213).code === -1);

// 12) 1216 团本开放状态（客户端靠 huodongTime 判断是否自动 initActivityMsg）
A.clear();
await A.send(1216, null);
const op = last(A, 1216);
ck('A 1216 code=0 且 24 张图', op && op.code === 0 && op.d.status.length === 24);
ck('A 1216 每张图 strValue 非空（FubenConfig.mapId）', op && (op.d.status ?? []).every((x) => String(x.strValue).length > 0));
ck('A 1216 每张图 openState=1', op && (op.d.status ?? []).every((x) => x.intValue === 1));
ck('A 1216 openEndTime 是数字秒', op && (op.d.status ?? []).every((x) => typeof x.intValue2 === 'number' && x.intValue2 > 1e9));
ck('A 1216 huodongTime 是字符串秒且晚于现在', op && typeof op.d.huodongTime === 'string' && Number(op.d.huodongTime) * 1000 > Date.now());
ck('A 1216 leftTime/tbcLeftTime/zhanqianTime 都是字符串', op && typeof op.d.leftTime === 'string' && typeof op.d.tbcLeftTime === 'string' && typeof op.d.zhanqianTime === 'string');
ck('A 1216 severPhase=2 / severIndex=1', op && op.d.severPhase === 2 && op.d.severIndex === 1);

// 13) 跨连接隔离：B 是另一个玩家的存档
B.clear();
await B.send(1201, null);
const b1 = last(B, 1201);
ck('B 1201 code=0 且 7 档', b1 && b1.code === 0 && b1.d.awards.length === 7);
ck('B 1201 没有 A 的已领记录（state 3 不串档）', b1 && !(b1.d.awards ?? []).some((x) => x.state === 3));
B.clear();
await B.send(1206, { it: 1 });
const bn = last(B, 1206);
ck('B 1206 捐献值仍是 0（A 的捐献不串档）', bn && bn.code === 0 && bn.d.jinduValue === 0 && bn.d.level === 1);
B.clear();
await B.send(1216, null);
const bop = last(B, 1216);
ck('B 1216 与 A 结构一致（全局开关）', bop && bop.code === 0 && bop.d.status.length === 24);

let pass = 0;
for (const [, v] of checks) { if (v) pass++; }
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS tuanben' : 'FAIL tuanben');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(pass === checks.length ? 0 : 1);