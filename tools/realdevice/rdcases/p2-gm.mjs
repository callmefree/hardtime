// tools/realdevice/rdcases/p2-gm.mjs — P2 组：充值 / 活动 / 战备 / 追赶 / 边界
//
// 覆盖 3B.1 代金券充值 / 3B.2 源晶充值 / 3B.3 双击幂等 / 3A.5 回归兑换 /
// 3A.6 春节巅峰 / 3A.2 年兽捐献 / 3.4 团本战备 / 3.5 追赶助力 / 5.1 重复领取 / 5.2 越界参数。
//
// 纪律（第 220 轮 F33）：全部有界轮询；断言必须落在「帧 + 服务端日志 + 存档回读」至少两条
// 独立证据；配置期望值从 server/data/config/*.txt 现读，禁用快照常数。
import { statSync } from "node:fs";
import { readWorld, readServerLog, playerOf, bagCount, walletOf, configRows, tail, parseItems, WORLD, sleep } from "../rd-case-lib.mjs";

// ── 小工具 ────────────────────────────────────────────────────────────────
async function gm(api, cmd) {
  api.clear();
  await api.send(9, { str: cmd });
  await api.wait(() => api.hits(9).length > 0, 2000);
}
function lastLog(re) {
  const seg = readServerLog();
  const m = seg.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"));
  return m && m.length ? m[m.length - 1] : null;
}
function logMark() { return readServerLog().length; }
function logSince(mark) { return readServerLog().slice(mark); }
function pstate(api) { return playerOf(readWorld(), api); }
// ── r300 P0-1：world.save() 已是 markDirty + 1s debounce 异步原子写 ──────────────
// 旧写法「收到 ack 后立刻 readFileSync(world.json)」读到的是 flush 之前的旧内容（r299 起整批假红）。
// 断言用的存档回读统一改成有界轮询（40ms 步长 / ≤3000ms）：等到期望字段露面再取快照；
// 超时返回最后一次快照，让原断言照旧失败 —— 不吞错、不放宽、不删断言。
const waitPstate = async (api, pred, timeoutMs = 3000) => {
  const t0 = Date.now();
  for (;;) {
    const p = pstate(api);
    if (pred(p)) return p;
    if (Date.now() - t0 > timeoutMs) return p;
    await sleep(40);
  }
};
/** 钱包/背包快照有界轮询：等到 snap0 + want 逐项到位；超时返回最后快照（差项由 walletDiff 报红）。 */
const waitWallet = async (api, snap0, want, timeoutMs = 3000) => {
  const ids = Object.keys(want);
  const t0 = Date.now();
  for (;;) {
    const snap = walletSnapshot(api, ids);
    if (ids.every((t) => snap[t] === snap0[t] + want[t])) return snap;
    if (Date.now() - t0 > timeoutMs) return snap;
    await sleep(40);
  }
};
const worldMtime = () => { try { return statSync(WORLD).mtimeMs; } catch { return 0; } };
/** 负向断言（要求「台账不变」）专用：等文件静止 ≥1 个 debounce 窗口（1s + 余量）再取快照。
 * 若服务端真的半写了存档，flush 会在 1s 内改写文件 ⇒ 这里等到新内容，断言照旧变红；
 * 若一直静止 ⇒ 旧快照就是拒绝后的真实状态（等价于 r299 之前的同步写语义）。 */
const waitQuiet = async (quietMs = 1300, timeoutMs = 3000) => {
  const t0 = Date.now();
  let m = worldMtime();
  let quietFrom = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await sleep(40);
    const n = worldMtime();
    if (n !== m) { m = n; quietFrom = Date.now(); continue; }
    if (Date.now() - quietFrom >= quietMs) return;
  }
};
/** 选一个不会撞 3 秒幂等窗口的充值档：上次订单用过的 id 直接跳过。 */
function pickRecharge(p, preferred) {
  const last = p.recharge?.lastOrderId ? p.recharge.orders?.[p.recharge.lastOrderId] : null;
  const used = Number(last?.rechargeId ?? 0);
  return used === preferred ? (preferred === 2001 ? 2004 : preferred - 1) : preferred;
}
function rechargeRow(id) { return configRows("RechargeData").find((r) => r.id === String(id)); }
function giftRow(id) { return configRows("GiftData").find((r) => r.id === String(id)); }
function qdRow(id) { return configRows("QianDaoDayRewardData").find((r) => r.id === String(id)); }
function zhSignRow(id) { return configRows("ZhanQianSignData").find((r) => r.id === String(id)); }
function springTaskRow(id) { return configRows("SpringHuodongTaskData").find((r) => r.id === String(id)); }
function fail(ev, note) { return { pass: false, evidence: ev, note }; }
/** 发货核对（F13③）：日志里的 grants 数字对 427/452/2142 是配置计划值，证明不了真发。
 * 两处独立证据：背包/钱包前后比对 + 日志行整体文本。返回 { before, after, bad } 供断言复用。 */
function grantBal(p, id) {
  // 10201/10202 双栖：历史存档落在 items（bagCount）、grantFwItem 新增落在 wallets；
  // 客户端实际持有是两处之和。walletOf 只取一处，跨过首次发放会从 bagCount 切到 wallets 造成假减少。
  if (String(id) === '10201' || String(id) === '10202') {
    return Math.max(0, Number(p?.wallets?.[String(id)] ?? 0)) + bagCount(p, id);
  }
  return walletOf(p, id);
}
function walletSnapshot(api, ids) {
  const p = pstate(api);
  const snap = {};
  for (const t of ids) snap[t] = grantBal(p, t);
  return snap;
}
function walletDiff(snap0, snap1, want) {
  return Object.keys(want).filter((t) => snap1[t] !== snap0[t] + want[t]);
}

// ── 3B.1 代金券 99999 买一档 ────────────────────────────────────────────────
const item3B1 = {
  id: "3B.1",
  name: "代金券 99999 买一档（476 → 台账 sim=1 → 2131/2138）",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const p0 = pstate(api);
    const rid = pickRecharge(p0, 2001);
    const row = rechargeRow(rid);
    const rmb = Number(row?.rmb ?? 0);
    const gold = Number(row?.gold ?? 0);
    if (!(rmb > 0)) return fail(ev, "RechargeData 无行 " + rid);
    await gm(api, "addItem,99999," + (rmb + 5));
    await waitQuiet(); // r300 P0-1：GM 写盘是 debounce 落盘，先等文件静止再取基线快照
    const w0 = pstate(api);
    const voucher0 = bagCount(w0, "99999");
    const gold0 = walletOf(w0, "10004");
    const mark = logMark();
    api.clear();
    await api.send(476, { intValue: rid, intValue2: 0, intValue3: 0 });
    await api.wait(() => (logSince(mark).match(/RECHARGE 476 (ok|reject)/g) ?? []).length > 0, 6000);
    const seg = logSince(mark);
    const okLine = (seg.match(/RECHARGE 476 ok RC-[^\s]+ total=\d+ via=rmb_item/) ?? [])[0] ?? null;
    const rejLine = (seg.match(/RECHARGE 476 reject [^\n]*/) ?? [])[0] ?? null;
    const code = api.lastAny(476)?.code ?? null;
    const push2131 = api.resps(2131).length > 0;
    const push2138 = api.resps(2138).length > 0;
    // r300 P0-1：扣券/加金币由 world.save() 异步落盘（debounce 1s），回读必须轮询；
    // 被拒分支不会写盘，改用「文件静止一个窗口」的旧快照（语义等同同步写）。
    let w1;
    if (rejLine) { await waitQuiet(); w1 = pstate(api); }
    else w1 = await waitPstate(api, (p) => bagCount(p, "99999") === voucher0 - rmb && walletOf(p, "10004") === gold0 + gold);
    const voucher1 = bagCount(w1, "99999");
    const gold1 = walletOf(w1, "10004");
    const oid = w1.recharge?.lastOrderId;
    const order = oid ? w1.recharge.orders?.[oid] : null;
    ev.push("serverlog: " + (okLine ?? rejLine ?? "(无 476 日志)"));
    ev.push("S2C_476 code=" + code + " 2131=" + push2131 + " 2138=" + push2138);
    ev.push("代金券 " + voucher0 + "→" + voucher1 + "(Δ" + (voucher1 - voucher0) + ", 期望 -" + rmb + ")");
    ev.push("金币 10004 " + gold0 + "→" + gold1 + "(Δ" + (gold1 - gold0) + ", 期望 +" + gold + ")");
    ev.push("台账 oid=" + oid + " sim=" + order?.sim + " cost=" + JSON.stringify(order?.cost ?? null));
    if (rejLine) return fail(ev, "476 被拒：" + rejLine);
    const pass = !!okLine && code === 0 && push2131 && push2138 &&
      order && Number(order.sim) === 1 && String(order.cost?.tempId ?? "") === "99999" &&
      Number(order.cost?.count ?? 0) === rmb && voucher1 === voucher0 - rmb && gold1 === gold0 + gold;
    return {
      pass, evidence: ev,
      note: pass ? "本地模拟充值闭环：扣代金券、金币按表发、台账 sim=1、2131/2138 自动重推"
        : "缺口：" + [!okLine && "ok 日志", code !== 0 && "476 code", !push2131 && "2131", !push2138 && "2138",
          !(Number(order?.sim) === 1) && "sim=1", voucher1 !== voucher0 - rmb && "代金券扣减", gold1 !== gold0 + gold && "金币增量"].filter(Boolean).join(", ")
    };
  },
};

// ── 3B.2 源晶 11003 付款 ───────────────────────────────────────────────────
const item3B2 = {
  id: "3B.2",
  name: "源晶 11003 付款（476 intValue3=1 → via=yuanjing）",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const p0 = pstate(api);
    const rid = pickRecharge(p0, 2002);
    const row = rechargeRow(rid);
    const rmb = Number(row?.rmb ?? 0);
    const gold = Number(row?.gold ?? 0);
    if (!(rmb > 0)) return fail(ev, "RechargeData 无行 " + rid);
    await gm(api, "addItem,11003," + (rmb + 5));
    await waitQuiet(); // r300 P0-1：同上，GM 落盘后再取基线
    const w0 = pstate(api);
    const yj0 = bagCount(w0, "11003");
    const gold0 = walletOf(w0, "10004");
    const mark = logMark();
    api.clear();
    await api.send(476, { intValue: rid, intValue2: 0, intValue3: 1 });
    await api.wait(() => (logSince(mark).match(/RECHARGE 476 (ok|reject)/g) ?? []).length > 0, 6000);
    const seg = logSince(mark);
    const okLine = (seg.match(/RECHARGE 476 ok RC-[^\s]+ total=\d+ via=yuanjing/) ?? [])[0] ?? null;
    const rejLine = (seg.match(/RECHARGE 476 reject [^\n]*/) ?? [])[0] ?? null;
    const code = api.lastAny(476)?.code ?? null;
    let w1;
    if (rejLine) { await waitQuiet(); w1 = pstate(api); }
    else w1 = await waitPstate(api, (p) => bagCount(p, "11003") === yj0 - rmb && walletOf(p, "10004") === gold0 + gold);
    const yj1 = bagCount(w1, "11003");
    const gold1 = walletOf(w1, "10004");
    const oid = w1.recharge?.lastOrderId;
    const order = oid ? w1.recharge.orders?.[oid] : null;
    ev.push("serverlog: " + (okLine ?? rejLine ?? "(无)"));
    ev.push("S2C_476 code=" + code);
    ev.push("源晶 " + yj0 + "→" + yj1 + "(Δ" + (yj1 - yj0) + ", 期望 -" + rmb + ")");
    ev.push("金币 " + gold0 + "→" + gold1 + "(Δ" + (gold1 - gold0) + ", 期望 +" + gold + ")");
    ev.push("台账 cost=" + JSON.stringify(order?.cost ?? null));
    if (rejLine) return fail(ev, "源晶路径被拒：" + rejLine);
    const pass = !!okLine && code === 0 && String(order?.cost?.tempId ?? "") === "11003" &&
      Number(order?.cost?.count ?? 0) === rmb && yj1 === yj0 - rmb && gold1 === gold0 + gold;
    return { pass, evidence: ev, note: pass ? "源晶支付闭环：via=yuanjing、扣 11003、金币按表发、台账记账" : "缺口：" + [!okLine && "via=yuanjing 日志", code !== 0 && "476 code", String(order?.cost?.tempId ?? "") !== "11003" && "cost.tempId", yj1 !== yj0 - rmb && "源晶扣减", gold1 !== gold0 + gold && "金币增量"].filter(Boolean).join(", ") };
  },
};

// ── 3B.3 快速双击幂等 ───────────────────────────────────────────────────────
const item3B3 = {
  id: "3B.3",
  name: "快速双击幂等（同一三元组 3 秒窗口）",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const p0 = pstate(api);
    const rid = pickRecharge(p0, 2003);
    const row = rechargeRow(rid);
    const rmb = Number(row?.rmb ?? 0);
    if (!(rmb > 0)) return fail(ev, "RechargeData 无行 " + rid);
    await gm(api, "addItem,99999," + (rmb * 2 + 10));
    await waitQuiet(); // r300 P0-1：同上，GM 落盘后再取基线
    const w0 = pstate(api);
    const voucher0 = bagCount(w0, "99999");
    const orders0 = Object.keys(w0.recharge?.orders ?? {}).length;
    const mark = logMark();
    api.clear();
    await api.send(476, { intValue: rid, intValue2: 0, intValue3: 0 });
    await api.send(476, { intValue: rid, intValue2: 0, intValue3: 0 });
    await api.wait(() => (logSince(mark).match(/RECHARGE 476 /g) ?? []).length >= 2, 8000);
    const seg = logSince(mark);
    const okCount = (seg.match(/RECHARGE 476 ok /g) ?? []).length;
    const dupLine = (seg.match(/RECHARGE 476 duplicate \S+/) ?? [])[0] ?? null;
    const codes = api.hits(476).map((h) => h.code);
    // r300 P0-1：双击幂等的判据是「只扣一次 + 只落一条订单」，等两个字段都到位再回读。
    const w1 = await waitPstate(api, (p) => bagCount(p, "99999") === voucher0 - rmb
      && Object.keys(p.recharge?.orders ?? {}).length === orders0 + 1);
    const voucher1 = bagCount(w1, "99999");
    const orders1 = Object.keys(w1.recharge?.orders ?? {}).length;
    ev.push("serverlog ok 行=" + okCount + " duplicate=" + (dupLine ?? "(无)"));
    ev.push("476 code=[" + codes.join(",") + "]");
    ev.push("代金券 Δ" + (voucher1 - voucher0) + "（期望 -" + rmb + "） 订单 " + orders0 + "→" + orders1);
    const pass = okCount === 1 && !!dupLine && codes.length >= 2 && codes.every((c) => c === 0) &&
      voucher1 === voucher0 - rmb && orders1 === orders0 + 1;
    return { pass, evidence: ev, note: pass ? "双击幂等：第二帧 duplicate、不重复扣费、只落一条订单" : "缺口：" + [okCount !== 1 && "ok 行数=" + okCount, !dupLine && "duplicate 行", !codes.every((c) => c === 0) && "回包 code", voucher1 !== voucher0 - rmb && "重复扣费", orders1 !== orders0 + 1 && "订单数"].filter(Boolean).join(", ") };
  },
};

// ── 3A.5 回归兑换 1341 ──────────────────────────────────────────────────────
const item3A5 = {
  id: "3A.5",
  name: "回归活动兑换 1341（真扣 I0120020 → 真发 10002 → 台账）",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const cur = "I0120020";
    const dhRow = configRows("HuiGuiActDHData").find((r) => String(r.id ?? "").trim() === "1");
    const awardCost = String(dhRow?.awards ?? "").split(";").map((s) => s.split(",")).find((a) => a[0] === "10002");
    const awardMoney = Number(awardCost?.[1] ?? 0);
    const curField = String(dhRow?.costCur ?? dhRow?.cost ?? "").split(";")[0];
    if (!(awardMoney > 0)) return fail(ev, "HuiGuiActDHData id=1 无可解析的 10002 奖励");
    await gm(api, "bsAdd," + cur + ",5");
    await waitQuiet(); // r300 P0-1：同上，GM 落盘后再取基线
    const w0 = pstate(api);
    const cost0 = bagCount(w0, cur);
    const money0 = walletOf(w0, "10002");
    const bought0 = Number(w0.hgAct?.dh?.["1"] ?? 0);
    const mark = logMark();
    api.clear();
    await api.send(1341, { strValue: "1", intValue: 1 });
    await api.wait(() => /HG 1341 (ok|fail)/.test(logSince(mark)), 5000);
    const seg = logSince(mark);
    const okLine = (seg.match(/HG 1341 ok id=1 n=1 cost=I0120020x[1-9]\d*/) ?? [])[0] ?? null;
    const code = api.lastAny(1341)?.code ?? null;
    // r300 P0-1：扣兑换币/发钱/写台账都在 world.save() 之后异步落盘 ⇒ 有界轮询等三者到位。
    const w1 = await waitPstate(api, (p) => bagCount(p, cur) === cost0 - 1
      && walletOf(p, "10002") === money0 + awardMoney && Number(p.hgAct?.dh?.["1"] ?? 0) === bought0 + 1);
    const cost1 = bagCount(w1, cur);
    const money1 = walletOf(w1, "10002");
    const bought1 = Number(w1.hgAct?.dh?.["1"] ?? 0);
    ev.push("serverlog: " + (okLine ?? (seg.match(/HG 1341 fail[^\n]*/) ?? [])[0] ?? "(无)"));
    ev.push("S2C_1341 ack code=" + code);
    ev.push("I0120020 " + cost0 + "→" + cost1 + " 钱 " + money0 + "→" + money1 + " 兑换台账 " + bought0 + "→" + bought1);
    const pass = !!okLine && code === 0 && cost1 === cost0 - 1 && money1 === money0 + awardMoney && bought1 === bought0 + 1;
    return { pass, evidence: ev, note: pass ? "1341 真扣兑换币、真发配置奖励 " + awardMoney + " 钻石、dh 台账 +1" : "缺口：" + [!okLine && "ok 日志", code !== 0 && "ack code", cost1 !== cost0 - 1 && "材料扣减", money1 !== money0 + awardMoney && "奖励发放", bought1 !== bought0 + 1 && "台账"].filter(Boolean).join(", ") };
  },
};

// ── 3A.6 春节巅峰 2044/2047 ────────────────────────────────────────────────
const item3A6 = {
  id: "3A.6",
  name: "春节巅峰 2044 任务 / 2047 礼包（充值积分 → 真发 → 重复拒绝）",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const w0 = pstate(api);
    const total = Number(w0.recharge?.total ?? 0);
    const task = configRows("SpringHuodongTaskData").filter((r) => r.hdId === "hd_chongqian" && Number(r.finishConditionPars) > 0).sort((a, b) => Number(a.finishConditionPars) - Number(b.finishConditionPars)).find((r) => total >= Number(r.finishConditionPars));
    if (!task) return { pass: null, evidence: ev.concat('recharge.total=' + total + '，低于最低档门槛 10'), note: '充值积分不足（total=' + total + '）：需先跑 3B.1/3B.2/3B.3 造 recharge.total，或换含充值台账的夹具' }; // order-audit 修法3：前置不足改 SKIP
    const tid = task.id;
    // 审计 §3：原来只验 10003 一条货币，同行道具奖励（如 I0020009）无人管。
    // 改成按配置把 awards 全部解析、逐条做背包/钱包前后比对；金带键 10003 也纳入同一套 want 表。
    const want2044 = parseItems(String(task.awards ?? ""));
    const goldAdd = Number(want2044.find(([t]) => String(t) === "10003")?.[1] ?? 0);
    const claimed = Number(w0.springPeakTask?.[tid] ?? 0) > 0;
    const snap2044a = walletSnapshot(api, want2044.map(([t]) => t));
    const mark = logMark();
    api.clear();
    await api.send(2044, { str: tid });
    await api.wait(() => /SPRING 2044 (ok|fail)/.test(logSince(mark)), 5000);
    const seg = logSince(mark);
    const okLine = (seg.match(new RegExp("SPRING 2044 ok id=" + tid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[^\n]*")) ?? [])[0] ?? null;
    const code = api.lastAny(2044)?.code ?? null;
    // r300 P0-1：发放/台账是 debounce 异步落盘 —— 正发轮询「台账 + 背包」到位，已领（拒绝）轮询文件静止。
    let w1;
    let snap2044b;
    if (claimed) {
      await waitQuiet();
      w1 = pstate(api);
      snap2044b = walletSnapshot(api, want2044.map(([t]) => t));
    } else {
      w1 = await waitPstate(api, (p) => Number(p.springPeakTask?.[tid] ?? 0) > 0);
      snap2044b = await waitWallet(api, snap2044a, Object.fromEntries(want2044));
    }
    const bad2044 = walletDiff(snap2044a, snap2044b, Object.fromEntries(want2044));
    ev.push("积分=" + total + " 任务=" + tid + " need=" + task.finishConditionPars + " 已领=" + claimed);
    ev.push("serverlog: " + (okLine ?? (seg.match(/SPRING 2044 fail[^\n]*/) ?? [])[0] ?? "(无)"));
    ev.push("S2C_2044 code=" + code + " 奖励核对（" + want2044.length + " 类）：" + want2044.map(([t, n]) => t + " " + snap2044a[t] + "→" + snap2044b[t] + "(期望+" + n + ")").join(", ") + " ⇒ 不符=" + bad2044.length);
    const grant2044 = want2044.length > 0 && bad2044.length === 0;
    const taskPass = claimed ? (code === -1 && /reason=claimed/.test(seg)) : (!!okLine && code === 0 && grant2044 && Number(w1.springPeakTask?.[tid] ?? 0) > 0);
    const w2 = pstate(api);
    const rankRow = configRows("SpringLiBaoData").find((r) => String(r.id ?? "").trim() === "hd_chongqian");
    const giftAdd = Number(String(rankRow?.dailyGift ?? "").split(";").map((s) => s.split(",")).find((a) => a[0] === "10004")?.[1] ?? 0);
    if (!(giftAdd > 0)) return fail(ev, "SpringLiBaoData hd_chongqian 无可解析的 10004 礼包奖励");
    const giftClaimed = Number(w2.springPeakGift?.hd_chongqian ?? 0) > 0;
    const gold2 = walletOf(w2, "10004");
    const mark2 = logMark();
    api.clear();
    await api.send(2047, { str: "hd_chongqian" });
    await api.wait(() => /SPRING 2047 (ok|fail)/.test(logSince(mark2)), 5000);
    const seg2 = logSince(mark2);
    const giftOk = (seg2.match(/SPRING 2047 ok rank=hd_chongqian[^\n]*/) ?? [])[0] ?? null;
    const code2 = api.lastAny(2047)?.code ?? null;
    // r300 P0-1：礼包发金币 + springPeakGift 台账同样是异步落盘 ⇒ 有界轮询；已领（拒绝）等文件静止。
    let w3;
    if (giftClaimed) { await waitQuiet(); w3 = pstate(api); }
    else w3 = await waitPstate(api, (p) => walletOf(p, "10004") === gold2 + giftAdd && Number(p.springPeakGift?.hd_chongqian ?? 0) > 0);
    const gold3 = walletOf(w3, "10004");
    ev.push("2047 serverlog: " + (giftOk ?? (seg2.match(/SPRING 2047 fail[^\n]*/) ?? [])[0] ?? "(无)"));
    ev.push("S2C_2047 code=" + code2 + " 金币 10004 " + gold2 + "→" + gold3 + " 已领=" + giftClaimed + " 配置奖励=" + giftAdd);
    const giftPass = giftClaimed ? (code2 === -1 && /reason=claimed/.test(seg2)) : (!!giftOk && code2 === 0 && gold3 === gold2 + giftAdd && Number(w3.springPeakGift?.hd_chongqian ?? 0) > 0);
    const pass = taskPass && giftPass;
    return { pass, evidence: ev, note: pass ? "2044 任务按充值积分发奖 + 2047 每榜一次礼包 + 重复拒绝" : "缺口：" + [!taskPass && "2044", !giftPass && "2047"].join(", ") };
  },
};


// ── 3A.2 年兽捐献 748 ──────────────────────────────────────────────────────
const item3A2 = {
  id: "3A.2",
  name: "年兽捐献 748（真扣材料 → 真发奖励 → 进度落 p.spring.nianDonate）",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    // 成本/奖励从 SpringConstData 现读（该表是 key/value 两列），不写死 I0120051/I0090165。
    const kv = {};
    for (const r of configRows("SpringConstData")) {
      const vals = Object.values(r);
      const k = String(r.name ?? r.key ?? vals[0] ?? "");
      kv[k] = r.value ?? vals[1];
    }
    const cost = String(kv.juanXianCost ?? "I0120051,1").split(",");
    const reward = String(kv.juanXianReward ?? "I0090165,1").split(",");
    const costId = cost[0].trim();
    const costPer = Math.max(1, Number(cost[1]) || 1);
    const rewardId = reward[0].trim();
    const rewardPer = Math.max(1, Number(reward[1]) || 1);
    const p0 = pstate(api);
    const cur0 = Math.max(0, Math.min(100, Number(p0.spring?.nianDonate ?? 0) || 0));
    if (cur0 >= 100) return { pass: null, evidence: ev.concat('年兽捐献已满 100%，需独立夹具重置 spring.nianDonate'), note: '年兽捐献已满 100%（p.spring.nianDonate 无 GM 重置）' }; // order-audit 修法2：夹具耗尽改 SKIP
    await gm(api, "addItem," + costId + "," + (costPer + 2));
    await waitQuiet(); // r300 P0-1：同上，GM 落盘后再取基线
    const w0 = pstate(api);
    const mat0 = bagCount(w0, costId);
    const rew0 = bagCount(w0, rewardId);
    const mark = logMark();
    api.clear();
    await api.send(748, { it: 1 });
    await api.wait(() => /SPRING 748 (ok|reject)/.test(logSince(mark)), 5000);
    const seg = logSince(mark);
    const okLine = (seg.match(/SPRING 748 ok want=\d+ cost=\d+ percent=\d+ got=\S+/) ?? [])[0] ?? null;
    const rejLine = (seg.match(/SPRING 748 reject [^\n]*/) ?? [])[0] ?? null;
    const it = api.last(748)?.d?.it ?? null;
    // r300 P0-1：扣材料/发奖励/推进度都是 debounce 异步落盘 ⇒ 有界轮询等材料与奖励到位；
    // 拒绝分支（材料不足）不写盘，等文件静止后取「材料未被扣」的证据。
    let w1;
    if (rejLine) { await waitQuiet(); w1 = pstate(api); }
    else w1 = await waitPstate(api, (p) => bagCount(p, costId) === mat0 - costPer && bagCount(p, rewardId) === rew0 + rewardPer);
    const mat1 = bagCount(w1, costId);
    const rew1 = bagCount(w1, rewardId);
    const cur1 = Math.max(0, Math.min(100, Number(w1.spring?.nianDonate ?? 0) || 0));
    ev.push("常量 juanXianCost=" + costId + "," + costPer + " juanXianReward=" + rewardId + "," + rewardPer);
    ev.push("serverlog: " + (okLine ?? rejLine ?? "(无 748 日志)"));
    ev.push("S2C_748 it=" + it + " / 存档 nianDonate " + cur0 + "→" + cur1);
    ev.push("材料 " + costId + " " + mat0 + "→" + mat1 + "(Δ" + (mat1 - mat0) + ", 期望 -" + costPer + ")");
    ev.push("奖励 " + rewardId + " " + rew0 + "→" + rew1 + "(Δ" + (rew1 - rew0) + ", 期望 +" + rewardPer + ")");
    if (rejLine) {
      // 拒绝也必须是「真实进度回显」：it 等于变动前的 cur0，且台账不变。
      const echoOk = Number(it) === cur0 && cur1 === cur0;
      const pass = echoOk && mat1 === mat0 && /reason=insufficient/.test(rejLine);
      return { pass, evidence: ev, note: pass ? "材料不足分支：回真实进度、不写台账（it=" + it + "=存档）" : "缺口：" + [!echoOk && "reject 回帧不是真实进度", /reason=insufficient/.test(rejLine) === false && "reason", mat1 !== mat0 && "材料被扣"].filter(Boolean).join(", ") };
    }
    const pass = !!okLine && Number(it) === cur1 && cur1 === cur0 + 1 &&
      mat1 === mat0 - costPer && rew1 === rew0 + rewardPer;
    return { pass, evidence: ev, note: pass ? "748 真扣真发：材料 -" + costPer + "、奖励 +" + rewardPer + "、进度 +1 且回帧=存档" : "缺口：" + [!okLine && "ok 日志", Number(it) !== cur1 && "回帧≠存档", cur1 !== cur0 + 1 && "进度未 +1", mat1 !== mat0 - costPer && "材料扣减", rew1 !== rew0 + rewardPer && "奖励发放"].filter(Boolean).join(", ") };
  },
};

// ── 3.4 团本战备 2142–2146 ─────────────────────────────────────────────────
const item34 = {
  id: "3.4",
  name: "团本战备 2142 签到 / 2143 面板 / 2144 领奖 / 2145 礼包 / 2146 购买",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    // 只清任务/礼包台账（zqtReset 保留战前签到，见 server/src/zhanqian.ts:527）。
    await gm(api, "zqtReset");
    await waitQuiet(); // r300 P0-1：zqtReset 的存档是 debounce 落盘，等静止后再取基线快照

    // ① 2141 面板：找 state=2（今天可签）那一行；补签行 state=6。
    api.clear();
    await api.send(2141, {});
    await api.wait(() => api.resps(2141).length > 0, 4000);
    const qd = api.last(2141)?.d ?? {};
    const signRows = configRows("ZhanQianSignData").filter((r) => Number(r.day) > 0);
    const byDay = {};
    for (const r of signRows) byDay[Number(r.day)] = r;
    const todayDay = Number((qd.awards ?? []).find((a) => Number(a.state) === 2)?.qdIndex ?? 0);
    const todayRow = byDay[todayDay] ?? null;
    ev.push("2141 loginDays=" + qd.loginDays + " awards=" + (qd.awards ?? []).length + " 今天 day=" + todayDay);
    let signOk = true;
    let signed = [];
    if (!todayRow) {
      // P0-3 修法：今天已签分支也必须真发一次 2142 并确认 code=-1 且台账不变，
      // 不允许再用 signed.length>0 这种不触发服务端调用的常量断言。
      const p = pstate(api);
      signed = p.zhanQian?.sign ?? [];
      ev.push("2142 今天已签（sign=" + JSON.stringify(signed) + "），发重复签到验证拒绝");
      if (!signed.length) {
        signOk = false;
        ev.push("2142 无可复用的已签 id，无法验证重复拒");
      } else {
        const n0 = signed.length;
        const mark = logMark();
        api.clear();
        await api.send(2142, { strValue: String(signed[0]), intValue: 0 });
        await api.wait(() => api.hits(2142).length > 0 || /ZHANQIAN 2142 /.test(logSince(mark)), 4000);
        const code = api.lastAny(2142)?.code ?? null;
        await waitQuiet(); // r300 P0-1：拒绝分支不写盘，等文件静止再取「台账不变」的证据
        const n1 = (pstate(api).zhanQian?.sign ?? []).length;
        ev.push("2142 已签再领 id=" + signed[0] + " code=" + code + " 台账 " + n0 + "→" + n1);
        signOk = code === -1 && n1 === n0;
      }
    } else {
      const p0 = pstate(api);
      const sign0 = (p0.zhanQian?.sign ?? []).length;
      // 发货核对：2142 日志 grants= 是 zqClaim 的计划条数（zhanqian.ts），删掉发货循环照样成立 ⇒
      // 必须按 ZhanQianSignData 该行 item 做背包/钱包含前比对（8 位护甲类道具走 bagCount）。
      const want2142 = parseItems(String(todayRow.item ?? ''));
      const bagSnap0 = walletSnapshot(api, want2142.map(([t]) => t));
      const mark = logMark();
      api.clear();
      await api.send(2142, { strValue: String(todayRow.id), intValue: 0 });
      await api.wait(() => /ZHANQIAN 2142 /.test(logSince(mark)), 5000);
      const seg = logSince(mark);
      const line = (seg.match(/ZHANQIAN 2142 claim id=\S+ grants=\d+/) ?? [])[0] ?? null;
      const code = api.lastAny(2142)?.code ?? null;
      const strs = (api.last(2142)?.d?.strs ?? []).map(String);
      const p1 = await waitPstate(api, (p) => (p.zhanQian?.sign ?? []).length === sign0 + 1);
      const sign1 = (p1.zhanQian?.sign ?? []).length;
      const bagSnap1 = await waitWallet(api, bagSnap0, Object.fromEntries(want2142));
      const bagBad = walletDiff(bagSnap0, bagSnap1, Object.fromEntries(want2142));
      ev.push("2142 领 id=" + todayRow.id + " 日志=" + (line ?? "(无)") + " code=" + code + " strs=" + JSON.stringify(strs));
      ev.push("2142 台账 sign " + sign0 + "→" + sign1);
      ev.push("2142 发货核对（" + want2142.length + " 类）：" + want2142.map(([t, n]) => t + " " + bagSnap0[t] + "→" + bagSnap1[t] + "(期望+" + n + ")").join(", ") + " ⇒ 不符=" + bagBad.length);
      signOk = !!line && code === 0 && strs.includes(String(todayRow.id)) && sign1 === sign0 + 1 && want2142.length > 0 && bagBad.length === 0;
      signed = p1.zhanQian?.sign ?? [];
    }

    // ② GM 造数：F_KillMonsterByTid（id=5 每日 / id=10 累计）、F_Hyd（id=8 每日 / id=9 累计）
    await gm(api, "zqtHyd,100");
    for (const r of configRows("ZhanQianTaskData")) {
      const cond = String(r.finishCondition ?? "").trim();
      if (cond !== "F_KillMonsterByTid") continue;
      const pars = String(r.finishConditionPars ?? "");
      const i = pars.lastIndexOf(",");
      const tids = (i >= 0 ? pars.slice(0, i) : pars).split("#").map((s) => s.trim()).filter(Boolean);
      const need = Math.max(1, Number(pars.slice(i + 1)) || 1);
      for (const t of tids) await gm(api, "zqtKill," + t + "," + need);
    }

    // ③ 2143 面板：13 条 + status ∈{1,2,3}
    api.clear();
    await api.send(2143, {});
    await api.wait(() => api.resps(2143).length > 0, 4000);
    const panel = api.last(2143)?.d ?? {};
    const tasks = panel.robotTask ?? [];
    const cfgTasks = configRows("ZhanQianTaskData").filter((r) => String(r.ID ?? "").trim().length > 0);
    const badStatus = tasks.filter((t) => ![1, 2, 3].includes(Number(t.status)));
    ev.push("2143 tasks=" + tasks.length + "(表 " + cfgTasks.length + ") 非法status=" + badStatus.length + " ready=" + tasks.filter((t) => Number(t.status) === 2).length);
    const panelOk = tasks.length === cfgTasks.length && badStatus.length === 0;

    // ④ 2144 领一条 status=2 的任务（type 取表内 type 列）
    const ready = tasks.filter((t) => Number(t.status) === 2);
    let claimOk = true;
    if (!ready.length) {
      ev.push("2144 跳过：造数后无 status=2 任务");
      claimOk = false;
    } else {
      const row = configRows("ZhanQianTaskData").find((r) => String(r.ID ?? "").trim() === String(ready[0].id));
      // 2144 的日志 grants=N/M 分子是真实成功发货数（index.ts:5465），但仍需背包前后比对交叉证明，
      // 防止「日志记了、货没入包」这一层被单独拿掉。
      const want2144 = parseItems(String(row?.awards ?? ""));
      await waitQuiet(); // r300 P0-1：前面的 zqtHyd/zqtKill 造数也是 debounce 落盘，先等静止再取基线
      const bagSnap0 = walletSnapshot(api, want2144.map(([t]) => t));
      const p2 = pstate(api);
      const before = {
        day: (p2.zhanQian?.dayClaim ?? []).length,
        season: (p2.zhanQian?.seasonClaim ?? []).length,
      };
      const mark = logMark();
      api.clear();
      await api.send(2144, { intValue: Number(row?.type ?? 1), strValue: String(ready[0].id) });
      await api.wait(() => /ZHANQIAN 2144 /.test(logSince(mark)), 5000);
      const seg = logSince(mark);
      const line = (seg.match(/ZHANQIAN 2144 claim id=\S+ grants=\d+\/\d+/) ?? [])[0] ?? null;
      const code = api.lastAny(2144)?.code ?? null;
      const after = (api.last(2144)?.d?.robotTask ?? []).find((t) => String(t.id) === String(ready[0].id));
      const ledgerOf = (p) => (Number(row?.day) === 1 ? (p.zhanQian?.dayClaim ?? []) : (p.zhanQian?.seasonClaim ?? []));
      const p3 = await waitPstate(api, (p) => ledgerOf(p).includes(String(ready[0].id)));
      const ledger = ledgerOf(p3);
      const gm = (seg.match(/grants=(\d+)\/(\d+)/) ?? []);
      const grantedN = Number(gm[1] ?? -1);
      const totalN = Number(gm[2] ?? -1);
      const bagSnap1 = await waitWallet(api, bagSnap0, Object.fromEntries(want2144));
      const bagBad = walletDiff(bagSnap0, bagSnap1, Object.fromEntries(want2144));
      ev.push("2144 领 id=" + ready[0].id + " 日志=" + (line ?? "(无)") + " code=" + code + " 领后status=" + (after?.status ?? "?") + " 台账含=" + ledger.includes(String(ready[0].id)) + " grants=" + grantedN + "/" + totalN + " 发货不符=" + bagBad.length);
      const grantOk = grantedN > 0 && grantedN === totalN && want2144.length > 0 && bagBad.length === 0;
      // 二次领取必须 already 拒绝
      const mark2 = logMark();
      api.clear();
      await api.send(2144, { intValue: Number(row?.type ?? 1), strValue: String(ready[0].id) });
      await api.wait(() => /ZHANQIAN 2144 /.test(logSince(mark2)) || api.hits(2144).length > 0, 5000);
      const again = api.lastAny(2144)?.code ?? null;
      ev.push("2144 二次 code=" + again + "（期望 -1）");
      claimOk = !!line && code === 0 && Number(after?.status) === 3 && ledger.includes(String(ready[0].id)) && again === -1 && grantOk;
      void before;
    }

    // ⑤ 2146 真购（必须先于 2145：2145 的 intValue 是真实已购次数，只有在真买过一次之后
    // 才能与非零台账交叉核对；否则期望恒 0，断言退化成「intValue===0」）。
    // 判据四条独立证据：回帧 it=已购次数、存档 zhanQian.gift[0][id] 递增、awards 逐项真入包、
    // 日志 grants 分子=分母；再买一次必须 sold-out 且台账不变。
    // tab1 付费档没有支付回调（server/src/zhanqian.ts:490 直接 reject paid），不测。
    let buyOk = true;
    let boughtAfter = { id: null, n: 0 };
    {
      const freeRow = configRows("ZhanQianGift2Data").find((r) => Number(r.currPrice ?? 0) === 0 && Number(r.buyNum ?? 0) > 0);
      if (!freeRow) { ev.push("2146 跳过：Gift2 无「免费且限量」档，无法免货币成交"); buyOk = false; }
      else {
        const want2146 = parseItems(String(freeRow.awards ?? ""));
        const ids2146 = want2146.map(([t]) => t);
        const snap0 = walletSnapshot(api, ids2146);
        const pg0 = pstate(api);
        const bought0 = Number(pg0.zhanQian?.gift?.["0"]?.[String(freeRow.id)] ?? 0);
        const mark6 = logMark();
        api.clear();
        await api.send(2146, { intValue: 0, strValue: String(freeRow.id) });
        await api.wait(() => /ZHANQIAN 2146 /.test(logSince(mark6)) || api.hits(2146).length > 0, 5000);
        const seg6 = logSince(mark6);
        const buyLine = (seg6.match(/ZHANQIAN 2146 buy \S+ tab=0 cost=\d+ grants=\d+\/\d+ count=\d+/) ?? [])[0] ?? null;
        const buyCode = api.lastAny(2146)?.code ?? null;
        const buyIt = Number(api.last(2146)?.d?.it ?? -1);
        // r300 P0-1：购买台账与发货都是 debounce 落盘 ⇒ 两处都走有界轮询
        const boughtAt = (p) => Number(p.zhanQian?.gift?.["0"]?.[String(freeRow.id)] ?? 0);
        const pg1 = await waitPstate(api, (p) => boughtAt(p) === bought0 + 1);
        const bought1 = boughtAt(pg1);
        const snap1 = await waitWallet(api, snap0, Object.fromEntries(want2146));
        const bagBad = walletDiff(snap0, snap1, Object.fromEntries(want2146));
        const gsm = (seg6.match(/grants=(\d+)\/(\d+)/) ?? []);
        const grantedN = Number(gsm[1] ?? -1);
        const totalN = Number(gsm[2] ?? -1);
        ev.push("2146 购买 id=" + freeRow.id + " 日志=" + (buyLine ?? "(无)") + " code=" + buyCode + " it=" + buyIt + " 台账 " + bought0 + "→" + bought1 + " 奖励 " + want2146.map(([t, n]) => t + "+" + n).join(",") + " ⇒ 发货不符=" + bagBad.length + " grants=" + grantedN + "/" + totalN);
        if (bought1 > bought0) boughtAfter = { id: String(freeRow.id), n: bought1 };
        // 「删掉发货循环」会让日志 grants 分子<分母、背包不变；两条都成立才算真发（道具 id 不区分纯数字与字母）。
        const firstOk = !!buyLine && buyCode === 0 && buyIt === bought1 && bought1 === bought0 + 1;
        const grantOk = want2146.length > 0 && bagBad.length === 0 && grantedN > 0 && grantedN === totalN;
        const mark7 = logMark();
        api.clear();
        await api.send(2146, { intValue: 0, strValue: String(freeRow.id) });
        await api.wait(() => /ZHANQIAN 2146 /.test(logSince(mark7)) || api.hits(2146).length > 0, 5000);
        const rejectLine = (logSince(mark7).match(/ZHANQIAN 2146 reject \S+ (\S+)/) ?? [])[0] ?? null;
        const againCode = api.lastAny(2146)?.code ?? null;
        await waitQuiet(); // r300 P0-1：sold-out 拒绝不写盘，等文件静止后取「台账不变」的证据
        const bought2 = Number(pstate(api).zhanQian?.gift?.["0"]?.[String(freeRow.id)] ?? 0);
        ev.push("2146 二次 code=" + againCode + " 日志=" + (rejectLine ?? "(无)") + " 台账 " + bought1 + "→" + bought2);
        const dupBuyOk = againCode === -1 && /sold-out/.test(rejectLine ?? "") && bought2 === bought1;
        buyOk = firstOk && grantOk && dupBuyOk;
      }
    }

    // ⑥ 2145 两个 tab：逐行核对礼包 id 与已购次数（与存档台账交叉），并额外要求刚买到的那一档
    // 在列表里显示为 N（N>=1）—— 若 zqtGiftList 改成恒回 0，这一步立刻红。
    api.clear();
    await api.send(2145, { it: 0 });
    await api.wait(() => api.resps(2145).length >= 1, 4000);
    const g0 = api.resps(2145)[0]?.d ?? {};
    await api.send(2145, { it: 1 });
    await api.wait(() => api.resps(2145).length >= 2, 4000);
    const g1 = api.resps(2145)[1]?.d ?? {};
    const p45 = pstate(api);
    const giftLedger = p45.zhanQian?.gift ?? {};
    const cfg0 = configRows("ZhanQianGift2Data").filter((r) => String(r.id ?? "").trim()).map((r) => String(r.id).trim());
    const cfg1 = configRows("ZhanQianGift1Data").filter((r) => String(r.id ?? "").trim()).map((r) => String(r.id).trim());
    const rowsMatch = (rows, ids, tab) => rows.length === ids.length && ids.every((id, i) => {
      const r = rows[i] ?? {};
      const cnt = Number(giftLedger[String(tab)]?.[id] ?? 0);
      return String(r.strValue) === id && Number(r.intValue) === cnt;
    });
    const rows0 = (g0.list ?? []).length;
    const rows1 = (g1.list ?? []).length;
    const shownBought = boughtAfter.id ? Number((g0.list ?? []).find((r) => String(r.strValue) === boughtAfter.id)?.intValue ?? -1) : -1;
    const ledgerBought = boughtAfter.id ? Number(giftLedger["0"]?.[boughtAfter.id] ?? 0) : -1;
    const boughtVisible = !boughtAfter.id || (boughtAfter.n >= 1 && shownBought === boughtAfter.n && ledgerBought === boughtAfter.n);
    const giftListOk = cfg0.length > 0 && cfg1.length > 0 && rowsMatch(g0.list ?? [], cfg0, 0) && rowsMatch(g1.list ?? [], cfg1, 1) && boughtVisible;
    ev.push("2145 tab0 rows=" + rows0 + "/表 " + cfg0.length + " tab1 rows=" + rows1 + "/表 " + cfg1.length + " 逐行id+台账次数=" + (rowsMatch(g0.list ?? [], cfg0, 0) && rowsMatch(g1.list ?? [], cfg1, 1)) + " 已购档显示=" + (boughtAfter.id ?? "(无)") + " 列表=" + shownBought + " 台账=" + ledgerBought + " 期望=" + boughtAfter.n);
    // ⑦ 5.1 交叉校验：已签的那一档再领必须被拒（2142 无专用拒绝日志 ⇒ 以 ack code + 台账不变为判据）
    let dupOk = true;
    if (signed.length) {
      const p5 = pstate(api);
      const n0 = (p5.zhanQian?.sign ?? []).length;
      api.clear();
      await api.send(2142, { strValue: String(signed[0]), intValue: 0 });
      await api.wait(() => api.hits(2142).length > 0, 4000);
      const code = api.lastAny(2142)?.code ?? null;
      await waitQuiet(); // r300 P0-1：拒绝不写盘，等文件静止后取「台账不变」的证据
      const n1 = (pstate(api).zhanQian?.sign ?? []).length;
      ev.push("2142 重复领 id=" + signed[0] + " code=" + code + " 台账 " + n0 + "→" + n1);
      dupOk = code === -1 && n1 === n0;
    } else { ev.push("2142 重复领跳过：无已签记录"); dupOk = false; }

    const pass = signOk && panelOk && claimOk && giftListOk && buyOk && dupOk;
    return { pass, evidence: ev, note: pass ? "2141/2142/2143/2144/2145/2146 全部落在真实台账（含重复领拒绝）" : "缺口：" + [!signOk && "2142 签到", !panelOk && "2143 面板", !claimOk && "2144 领奖/重复拒", !giftListOk && "2145 列表", !buyOk && "2146 购买", !dupOk && "2142 重复拒"].filter(Boolean).join(", ") };
  },
};
// ── 3.5 追赶助力 2062/2063/2064 ────────────────────────────────────────────
const item35 = {
  id: "3.5",
  name: "追赶助力 2062 面板 / 2063 领任务 / 2064 每日礼包（重复拒绝 + 台账前进）",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    await gm(api, "zgzlReset");
    await gm(api, "zgzlSignin");
    // 首次签到会把 F_EverydaySignin 置 1，Stage1 第一条（hyzx001）立即可领。
    api.clear();
    await api.send(2062, {});
    await api.wait(() => api.resps(2062).length > 0, 4000);
    const pan = api.last(2062)?.d ?? {};
    const info = pan.taskInfo ?? {};
    const tid = String(info.strValue ?? "").trim();
    const taskRows = configRows("TbJiaSuTaskData").filter((r) => String(r.id ?? "").trim());
    const row = taskRows.find((r) => String(r.id).trim() === tid);
    // 若当前条件族不是 F_EverydaySignin，用 GM 把对应台账造满（只支持三种有台账的条件族）。
    const cond = String(row.finishCondition ?? "").trim();
    const pars = String(row.finishConditionPars ?? "").trim();
    // P0-2 修法：行数常量（本表恰 35 行）与被测行为无关，改成「首领 id 必须命中本表真实任务、
    // 且必须是表内最小 Stage/taskOrder 那条、状态取值合法」。panelOk 必须在条件族分支之外求值：
    // 之前它被误放进 F_HydCount 的 else-if 块里，条件族一换就 ReferenceError（用例报 SKIP）。
    const stageOf = (r) => Number(r.Stage ?? r.stage ?? 0) || 0;
    const orderOf = (r) => Number(r.taskOrder ?? 0) || 0;
    const firstTask = taskRows.slice().sort((a, b) => stageOf(a) - stageOf(b) || orderOf(a) - orderOf(b))[0];
    ev.push("2062 taskInfo id=" + tid + " progress=" + info.intValue + " status=" + info.intValue2 + " dayReward=" + pan.dayReward + " 表行数=" + taskRows.length + " 首任务=" + (firstTask?.id ?? "?"));
    const panelOk = !!tid && !!row && [1, 2, 3].includes(Number(info.intValue2)) && !!firstTask && tid === String(firstTask.id).trim();
    if (!panelOk) return fail(ev, "2062 面板 taskInfo 不是表内真实首任务（id=" + tid + " 首任务=" + (firstTask?.id ?? "?") + "）");
    if (cond === "F_KillMonsterByTid") {
      const i = pars.lastIndexOf(",");
      const tids = (i >= 0 ? pars.slice(0, i) : pars).split("#").map((s) => s.trim()).filter(Boolean);
      const need = Math.max(1, Number(pars.slice(i + 1)) || 1);
      for (const t of tids) await gm(api, "zgzlKill," + t + "," + need);
    } else if (cond === "F_HydCount") {
      await gm(api, "zgzlHyd," + Math.max(1, Number(pars) || 1));
    }
    api.clear();
    await api.send(2062, {});
    await api.wait(() => api.resps(2062).length > 0, 4000);
    const pan2 = api.last(2062)?.d ?? {};
    const st2 = Number(pan2.taskInfo?.intValue2);
    ev.push("造数后 2062 status=" + st2 + " progress=" + pan2.taskInfo?.intValue + "（条件 " + cond + " pars=" + pars + "）");
    if (st2 !== 2) return fail(ev, "GM 造数后任务仍不可领（条件族 " + cond + " 无台账支持）");

    // 2063 领任务：真发奖 + 台账 claimed + 面板前进
    await waitQuiet(); // r300 P0-1：zgzlKill/zgzlHyd 造数也是 debounce 落盘，先等静止再取基线
    const p0 = pstate(api);
    const claimed0 = p0.zgzl?.claimed ?? [];
    // 背包快照必须在发帧之前取：2063 的发货在 handler 内同步完成，send 之后再取就是「领后」值了。
    const want2063 = parseItems(String(row.awards ?? ""));
    const bagSnap0 = walletSnapshot(api, want2063.map(([t]) => t));
    const mark = logMark();
    api.clear();
    await api.send(2063, { str: tid });
    await api.wait(() => /ZGZL 2063 /.test(logSince(mark)), 5000);
    const seg = logSince(mark);
    const claimLine = (seg.match(/ZGZL 2063 claim \S+ next=\S+ grants=\d+\/\d+/) ?? [])[0] ?? null;
    const claimCode = api.lastAny(2063)?.code ?? null;
    // 2063 日志 grants=N/M 分子是真实成功发货数（index.ts:9370）⇒ 解析并要求 N>0 且 N===M；
    // 再按本任务 awards 做背包前后比对交叉证明（审计 §3）。
    const cg = (claimLine?.match(/grants=(\d+)\/(\d+)/) ?? []);
    const claimGranted = Number(cg[1] ?? -1);
    const claimTotal = Number(cg[2] ?? -1);
    const pushedInfo = api.last(2063)?.d ?? null;
    const pushedPanel = api.resps(2062).length > 0;
    const p1 = await waitPstate(api, (p) => (p.zgzl?.claimed ?? []).includes(tid));
    const claimed1 = p1.zgzl?.claimed ?? [];
    const awardsN = String(row.awards ?? "").split(";").filter(Boolean).length;
    ev.push("2063 日志=" + (claimLine ?? "(无)") + " code=" + claimCode + " 表内奖励条数=" + awardsN + " 面板推送=" + pushedPanel);
    ev.push("2063 台账 claimed " + claimed0.length + "→" + claimed1.length + " 含本任务=" + claimed1.includes(tid));
    // 2063 的响应是新的 taskInfo：必须已经翻到下一条（id 变化或 status 重置）
    const nextId = String(pushedInfo?.strValue ?? "").trim();
    const bagSnap1 = await waitWallet(api, bagSnap0, Object.fromEntries(want2063));
    const bagBad = walletDiff(bagSnap0, bagSnap1, Object.fromEntries(want2063));
    ev.push("2063 响应 taskInfo id=" + (nextId || "(空)") + " status=" + (pushedInfo?.intValue2 ?? "-") + "（应翻到下一条 ≠ " + tid + "）");
    ev.push("2063 grants=" + claimGranted + "/" + claimTotal + " 发货核对（" + want2063.length + " 类）不符=" + bagBad.length);
    // 审计 §4：nextId 之前只进 ev 不参与判定 ⇒ 领完不前进也绿；而只判「≠ tid」也不够：
    // 把 zgCurrent 改成「领过一条就整段跳 Stage」（hyzx002–005 奖励永久丢失）时 nextId=hlys001
    // 依然 ≠ tid ⇒ 必须要求它是表内严格下一条（按 Stage/taskOrder 排序），且台账差集恰为 [tid]。
    const orderedIds = taskRows.slice().sort((a, b) => stageOf(a) - stageOf(b) || orderOf(a) - orderOf(b)).map((r) => String(r.id).trim());
    const idxCur = orderedIds.indexOf(tid);
    const expectNext = idxCur >= 0 ? (orderedIds[idxCur + 1] ?? "") : "";
    const claimedDiff = claimed1.filter((x) => !claimed0.includes(x));
    const nextOk = nextId === expectNext && claimedDiff.length === 1 && String(claimedDiff[0]) === tid;
    ev.push("2063 严格下一条=" + (expectNext || "(本班最后一条)") + " 台账差集=" + JSON.stringify(claimedDiff));
    const grantOk = claimGranted > 0 && claimGranted === claimTotal && want2063.length > 0 && bagBad.length === 0;
    const claimOk = !!claimLine && claimCode === 0 && claimed1.includes(tid) && claimed1.length === claimed0.length + 1 && pushedPanel && nextOk && grantOk;

    // 2063 二次领取必须 already 拒绝，且台账不变
    const mark2 = logMark();
    api.clear();
    await api.send(2063, { str: tid });
    await api.wait(() => /ZGZL 2063 /.test(logSince(mark2)), 5000);
    const seg2 = logSince(mark2);
    const againLine = (seg2.match(/ZGZL 2063 reject \S+ (\S+)/) ?? [])[0] ?? null;
    const againCode = api.lastAny(2063)?.code ?? null;
    await waitQuiet(); // r300 P0-1：already 拒绝不写盘，等文件静止后取「台账不变」的证据
    const claimed2 = (pstate(api).zgzl?.claimed ?? []);
    ev.push("2063 二次 code=" + againCode + " 日志=" + (againLine ?? "(无)") + " 台账 " + claimed1.length + "→" + claimed2.length);
    const dupOk = againCode === -1 && /already|not-current/.test(againLine ?? "") && claimed2.length === claimed1.length;

    // 2064 每日礼包：真发 + gift 台账 + 二次 already
    // 回帧 str 必须命中 TbMeiRiGiftData 真实档位 id，且按该档 awards 做背包前后比对（审计 §3：
    // 原来只看 str 非空，回任意假 id 且不发货也绿）。快照同样必须在发帧之前取。
    const g0 = pstate(api).zgzl?.gift ?? [];
    const giftRows = configRows("TbMeiRiGiftData").filter((r) => String(r.id ?? "").trim());
    const nextGiftRow = giftRows.find((r) => !g0.includes(String(r.id).trim())) ?? giftRows[0] ?? {};
    const want2064 = parseItems(String(nextGiftRow.awards ?? ""));
    const bagSnap4a = walletSnapshot(api, want2064.map(([t]) => t));
    const mark3 = logMark();
    api.clear();
    await api.send(2064, {});
    await api.wait(() => /ZGZL 2064 /.test(logSince(mark3)), 5000);
    const seg3 = logSince(mark3);
    const giftLine = (seg3.match(/ZGZL 2064 gift \S+ grants=\d+\/\d+/) ?? [])[0] ?? null;
    const giftRej = (seg3.match(/ZGZL 2064 reject (\S+)/) ?? [])[0] ?? null;
    const giftCode = api.lastAny(2064)?.code ?? null;
    const giftPayload = api.last(2064)?.d ?? null;
    const g1 = (await waitPstate(api, (p) => (p.zgzl?.gift ?? []).length === g0.length + 1)).zgzl?.gift ?? [];
    const gs = (giftLine?.match(/grants=(\d+)\/(\d+)/) ?? []);
    const gGranted = Number(gs[1] ?? -1);
    const gTotal = Number(gs[2] ?? -1);
    const bagSnap4b = await waitWallet(api, bagSnap4a, Object.fromEntries(want2064));
    const bagBad4 = walletDiff(bagSnap4a, bagSnap4b, Object.fromEntries(want2064));
    const giftIdOk = giftRows.some((r) => String(r.id).trim() === String(giftPayload?.str ?? "").trim());
    ev.push("2064 日志=" + (giftLine ?? giftRej ?? "(无)") + " code=" + giftCode + " 回帧str=" + (giftPayload?.str ?? "-") + "(命中表=" + giftIdOk + ") 台账 gift " + g0.length + "→" + g1.length + " 表档数=" + giftRows.length);
    ev.push("2064 grants=" + gGranted + "/" + gTotal + " 发货核对（" + want2064.length + " 类）不符=" + bagBad4.length);
    const giftGrantOk = gGranted > 0 && gGranted === gTotal && want2064.length > 0 && bagBad4.length === 0;
    const giftOk = !!giftLine && giftCode === 0 && g1.length === g0.length + 1 && giftIdOk && giftGrantOk;
    const mark4 = logMark();
    api.clear();
    await api.send(2064, {});
    await api.wait(() => /ZGZL 2064 /.test(logSince(mark4)), 5000);
    const seg4 = logSince(mark4);
    const giftAgain = (seg4.match(/ZGZL 2064 reject (\S+)/) ?? [])[0] ?? null;
    const giftAgainCode = api.lastAny(2064)?.code ?? null;
    await waitQuiet(); // r300 P0-1：already 拒绝不写盘，等文件静止后取「台账不变」的证据
    const g2 = pstate(api).zgzl?.gift ?? [];
    ev.push("2064 二次 code=" + giftAgainCode + " 日志=" + (giftAgain ?? "(无)") + " 台账 " + g1.length + "→" + g2.length);
    const giftDupOk = giftAgainCode === -1 && /already/.test(giftAgain ?? "") && g2.length === g1.length;

    const pass = panelOk && claimOk && dupOk && giftOk && giftDupOk;
    return { pass, evidence: ev, note: pass ? "2062 面板/2063 领任务+重复拒/2064 每日礼包+重复拒 全部落在真实台账" : "缺口：" + [!claimOk && "2063 领取", !dupOk && "2063 重复拒", !giftOk && "2064 礼包", !giftDupOk && "2064 重复拒"].filter(Boolean).join(", ") };
  },
};

// ── 5.1 重复领取 ───────────────────────────────────────────────────────────
// 三条互相独立的通道：452 签到（S2C_20）、2044 春节任务（reason=claimed）、2063 追赶（reason=already）。
const item51 = {
  id: "5.1",
  name: "重复领取一律拒绝（452 签到 / 2044 春节任务 / 2063 追赶助力）",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const cases = [];

    // ① 452：先领一档（未领的），再领同档
    const p0 = pstate(api);
    const claimed0 = (p0.qdClaimed ?? []).map(String);
    const days = Number(p0.loginDays ?? 0);
    const qdRows = configRows("QianDaoDayRewardData").filter((r) => String(r.id ?? "").trim());
    const target = qdRows.find((r) => Number(r.day) <= days && !claimed0.includes(String(r.id)));
    if (!target) { ev.push("452 跳过：loginDays=" + days + " 内已无可领档"); }
    else {
      // P0-1 修法：日志游标必须在首次领取之前取，否则首次真发奖不被计入 claimLog；
      // 判据也必须先证明首次领取成功且台账增加，再验重复领取被拒。
      const mark = logMark();
      api.clear();
      await api.send(452, { strValue: String(target.id), intValue: 0 });
      await api.wait(() => api.hits(452).length > 0 || api.hits(20).length > 0, 4000);
      const firstCode = api.lastAny(452)?.code ?? null;
      // r300 P0-1：452 领奖写盘是 debounce 异步的 ⇒ 有界轮询等台账出现本档
      const claimed1 = ((await waitPstate(api, (p) => (p.qdClaimed ?? []).map(String).includes(String(target.id)))).qdClaimed ?? []).map(String);
      ev.push("452 首领 id=" + target.id + " code=" + firstCode + " 台账含=" + claimed1.includes(String(target.id)));
      // 重复领取的日志窗口必须从「第二次发送之前」重新取：沿用首次发送前的 mark 会把首次
      // 真发奖的 QD CLAIM 也算进来，导致 claimLog 恒 true、这条判定永远失败（第 232 轮实测）。
      const markDup = logMark();
      api.clear();
      await api.send(452, { strValue: String(target.id), intValue: 0 });
      await api.wait(() => api.hits(20).length > 0 || api.hits(452).length > 0, 4000);
      const err = api.last(20)?.d?.errorNum ?? null;
      const again452 = api.hits(452).length;
      const claimLog = /QD CLAIM/.test(logSince(markDup));
      await waitQuiet(); // r300 P0-1：重复领被拒（不写盘）⇒ 等文件静止再取「台账不变」的证据
      const claimed2 = (pstate(api).qdClaimed ?? []).map(String);
      ev.push("452 重复领 ⇒ S2C_20 errorNum=" + err + " 再次452帧=" + again452 + " 新QD CLAIM日志=" + claimLog + " 台账 " + claimed1.length + "→" + claimed2.length);
      cases.push({ name: "452 签到", ok: firstCode === 0 && claimed1.includes(String(target.id)) && Number(err) === -1 && again452 === 0 && !claimLog && claimed2.length === claimed1.length });
    }

    // ② 2044：已领过的春节任务再领 ⇒ reason=claimed
    const peak = Object.keys(pstate(api).springPeakTask ?? {});
    if (!peak.length) { ev.push("2044 跳过：springPeakTask 为空（先跑 3A.6）"); }
    else {
      const mark = logMark();
      api.clear();
      await api.send(2044, { str: peak[0] });
      await api.wait(() => /SPRING 2044 /.test(logSince(mark)), 4000);
      const line = (logSince(mark).match(/SPRING 2044 fail[^\n]*/) ?? [])[0] ?? null;
      const code = api.lastAny(2044)?.code ?? null;
      ev.push("2044 重复领 id=" + peak[0] + " ⇒ code=" + code + " 日志=" + (line ?? "(无)"));
      cases.push({ name: "2044 春节任务", ok: code === -1 && /reason=claimed/.test(line ?? "") });
    }

    // ③ 2063：3.5 领过的追赶任务再领 ⇒ reason=already
    const zg = pstate(api).zgzl?.claimed ?? [];
    if (!zg.length) { ev.push("2063 跳过：zgzl.claimed 为空（先跑 3.5）"); }
    else {
      const mark = logMark();
      api.clear();
      await api.send(2063, { str: zg[0] });
      await api.wait(() => /ZGZL 2063 /.test(logSince(mark)), 4000);
      const line = (logSince(mark).match(/ZGZL 2063 reject \S+ (\S+)/) ?? [])[0] ?? null;
      const code = api.lastAny(2063)?.code ?? null;
      await waitQuiet(); // r300 P0-1：拒绝不写盘，等文件静止后取「台账不变」的证据
      const n1 = (pstate(api).zgzl?.claimed ?? []).length;
      ev.push("2063 重复领 id=" + zg[0] + " ⇒ code=" + code + " 日志=" + (line ?? "(无)") + " 台账 " + zg.length + "→" + n1);
      // 拒绝原因三档都算合法拒绝：already（同一条再领）/ not-current（领完后当前任务已前进）/ done。
      // 关键判据是 code=-1 且台账不变，reason 只用于说明拒绝语义。
      cases.push({ name: "2063 追赶助力", ok: code === -1 && /already|not-current|done/.test(line ?? "") && n1 === zg.length });
    }

    for (const c of cases) ev.push(c.name + " 重复拒=" + (c.ok ? "PASS" : "FAIL"));
    // 审计 §4：三条通道全部跑通才允许 PASS。原来 cases.length>=2 会让「第三条因前置缺失被跳过」
    // 与「三条都真拒」显示成同一个绿色结论；现在通道缺失一律 SKIP（pass=null）并在 note 说明。
    const CHANNELS = 3;
    if (cases.length < CHANNELS) {
      return { pass: null, evidence: ev, note: "只跑通 " + cases.length + "/" + CHANNELS + " 条通道（缺口道需先跑 3A.6/3.5 造数），无法判定全覆盖" };
    }
    const pass = cases.every((c) => c.ok);
    return { pass, evidence: ev, note: pass ? "重复领取在 " + cases.length + " 条独立通道上都回拒绝且台账不变" : "缺口：通过 " + cases.filter((c) => c.ok).length + "/" + cases.length };
  },
};

// ── 5.2 越界 / 畸形参数 ────────────────────────────────────────────────────
/** 第 236 轮（审计 §2.1）：拒绝类用例必须证明「失败分支没有半写入」。
 * 取一份覆盖所有被这些用例触碰的状态的指纹：钱包/台账/栏位/签到/战备购买计数。
 * 任一字段在「发帧 → 收到 -1」之间变化即判 FAIL——这正是 188 历史上「先写栏位再判空」的形态。
 * 用 JSON 字符串比对而不是逐字段 diff，是为了让新增台账字段自动纳入（宁可多变红，不可漏检）。 */
function rejectFingerprint(api) {
  const p = pstate(api);
  // 审计 P1-3 补强（第236轮）：playerOf 找不到角色时返回 {}，前后两次都是同一串默认值 ⇒
  // 「状态不变」恒真，负向用例全变假绿。角色必须在场，否则直接把 id 写进指纹让断言必然失败。
  if (!p || p.id === undefined) return "NO_PLAYER:" + (api?.role?.id ?? "?") + ":MISSING";
  const w = p?.wallets ?? {};
  const wkeys = Object.keys(w).sort();
  const wallets = wkeys.map((k) => k + "=" + w[k]).join(",");
  const orders = Object.keys(p?.recharge?.orders ?? {}).sort().join(",");
  const zq = JSON.stringify(p?.zhanQian?.gift ?? {});
  // P1-3（第236轮审计）：旧指纹漏了 1514 会触碰的 tfShouTong 与背包 items，
  // qdClaimed 只比 length（元素被替换会漏）。现在补全并把 qdClaimed 改成整串排序比对。
  const tf = p?.tfShouTong ?? {};
  const tfKeys = Object.keys(tf).sort();
  const tfStr = tfKeys.map((k) => k + "=" + tf[k]).join(",");
  const bag = Array.isArray(p?.items) ? p.items : Array.isArray(p?.bag) ? p.bag : [];
  const bagStr = bag
    .map((it) => String(it?.tempId ?? it?.itemId ?? "") + ":" + Number(it?.count ?? it?.num ?? 0))
    .sort()
    .join(",");
  const qd = (p?.qdClaimed ?? []).map((x) => String(x)).sort().join(",");
  return [
    "money=" + Number(p?.money ?? 0),
    "gold=" + Number(p?.gold ?? 0),
    "wallets=" + wallets,
    "orders=" + orders,
    "orderTotal=" + Number(p?.recharge?.total ?? 0),
    "skillQuick=" + JSON.stringify(p?.skillQuick ?? []),
    "qdClaimed=" + qd,
    "zqGift=" + zq,
    "tfShouTong=" + tfStr,
    "bag=" + bagStr,
  ].join("|");
}
const item52 = {
  id: "5.2",
  name: "越界/畸形参数拒绝（476 / 1514 / 188 / 452 / 2146 + 连接存活）",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const cases = [];

    /** 第 236 轮：跑一条拒绝用例并同时校验「状态指纹不变」。
     * 返回 {code, log, stateOk, stateNote}，stateOk=false 时把前后指纹一起记进证据。 */
    const rejectCase = async (name, msgId, body, logRe, hitIds) => {
      const before = rejectFingerprint(api);
      const mark = logMark();
      api.clear();
      await api.send(msgId, body);
      const ids = hitIds ?? [msgId];
      // P1-3（第236轮审计）：ctx.log 走 stdout（server/src/index.ts:15835），与 WS 帧不同通道，
      // 帧先到、日志后落盘是常态 ⇒ 有 logRe 时必须等「帧 + 日志」双到，否则偶发假红。
      await api.wait(
        () => ids.some((n) => api.hits(n).length > 0) && (!logRe || logRe.test(logSince(mark))),
        5000,
      );
      const after = rejectFingerprint(api);
      const code = msgId === 452
        ? (api.hits(20).length ? Number(api.last(20)?.d?.errorNum ?? 0) : (api.lastAny(452)?.code ?? null))
        : (api.lastAny(msgId)?.code ?? null);
      const log = logRe ? logRe.test(logSince(mark)) : undefined;
      // 角色缺失时两次指纹都是同一个 NO_PLAYER 哨兵，直接比会恒真 ⇒ 显式判负。
      const stateOk = !before.startsWith("NO_PLAYER:") && before === after;
      return {
        name, code, log, stateOk,
        stateNote: before.startsWith("NO_PLAYER:") ? "存档里找不到该角色，状态比对无法成立" : stateOk ? "" : before + " => " + after,
      };
    };

    // ① 476 不存在的充值档
    cases.push(await rejectCase("476 rechargeId=-1", 476, { intValue: -1, intValue2: 0, intValue3: 0 }));

    // ② 476 非法 intValue3（只接受 0/1）
    cases.push(await rejectCase("476 intValue3=7", 476, { intValue: 2001, intValue2: 0, intValue3: 7 }, /RECHARGE 476 bad intValue3=7/));

    // ③ 1514 不存在的地图层
    cases.push(await rejectCase("1514 map=m9999", 1514, { strValue: "m9999", intValue: 1 }));

    // ④ 188 全部非法条目 ⇒ 过滤后为空 ⇒ reject empty
    cases.push(await rejectCase("188 index=99 skillId=abc", 188, { skillQuick: [{ index: 99, skillId: "abc", auto: 0 }] }, /SKILLQUICK 188 reject empty/));

    // ⑤ 452 不存在的签到档（拒绝走 S2C_20 errorNum=-1）
    cases.push(await rejectCase("452 id=no-such-qd", 452, { strValue: "no-such-qd", intValue: 0 }, undefined, [20, 452]));

    // ⑥ 2146 未知礼包 id
    cases.push(await rejectCase("2146 gift=none", 2146, { intValue: 0, strValue: "gift-does-not-exist" }, /ZHANQIAN 2146 reject \S+ unknown-id/, [2146]));

    // ⑦ 2143 非法 tab（zqtGiftList 对非 0/1 回空列表，不是错误；只记证据不判红）
    api.clear();
    await api.send(2145, { it: 9 });
    await api.wait(() => api.hits(2145).length > 0, 4000);
    ev.push("2145 tab=9 ⇒ rows=" + ((api.last(2145)?.d?.list ?? []).length) + "（非 0/1 tab 回空列表，设计如此）");

    // ⑧ 连接存活探针
    api.clear();
    await api.send(9, { str: "hh" });
    const alive = await api.wait(() => api.hits(9).length > 0, 4000);

    // 审计 §2.1（第 236 轮）：旧判据只有 code===-1 + 日志正则 ⇒「先扣钱/先写栏位再返回 -1」照绿。
    // 现改为每条用例都带「发帧前后状态快照不变」断言，与 3A.7 的 188 空栏纪律统一。
    let okAll = true;
    for (const c of cases) {
      const okCode = Number(c.code) === -1;
      const okLog = c.log === undefined || c.log === true;
      const okState = c.stateOk !== false;
      c.ok = okCode && okLog && okState;
      if (!c.ok) okAll = false;
      ev.push(c.name + " ⇒ code=" + c.code + (c.log === undefined ? "" : " 日志=" + c.log) + (c.stateOk === false ? " 状态漂移=" + c.stateNote : " 状态不变") + (c.ok ? " PASS" : " FAIL"));
    }
    ev.push("连接存活（GM hh ack）=" + alive);
    const pass = okAll && alive;
    return { pass, evidence: ev, note: pass ? cases.length + " 类畸形参数全部回 -1 且服务未被打挂" : "缺口：" + cases.filter((c) => !c.ok).map((c) => c.name).join(", ") + (alive ? "" : ", 连接存活") };
  },
};

export const items = [item3B1, item3B2, item3B3, item3A5, item3A6, item3A2, item34, item35, item51, item52];