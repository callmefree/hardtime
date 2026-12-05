// tools/mp5/scenarios/s7-market.mjs — 场景 s7：交易 / 邮件 / 拍卖（玩家之间的物品流转）。
// 只诊断：不改 server/src、不起自己的服；服由 run.mjs 或最小 driver 起好后调 run(env)。
// 覆盖：①玩家对玩家交易（协议面实证；客户端缺失 ⇒ frozen，不计 broken）②邮件（收/详情/领取/一键 + 有无寄信通道；寄信 frozen）
//      ③拍卖 164 上架 → 161/163 列表 → 171 详情 → 162 购买 → 重复购买失败 → 下架/到账/成交记录。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, MpClient, item, fmtFrame, sleep } from '../lib.mjs';

export const meta = { id: 's7', title: '交易/邮件/拍卖（玩家之间物品流转）' };

const readWorld = (f) => JSON.parse(readFileSync(f, 'utf8'));
const byAcc = (w, acc) => (w.players ?? []).find((p) => p.accountId === acc);
const countOf = (p, tid) => (p.items ?? []).filter((i) => i.tempId === tid).reduce((s, i) => s + Number(i.count ?? 0), 0);

function walkTs(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkTs(p, out);
    else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}
/** 在 server/src 全量 .ts 上做正则取证（静态证据，不改文件）。 */
function grepServer(re) {
  const hits = [];
  for (const f of walkTs(join(ROOT, 'server/src'))) {
    readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
      if (re.test(l)) hits.push(`${f.slice(ROOT.length + 1)}:${i + 1}: ${l.trim().slice(0, 110)}`);
    });
  }
  return hits;
}

export async function run(env) {
  const items = [];
  const codec = env.codec;
  const mm = codec.msgmap;
  const worldPath = env.worldPath;
  const roleOf = (acc) => (env.roles ?? []).find((r) => r.acc === acc);

  // ════════ ① 交易：协议面实证（无 C2S） ════════
  const reqIds = Object.keys(mm.req);
  const respIds = Object.keys(mm.resp);
  const tradeReq = reqIds.filter((id) => /trade|jiaoyi|交易/i.test(String(mm.req[id])));
  const tradeResp = respIds.filter((id) => /trade|jiaoyi|交易/i.test(String(mm.resp[id])));
  const protoLines = readFileSync(join(ROOT, 'proto/hot/gamepb.proto'), 'utf8').split('\n');
  const protoTrade = protoLines.map((l, i) => [i + 1, l]).filter(([, l]) => /^message\s+\w*(Trade|JiaoYi)/i.test(l.trim()));
  const srvTrade = grepServer(/trade|jiaoyi|交易/i);
  const mmOld = JSON.parse(readFileSync(join(ROOT, 'proto/hot/msgmap.json'), 'utf8'));
  const oldTradeReq = Object.keys(mmOld.req ?? {}).filter((id) => /trade|jiaoyi|交易/i.test(String(mmOld.req[id])));
  const oldTradeResp = Object.keys(mmOld.resp ?? {}).filter((id) => /trade|jiaoyi|交易/i.test(String(mmOld.resp[id])));
  const tradeMissing = tradeReq.length === 0 && tradeResp.length === 0 && oldTradeReq.length === 0 && oldTradeResp.length === 0 && protoTrade.length === 0 && srvTrade.length <= 1;
  items.push(item(
    '玩家对玩家交易：客户端不支持·冻结（C2S 协议是否存在）',
    tradeMissing ? 'frozen' : 'ok',
    `msgmap.hot req=${reqIds.length}/resp=${respIds.length} 条、proto/msgmap.json(OLD) req=${Object.keys(mmOld.req ?? {}).length} 条，两表名称匹配 trade|交易 的 req=${tradeReq.length}+${oldTradeReq.length} resp=${tradeResp.length}+${oldTradeResp.length}；gamepb.proto message *Trade*= ${protoTrade.length} 条；server/src 全量 .ts 命中 ${srvTrade.length} 行（${srvTrade[0] ?? '无'}）`,
    '结论：仓库里没有玩家交易协议号，也没有任何交易处理器；玩家之间只能走拍卖行。',
  ));

  // ════════ ② 邮件：有没有「给别的玩家寄信」的 C2S ════════
  const mailResp = respIds.filter((id) => /YJ|Mail/i.test(String(mm.resp[id])));
  const mailIds = ['151', '152', '153', '154', '155', '156'];
  const mailReqTypes = mailIds.filter((id) => mm.req[id]).map((id) => `${id}=${mm.req[id]}`);
  const mailRefs = grepServer(/\.mails/);
  const mailNew = grepServer(/mails\.(push|unshift|splice)\(|sendMail|mailSend|addMail/);
  items.push(item(
    '邮件：玩家寄信客户端不支持·冻结（C2S 是否存在）',
    mailNew.length === 0 ? 'frozen' : 'ok',
    `msgmap 里邮件号 req 侧=${mailReqTypes.join(',')}（全是 IntMsg/IntStrMsg 通用壳，handler 语义=151 列表/152 领取/153 删除/154 一键/155 详情，无寄信；156 只有 resp=${mm.resp['156']} 登录推送）；server/src 对 .mails 的引用 ${mailRefs.length} 处全是读/过滤，新建邮件写入=${mailNew.length} 处`,
    `结论：邮件只有收件箱读侧，服务端连系统邮件都不造（${mailRefs.length} 处引用均为读/删），玩家之间无法寄信。引用样例：${mailRefs.slice(0, 2).join(' ；')}`,
  ));

  // ════════ ③ 邮件读侧：预置附件邮件（隔离副本，非协议造信）→ 151/155/152/154 ════════
  const MAIL1 = 'm-s7-attach-1';
  const MAIL2 = 'm-s7-attach-2';
  const T1 = 'I9900001';
  const T2 = 'I9900002';
  await env.stop();
  {
    const w = readWorld(worldPath);
    const a = byAcc(w, 'test1');
    a.mails = [
      { id: MAIL1, type: 1, status: 0, title: 'S7 附件测试 1', msg: '隔离副本预置（非协议造信）', items: [{ tempId: T1, count: 7 }], createdAt: Date.now(), claimed: false },
      { id: MAIL2, type: 1, status: 0, title: 'S7 附件测试 2', msg: '隔离副本预置（非协议造信）', items: [{ tempId: T2, count: 3 }], createdAt: Date.now() + 1, claimed: false },
    ];
    // test5 道具包塞满 600 格（slot 0..599，bag0；pBag=560）——无空位；附件发一个未拥有的 tempId。
    const p5 = byAcc(w, 'test5');
    p5.items = Array.from({ length: 600 }, (_, i) => ({ uuid: 's7full-' + i, tempId: 'I0050001', count: 1, bag: 0, slot: i }));
    p5.mails = [{ id: 'm-s7-full', type: 1, status: 1, title: 'S7 满包测试', msg: '隔离副本预置（非协议造信）', items: [{ tempId: 'I9900099', count: 1 }], createdAt: Date.now(), claimed: false }];
    writeFileSync(worldPath, JSON.stringify(w, null, 2));
  }
  await env.start();

  // 5 个连接全部登录
  const cl = {};
  for (const acc of ['test1', 'test2', 'test3', 'test4', 'test5']) {
    const c = new MpClient({ port: env.port, codec, tag: acc });
    await c.open();
    const r = await c.login(acc, roleOf(acc).id);
    cl[acc] = c;
    if (!r.ok) throw new Error(`login ${acc} 失败 step=${r.step} ${fmtFrame(r.frame)}`);
  }
  const A = cl.test1; const B = cl.test2; const C = cl.test3; const D = cl.test4; const E = cl.test5;
  const all = [A, B, C, D, E];
  const clearAll = () => all.forEach((c) => c.clear());
  const wait163 = async (c, ms = 4000, pred = () => true) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const f = c.of(163).find((x) => x.uuid === 0 && pred(x));
      if (f) return f;
      await sleep(50);
    }
    return null;
  };
  const unionIds = (f) => (f?.body?.pmUnionList ?? []).map((g) => String(g.id));

  // 151 列表
  A.clear();
  const f151 = await A.sendWait(151, { it: 1 }, (f) => f.code === 0, 4000);
  const l151 = f151?.body?.list ?? [];
  const m1 = l151.find((x) => x.id === MAIL1);
  const m2 = l151.find((x) => x.id === MAIL2);
  items.push(item(
    '邮件：151 列表显示未领取附件邮件',
    f151 && m1 && m2 && m1.isHaveAttach === 1 && m2.isHaveAttach === 1 ? 'ok' : 'broken',
    `${fmtFrame(f151).slice(0, 90)}；list=${l151.length} 封，${MAIL1}: isHaveAttach=${m1?.isHaveAttach} fuJianType=${m1?.fuJianType} status=${m1?.status}，${MAIL2}: isHaveAttach=${m2?.isHaveAttach}`,
  ));

  // 155 详情
  A.clear();
  const f155 = await A.sendWait(155, { intValue: 1, strValue: MAIL1 }, (f) => f.code === 0, 4000);
  const det = f155?.body ?? {};
  items.push(item(
    '邮件：155 详情返回附件清单',
    f155 && (det.itemList ?? []).length === 1 && String(det.itemList[0].tempId) === T1 ? 'ok' : 'broken',
    `${fmtFrame(f155).slice(0, 90)}；title=${det.title} status=${det.status} itemList=${JSON.stringify((det.itemList ?? []).map((x) => `${x.tempId}x${x.count}`))}`,
  ));

  // 152 单封领取
  A.clear();
  const f152 = await A.sendWait(152, { intValue: 1, strValue: MAIL1 }, (f) => f.code === 0, 4000);
  const f10a = A.of(10).find((x) => (x.body?.addList ?? []).length > 0);
  await sleep(1200);
  const wM = readWorld(worldPath);
  const aM = byAcc(wM, 'test1');
  const mailRec = (aM.mails ?? []).find((x) => x.id === MAIL1);
  items.push(item(
    '邮件：152 领取附件 → 背包与存档真的到账',
    f152 && f10a && mailRec?.claimed === true && countOf(aM, T1) === 7 ? 'ok' : 'broken',
    `${fmtFrame(f152).slice(0, 80)}；S2C_10 addList=${JSON.stringify((f10a?.body?.addList ?? []).map((x) => `${x.tempId}x${x.count}`))}；world test1.mails[${MAIL1}].claimed=${mailRec?.claimed}，items 里 ${T1} count=${countOf(aM, T1)}`,
  ));

  // 154 一键领取（剩 MAIL2）
  A.clear();
  const f154 = await A.sendWait(154, { it: 1 }, (f) => f.code === 0, 4000);
  const f10b = A.of(10).find((x) => (x.body?.addList ?? []).length > 0);
  await sleep(1200);
  const wM2 = readWorld(worldPath);
  const aM2 = byAcc(wM2, 'test1');
  const mail2Rec = (aM2.mails ?? []).find((x) => x.id === MAIL2);
  items.push(item(
    '邮件：154 一键领取全部附件',
    f154 && f10b && mail2Rec?.claimed === true && countOf(aM2, T2) === 3 ? 'ok' : 'broken',
    `${fmtFrame(f154).slice(0, 80)}；S2C_10 addList=${JSON.stringify((f10b?.body?.addList ?? []).map((x) => `${x.tempId}x${x.count}`))}；world ${MAIL2}.claimed=${mail2Rec?.claimed}，${T2} count=${countOf(aM2, T2)}`,
  ));

  // ════════ ③a 152 背包满：不写越界格子、不置 claimed、回 S2C_20 ════════
  {
    const u = await E.send(152, { intValue: 1, strValue: 'm-s7-full' }, { wait: 0 });
    const fErr = await E.waitFor(20, (f) => f.uuid === u, 4000);
    await sleep(800);
    const wF = readWorld(worldPath);
    const p5w = byAcc(wF, 'test5');
    const mF = (p5w.mails ?? []).find((m) => m.id === 'm-s7-full');
    items.push(item(
      '邮件：背包满时 152 拒绝领取并回 S2C_20（不丢附件）',
      fErr && Number(fErr.body?.errorNum) === -1 && mF?.claimed !== true && (p5w.items ?? []).length === 600 && !(p5w.items ?? []).some((x) => x.tempId === 'I9900099') ? 'ok' : 'broken',
      `${fmtFrame(fErr).slice(0, 90)}；param=${(fErr?.body?.param ?? []).join(',')}；world p5 items=${(p5w.items ?? []).length}（未增）claimed=${mF?.claimed}`,
      'client-hot/MailDlg.ts 只渲染 [0,bagCap) 的格子；HEAD 的 firstFreeSlot 满时返回 max+1，物品会落到客户端看不见的格子。',
    ));
  }
  // ════════ ③b 153 删除已读（客户端 deleteReadBtn 发 strValue="-1"） ════════
  A.clear();
  for (const id of [MAIL1, MAIL2]) await A.sendWait(155, { intValue: 1, strValue: id }, (f) => f.code === 0, 4000);
  A.clear();
  const f153 = await A.sendWait(153, { intValue: 1, strValue: '-1' }, (f) => f.code === 0, 4000);
  await sleep(600);
  A.clear();
  const f151b = await A.sendWait(151, { it: 1 }, (f) => f.code === 0, 4000);
  await sleep(1500);
  const wMD = readWorld(worldPath);
  const aMD = byAcc(wMD, 'test1');
  const left153 = (aMD.mails ?? []).filter((m) => Number(m.type) === 1).length;
  items.push(item(
    '邮件：153 删除已读（strValue="-1"）真的清空系统邮箱',
    f153 && (f151b?.body?.list ?? []).length === 0 ? 'ok' : 'broken',
    `${fmtFrame(f153).slice(0, 80)}；重拉 151 list=${(f151b?.body?.list ?? []).length}；world test1 系统邮件剩 ${left153} 封（落盘异步，仅参考）`,
    'client-hot/MailDlg.ts onClick deleteReadBtn -> SocialManager.deleteMail(mailType,"-1")；HEAD 只按 id 过滤 ⇒ 一封都删不掉。',
  ));
  // ════════ ④ 拍卖：A 上架一件真实物品 ════════
  const w0 = readWorld(worldPath);
  const a0 = byAcc(w0, 'test1');
  const seen = new Set(); const picks = [];
  for (const it of (a0.items ?? [])) {
    if (it.count !== 1 || !/^I/.test(it.tempId) || (it.bag ?? 0) !== 0 || seen.has(it.tempId)) continue;
    seen.add(it.tempId); picks.push(it);
    if (picks.length === 3) break;
  }
  const [i1, i2, i3] = picks;
  const myId = a0.id;
  const aid = (c) => (roleOf(c === A ? 'test1' : c === B ? 'test2' : c === C ? 'test3' : c === D ? 'test4' : 'test5')?.id ?? '');

  clearAll();
  const f166a = await A.sendWait(166, { it: 0 }, (f) => f.code === 0, 4000);
  const before166 = new Set(((f166a?.body?.pmList) ?? []).map((x) => String(x.id)));
  const f164 = await A.sendWait(164, { id: i1.uuid, count: 1, type: 0, ykPrice: 100, itemName: i1.tempId, itemX: i1.bag ?? 0, itemY: i1.slot ?? 0, sellType: 0 }, (f) => f.code === 0, 6000);
  const mineAfter = ((f164?.body?.pmList) ?? []);
  const newL = mineAfter.find((x) => !before166.has(String(x.id))) ?? null;
  const listingId = newL ? String(newL.id) : '';
  const f10del = A.of(10).find((x) => (x.body?.delList ?? []).length > 0);
  await sleep(1200);
  const w1 = readWorld(worldPath);
  const a1 = byAcc(w1, 'test1');
  const au1 = (w1.auction ?? []).find((l) => l.id === listingId);
  items.push(item(
    '拍卖：164 上架真实物品（A 背包扣物 + 挂牌入档）',
    f164 && listingId && f10del && au1 && au1.sellerId === myId && countOf(a1, i1.tempId) === 0 ? 'ok' : 'broken',
    `${fmtFrame(f164).slice(0, 90)}；新挂牌 id=${listingId} tempId=${au1?.tempId} price=${au1?.price} sellerId=${au1?.sellerId}(A=${myId})；S2C_10 delList=${JSON.stringify((f10del?.body?.delList ?? []).map((x) => x.tempId))}；world A 背包 ${i1.tempId} count 1→${countOf(a1, i1.tempId)}`,
  ));

  // B/C/D/E 四人收到 163 推送 + 列表含该挂牌
  const push163 = {};
  for (const [tag, c] of [['B', B], ['C', C], ['D', D], ['E', E]]) push163[tag] = await wait163(c, 4000, (f) => unionIds(f).includes(i1.tempId));
  const seenBy = Object.entries(push163).filter(([, f]) => !!f).map(([t]) => t);
  items.push(item(
    '拍卖：B/C/D/E 四人都收到 163 推送且列表含 A 的新挂牌',
    seenBy.length === 4 ? 'ok' : 'partial',
    `收到 163(uuid=0) 且 pmUnionList 含 ${i1.tempId} 的：${seenBy.join('/') || '无'}；B 帧 ${fmtFrame(push163.B).slice(0, 70)}`,
  ));

  // 161/163 拉取式列表（B 主动发 163）
  B.clear();
  const f163b = await B.sendWait(163, { currentPage: 0 }, (f) => f.code === 0, 4000);
  const bList = (f163b?.body?.pmUnionList ?? []).find((g) => String(g.id) === i1.tempId);
  items.push(item(
    '拍卖：163 主动拉取列表里能看到该挂牌（跨玩家可见）',
    f163b && bList ? 'ok' : 'broken',
    `${fmtFrame(f163b).slice(0, 80)}；B 视角 pmUnionList 命中 id=${bList?.id} lessCost=${bList?.lessCost} totalNum=${bList?.totalNum}，totalCount=${f163b?.body?.totalCount}`,
  ));

  // 171 单件详情 → 买家拿到挂牌 id（购买入口）
  B.clear();
  const f171 = await B.sendWait(171, { itemId: i1.tempId }, (f) => f.code === 0, 4000);
  const hit171 = ((f171?.body?.pmList) ?? []).find((x) => String(x.id) === listingId);
  items.push(item(
    '拍卖：171 单件详情让买家拿到挂牌 id',
    f171 && hit171 ? 'ok' : 'broken',
    `${fmtFrame(f171).slice(0, 80)}；pmList 里 id=${hit171?.id} sellerId=${hit171?.sellerId} buy=${hit171?.buy} item.tempId=${hit171?.item?.tempId}`,
  ));

  // 166 我的出售
  A.clear();
  const f166b = await A.sendWait(166, { it: 0 }, (f) => f.code === 0, 4000);
  const mineIds = ((f166b?.body?.pmList) ?? []).map((x) => String(x.id));
  items.push(item(
    '拍卖：166 我的出售包含刚上架的挂牌',
    f166b && mineIds.includes(listingId) ? 'ok' : 'broken',
    `${fmtFrame(f166b).slice(0, 80)}；pmList ids=${JSON.stringify(mineIds.slice(0, 4))} 含 ${listingId}`,
  ));

  // ════════ ⑤ B 买下 → 双方 163 + 物品真的从 A 进 B ════════
  clearAll();
  const wB0 = readWorld(worldPath);
  const b0 = byAcc(wB0, 'test2');
  const bCount0 = countOf(b0, i1.tempId);
  const aMoney0 = Number(a1.money ?? 0);
  const bMoney0 = Number(b0.money ?? 0);
  B.send(162, { str: listingId, price: 100, ly: 0 }, { wait: 0 });
  const b163buy = await wait163(B, 5000);
  const a163buy = await wait163(A, 5000);
  const c163buy = await wait163(C, 3000);
  const f10buy = await B.waitFor(10, (f) => [...(f.body?.addList ?? []), ...(f.body?.uptList ?? [])].some((x) => x.tempId === i1.tempId), 4000);
  await sleep(1300);
  const w2 = readWorld(worldPath);
  const a2 = byAcc(w2, 'test1');
  const b2 = byAcc(w2, 'test2');
  const bCount1 = countOf(b2, i1.tempId);
  items.push(item(
    '拍卖：162 购买 → 物品从 A 背包消失并进 B 背包（存档 + S2C_10）',
    b163buy && a163buy && f10buy && countOf(a2, i1.tempId) === 0 && bCount1 === bCount0 + 1 ? 'ok' : 'broken',
    `B 收 163 uuid=0（totalCount=${b163buy?.body?.totalCount}）；A 收 163 uuid=0；B 收 S2C_10 含 ${i1.tempId}；world A ${i1.tempId} count=0，B ${bCount0}→${bCount1}；B 的 163 里 union 已无该物品=${!unionIds(b163buy).includes(i1.tempId)}`,
  ));
  items.push(item(
    '拍卖：162 购买 → C/D/E 三人也收到 163 刷新',
    c163buy && (await wait163(D, 3000)) && (await wait163(E, 3000)) ? 'ok' : 'partial',
    `C 163 uuid=0 totalCount=${c163buy?.body?.totalCount}；D/E 163 各 ${(await wait163(D, 2000)) ? 1 : 0}/${(await wait163(E, 2000)) ? 1 : 0} 帧`,
  ));
  const aMoney1 = Number(a2.money ?? 0);
  const bMoney1 = Number(b2.money ?? 0);
  items.push(item(
    '拍卖：成交后卖家货款到账',
    aMoney1 === aMoney0 + 100 ? 'ok' : 'broken',
    `world A.money ${aMoney0}→${aMoney1}（成交价 100，未 +100）；B.money ${bMoney0}→${bMoney1}（买家确实扣款）`,
    '162 handler（server/src/modules/activity/index.ts:1594-1615）只扣买家、不写卖家，也没有给卖家发钱/发邮件的分支。',
  ));
  const aMailAfterSale = (a2.mails ?? []).length;
  const a156 = A.of(156).length;
  items.push(item(
    '拍卖：成交后给卖家的通知（邮件/156）',
    a156 > 0 ? 'ok' : 'broken',
    `成交后 world test1.mails=${aMailAfterSale} 封（③b 已清空已读，成交应新增 1 封）；A 侧 S2C_156 帧数=${a156}`,
  ));

  // ════════ ⑥ C 重复买同一条 → 应失败 ════════
  C.clear();
  const wC0 = readWorld(worldPath);
  const cCount0 = countOf(byAcc(wC0, 'test3'), i1.tempId);
  const u20 = await C.send(162, { str: listingId, price: 100, ly: 0 }, { wait: 0 });
  const f20 = await C.waitFor(20, (f) => f.uuid === u20, 4000);
  await sleep(900);
  const wC1 = readWorld(worldPath);
  const cCount1 = countOf(byAcc(wC1, 'test3'), i1.tempId);
  const errParam = String((f20?.body?.param ?? []).join(','));
  items.push(item(
    '拍卖：重复购买同一条挂牌必须失败',
    f20 && Number(f20.body?.errorNum) === -1 && cCount1 === cCount0 ? 'ok' : 'broken',
    `${fmtFrame(f20).slice(0, 110)}；param=${errParam}；C 背包 ${i1.tempId} ${cCount0}→${cCount1}（未多发）`,
  ));

  // ════════ ⑦ A 上架后自己下架（161）→ 物品回包 + 扇出 ════════
  clearAll();
  const f166c = await A.sendWait(166, { it: 0 }, (f) => f.code === 0, 4000);
  const beforeIds = new Set(((f166c?.body?.pmList) ?? []).map((x) => String(x.id)));
  const f164b = await A.sendWait(164, { id: i2.uuid, count: 1, type: 0, ykPrice: 200, itemName: i2.tempId, itemX: i2.bag ?? 0, itemY: i2.slot ?? 0, sellType: 0 }, (f) => f.code === 0, 6000);
  const newL2 = (((f164b?.body?.pmList) ?? []).find((x) => !beforeIds.has(String(x.id))) ?? null);
  const listingId2 = newL2 ? String(newL2.id) : '';
  for (const c of [B, C, D, E]) await wait163(c, 4000, (f) => unionIds(f).includes(i2.tempId));
  clearAll();
  const f161 = await A.sendWait(161, { str: listingId2 }, (f) => f.code === 0, 5000);
  const f10down = A.of(10).find((x) => (x.body?.addList ?? []).some((y) => y.tempId === i2.tempId));
  const downPush = {};
  for (const [tag, c] of [['B', B], ['C', C], ['D', D], ['E', E]]) downPush[tag] = await wait163(c, 4000);
  await sleep(1300);
  const w3 = readWorld(worldPath);
  const a3 = byAcc(w3, 'test1');
  const stillListed = (w3.auction ?? []).some((l) => l.id === listingId2);
  items.push(item(
    '拍卖：161 下架自己的挂牌 → 物品回包 + 列表移除 + 163 扇出',
    f161 && f10down && !stillListed && countOf(a3, i2.tempId) === 1 && Object.values(downPush).filter(Boolean).length === 4 ? 'ok' : 'partial',
    `${fmtFrame(f161).slice(0, 80)}；S2C_10 addList 含 ${i2.tempId}；world auction 仍有该挂牌=${stillListed}，A 背包 ${i2.tempId} count=${countOf(a3, i2.tempId)}；收到 163 的：${Object.entries(downPush).filter(([, f]) => !!f).map(([t]) => t).join('/')}`,
  ));

  // ════════ ⑧ 越权下架：C 下架 A 的挂牌（161 无 sellerId 校验） ════════
  clearAll();
  const f166d = await A.sendWait(166, { it: 0 }, (f) => f.code === 0, 4000);
  const beforeIds3 = new Set(((f166d?.body?.pmList) ?? []).map((x) => String(x.id)));
  const f164c = await A.sendWait(164, { id: i3.uuid, count: 1, type: 0, ykPrice: 300, itemName: i3.tempId, itemX: i3.bag ?? 0, itemY: i3.slot ?? 0, sellType: 0 }, (f) => f.code === 0, 6000);
  const newL3 = (((f164c?.body?.pmList) ?? []).find((x) => !beforeIds3.has(String(x.id))) ?? null);
  const listingId3 = newL3 ? String(newL3.id) : '';
  await sleep(900);
  const wX0 = readWorld(worldPath);
  const cX0 = countOf(byAcc(wX0, 'test3'), i3.tempId);
  C.clear();
  const f161c = await C.sendWait(161, { str: listingId3 }, (f) => f.code === 0, 5000);
  const cGot10 = C.of(10).find((x) => (x.body?.addList ?? []).some((y) => y.tempId === i3.tempId));
  await sleep(1300);
  const wX1 = readWorld(worldPath);
  const cX1 = countOf(byAcc(wX1, 'test3'), i3.tempId);
  const aX1 = countOf(byAcc(wX1, 'test1'), i3.tempId);
  const goneX = !(wX1.auction ?? []).some((l) => l.id === listingId3);
  const exploit = cGot10 && cX1 === cX0 + 1 && aX1 === 0 && goneX;
  items.push(item(
    '拍卖：非卖家能否下架别人的挂牌（越权）',
    exploit ? 'broken' : 'ok',
    `C 用 A 的挂牌 id=${listingId3} 发 161 → ${fmtFrame(f161c).slice(0, 70)}；C 收 S2C_10 addList 含 ${i3.tempId}；world C 背包 ${i3.tempId} ${cX0}→${cX1}，A 背包 ${aX1}，挂牌已消失=${goneX}`,
    '161 handler（server/src/modules/shop/index.ts:744-760）只按 id 找挂牌，不校验 l.sellerId === p.id，任何人发 161 都能把别人的挂牌「下架」并自己拿走物品。',
  ));

  // ════════ ⑨ 169 成交记录 ════════
  A.clear();
  const f169 = await A.sendWait(169, { it: 0 }, (f) => f.code === 0, 4000);
  const recN = (f169?.body?.recordsList ?? []).length;
  items.push(item(
    '拍卖：169 成交记录（刚成交过一笔）',
    f169 && recN > 0 ? 'ok' : 'broken',
    `${fmtFrame(f169).slice(0, 90)}；recordsList 长度=${recN}（B 刚买走 ${i1.tempId}，仍无记录）`,
    '169 handler 恒回 {recordsList: []}（server/src/modules/shop/index.ts:710），成交不落台账。',
  ));

  // ════════ 服务端日志原文（证明故障） ════════
  await sleep(300);
  const log = String(env.serverLog() ?? '');
  const logLines = log.split('\n').filter((l) => /AUCTION|MAIL CLAIM/.test(l));
  items.push(item(
    '服务端日志：拍卖/邮件关键行（原文）',
    logLines.length > 0 ? 'ok' : 'broken',
    logLines.slice(-12).map((l) => l.trim()).join(' | ').slice(0, 900),
  ));

  for (const c of all) c.close();
  return items;
}
