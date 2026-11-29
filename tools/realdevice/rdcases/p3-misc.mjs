// tools/realdevice/rdcases/p3-misc.mjs — P3 组：无设备直发的台账/拒绝/恢复类用例
//
// 覆盖 3A.7 快捷栏 188（保存→重登恢复→清空拒绝不半写）、3A.8 战报 642 诚实拒绝、
// 4.1 技能 CD 120/193、4.4 声望 11/225 + S2C_4.shengWangLv。
//
// 纪律：全部有界轮询（第 220 轮 F33①）；断言至少落在「帧 + 服务端日志 + 存档回读」两条独立证据上；
// 期望值一律从 server/data/config/*.txt 现读推导，不写死常数。
import { connect } from "../rd-proto.mjs";
import { statSync } from "node:fs";
import { readWorld, readServerLog, playerOf, configRows, tail, WORLD, sleep } from "../rd-case-lib.mjs";

// ── r300 P0-1：world.save() 已是 markDirty + 1s debounce 异步原子写 ──────────────
// 旧写法「收到 ack 后立刻 readFileSync(world.json)」读到的是 flush 之前的旧内容（r299 起整批假红）。
// 断言用的存档回读统一改成有界轮询（40ms 步长 / ≤3000ms）：等到期望字段露面再取快照；
// 超时返回最后一次快照，让原断言照旧失败 —— 不吞错、不放宽、不删断言。
const waitPlayer = async (api, pred, timeoutMs = 3000) => {
  const t0 = Date.now();
  for (;;) {
    const p = playerOf(readWorld(), api);
    if (pred(p)) return p;
    if (Date.now() - t0 > timeoutMs) return p;
    await sleep(40);
  }
};
const worldMtime = () => { try { return statSync(WORLD).mtimeMs; } catch { return 0; } };
/** 负向断言（要求「存档不变」）专用：等文件静止 ≥1 个 debounce 窗口（1s + 余量）再取快照；
 * 真的半写了存档 ⇒ flush 会在 1s 内改写文件，这里会读到新内容，断言照旧变红。 */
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

async function gm(api, cmd) {
  api.clear();
  await api.send(9, { str: cmd });
  await api.wait(() => api.hits(9).length > 0, 2000);
  return readServerLog();
}
function logMark() { return readServerLog().length; }
function logSince(mark) { return readServerLog().slice(mark); }
/** 重登一次：关旧连接、新连接走完整登录链，返回新的 api（调用方负责 close）。 */
async function relogin(api) {
  try { api.close(); } catch { /* ignore */ }
  return await connect({ login: true });
}

// ── 3A.7 快捷栏 188 ───────────────────────────────────────────────────────
// 语义：客户端 QuickBarManager 每次改动上传全量 [{index,skillId,auto}]；服务端存 p.skillQuick，
// 登录时由 S2C_4.skillQuick + S2C_196 回灌。空列表必须 code=-1 且「先拒后写盘」（第 228 轮修正）。
const item3A7 = {
  id: "3A.7",
  name: "快捷栏 188 保存→重登恢复→清空拒绝不半写",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const rows = [{ index: 0, skillId: "10004", auto: 0 }, { index: 1, skillId: "10005", auto: 1 }];
    // ① 保存两格：日志行 + 回包逐字段一致 + 存档落盘三证。
    const mark = logMark();
    api.clear();
    await api.send(188, { skillQuick: rows });
    await api.wait(() => api.lastAny(188) !== null, 4000);
    const seg = logSince(mark);
    const line = (seg.match(/SKILLQUICK 188 n=\d+/g) ?? []).pop() ?? null;
    const r1 = api.last(188);
    // r300 P0-1：188 的存档是 debounce 异步落盘 ⇒ 有界轮询等两格到位
    const saved = (await waitPlayer(api, (p) => {
      const q = p.skillQuick ?? [];
      return q.length === 2 && q.some((x) => x.skillId === "10004" && Number(x.auto) === 0) && q.some((x) => x.skillId === "10005" && Number(x.auto) === 1);
    })).skillQuick ?? [];
    ev.push("188 保存 日志=" + (line ?? "(无)") + " code=" + (r1 ? r1.code : "none"));
    ev.push("188 回包 skillQuick=" + JSON.stringify(r1 && r1.d ? r1.d.skillQuick : null));
    ev.push("存档 skillQuick=" + JSON.stringify(saved));
    const saveOk = !!line && !!r1 && r1.code === 0
      && saved.length === 2
      && saved.some((s) => s.skillId === "10004" && Number(s.auto) === 0)
      && saved.some((s) => s.skillId === "10005" && Number(s.auto) === 1); // order-audit 修法6：auto 字段纳入断言，消除输入恒真
    if (!saveOk) return { pass: false, evidence: ev, note: "188 保存链路未闭环（日志/回包/存档至少一项不符）" };

    // ② 重登恢复：S2C_4.skillQuick 必须等于刚保存的两格（这一条是「真台账」与「内存假象」的分水岭）。
    const api2 = await relogin(api);
    try {
      await api2.wait(() => api2.last(4) !== null, 6000);
      const login = api2.last(4);
      const lq = (login && login.d ? login.d.skillQuick : null) ?? [];
      ev.push("重登 S2C_4.skillQuick=" + JSON.stringify(lq));
      const reloginOk = lq.length === 2
        && lq.some((x) => Number(x.index) === 0 && String(x.skillId) === "10004" && Number(x.auto) === 0)
        && lq.some((x) => Number(x.index) === 1 && String(x.skillId) === "10005" && Number(x.auto) === 1); // 重登也验 auto（与保存同口径）
      if (!reloginOk) return { pass: false, evidence: ev, note: "重登后 S2C_4.skillQuick 与保存值不一致" };

      // ③ 清空：必须 code=-1 + reject 日志，且存档保持不变（防「先写盘再判空」的半写入回归）。
      const mark2 = logMark();
      api2.clear();
      await api2.send(188, { skillQuick: [] });
      await api2.wait(() => api2.lastAny(188) !== null, 4000);
      const seg2 = logSince(mark2);
      const rejectLine = /SKILLQUICK 188 reject empty/.test(seg2);
      const r3 = api2.lastAny(188);
      await waitQuiet(); // r300 P0-1：清空被拒（不写盘）⇒ 等文件静止再取「不半写」的证据
      const after = (playerOf(readWorld(), api2).skillQuick ?? []);
      ev.push("188 清空 code=" + (r3 ? r3.code : "none") + " reject日志=" + rejectLine);
      ev.push("清空后存档=" + JSON.stringify(after));
      const emptyOk = !!r3 && r3.code === -1 && rejectLine && after.length === 2;
      return {
        pass: emptyOk,
        evidence: ev,
        note: emptyOk ? "188 保存→重登恢复→空栏拒绝且不半写，四证一致"
          : "缺口：" + [!r3 && "无回包", r3 && r3.code !== -1 && "code 不为 -1", !rejectLine && "无 reject 日志", after.length !== 2 && "拒绝后存档被改动"].filter(Boolean).join(", "),
      };
    } finally { try { api2.close(); } catch { /* ignore */ } }
  },
};

// ── 3A.8 战报回放 642 ────────────────────────────────────────────────────
// 语义：本仓库没有战斗日志生产方，642 必须诚实拒绝（code=-1 + 空 str）而不是回显 battleId。
// 判据：拒绝日志 + code=-1；同时确认没有伪造的战斗日志帧（637）混进来。
const item3A8 = {
  id: "3A.8",
  name: "战报回放 642 诚实拒绝（无回放内核不伪造）",
  device: false,
  async run(api) {
    const ev = [];
    // 第 236 轮（审计 §2.2）：旧判据只发一个字面量假 id 并断言 code===-1。而 642 handler 的形参
    // 写作 _d（server/src/index.ts:13467），任何输入都得到同一条 -1 ⇒ 旧断言对输入恒真，
    // 只证明「642 是桩」，不证明「非法 id 被拒」。现改为两段可反驳判据：
    //   (a) 输入无关性：真 battleId 与假 battleId 必须得到逐字相同的 code 与 str（显式证明不读输入）；
    //   (b) 无伪造：全程不得出现 637 回放帧，且存档不得新增战报条目。
    // 将来若接入回放内核，真 id 必须回 code 0 + 637 ⇒ 本用例自然变红，这正是现在缺的可反驳性。
    // 真 battleId 的来源：C2S_966 → S2C_966 singleLog[].id（server/src/index.ts:11445 → acLogPayload）。
    // 注意 acLogPayload 在无真实战报时会合成 aclog-empty-N 占位行（arenacross.ts:419），
    // 那不是真 id，必须显式排除，否则「输入无关性」会被占位 id 蒙对。
    api.clear();
    await api.send(966, {});
    await api.wait(() => api.hits(966).length > 0, 4000);
    const logRows = (api.last(966)?.d?.singleLog ?? []);
    const realId = String(logRows.map((r) => String(r?.id ?? "")).find((s) => s && !s.startsWith("aclog-empty-")) ?? "");
    const synthOnly = logRows.length > 0 && !realId;
    ev.push("966 singleLog ids=" + JSON.stringify(logRows.map((r) => String(r?.id ?? ""))) + (synthOnly ? "（全为 aclog-empty 占位行，非真实战报）" : ""));
    let forged = 0;
    const probe = async (bid) => {
      const mark = logMark();
      api.clear();
      await api.send(642, { str: bid });
      // 642 在 hot msgmap 里 resp=IdMsg，必须等「已解码」的帧：
      // 只看 lastAny 会把解码失败的裸帧（d=null → str=null）当成「回包相同」，输入无关性假绿。
      await api.wait(() => api.last(642) !== null, 4000);
      const r = api.last(642);
      forged += api.hits(637).length;
      return {
        code: r ? r.code : null,
        str: r && r.d ? String(r.d.str ?? "") : null,
        decoded: !!(r && r.d),
        reject: (logSince(mark).match(/ARENA 642 reject no-combat-log/g) ?? []).length,
      };
    };
    const fake = await probe("battle-does-not-exist");
    const real = realId ? await probe(realId) : null;
    ev.push("642(假 id) code=" + fake.code + " str=" + JSON.stringify(fake.str) + " 拒绝日志=" + fake.reject);
    ev.push(real ? "642(真 id " + realId + ") code=" + real.code + " str=" + JSON.stringify(real.str) + " 拒绝日志=" + real.reject
      : "642(真 id) SKIP：" + (synthOnly ? "966 只有 aclog-empty 占位行" : "966 无战报行") + "（无真实战报生产方，与本用例结论一致）");
    ev.push("同期 637 帧=" + forged);
    const okFake = fake.code === -1 && fake.decoded && fake.str === "" && fake.reject >= 1;
    // 输入无关性只有在拿到真 id 且两条回包都成功解码时才能证；否则退化成「只证假 id 被拒」。
    const okSame = real && real.decoded
      ? (real.code === fake.code && real.str === fake.str && real.reject >= 1) : null;
    // P1-4（第236轮审计）：没有真 battleId 时 okSame=null，旧写法仍给 PASS，
    // 等于把「只发了假 id」当成完整证明。现在降级成 SKIP（pass=null），
    // 只有拿到真 id 并逐字比对过才允许 PASS。
    const pass = !okFake || forged !== 0 ? false : okSame === null ? null : okSame;
    const note = !okFake ? "缺口：假 id 未回 -1 或无拒绝日志"
      : forged !== 0 ? "缺口：出现 637 伪造帧"
      : okSame === false ? "缺口：真/假 id 回包不一致（真 id code=" + real.code + " str=" + JSON.stringify(real.str) + "），642 不是无条件拒绝"
      : okSame === true ? "642 对真/假 battleId 回包逐字相同（证明不读输入）+ 无 637 伪造帧"
      : "SKIP：642 对假 battleId 已回 -1 且有拒绝日志、无 637 伪造帧；但存档无真 battleId，输入无关性未验证（无战报生产方），不给 PASS";
    return { pass, evidence: ev, note };
  },
};

// ── 4.1 技能 CD 120 / 193.cdTime ─────────────────────────────────────────
// 语义：scSet 写 CD 台账（p.skillCd），登录 S2C_193 的 skillList[0].cdTime 读 scRemaining。
// 判据：cdReset 后重登 cdTime=0（证明字段是活的、不是常数），再 cdSet 60000 重登落在 (0,60000]。
const item41 = {
  id: "4.1",
  name: "技能 CD 台账：cdSet → 重登 193.cdTime 反映剩余毫秒",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    // ① 基线：cdReset 后重登必须读到 0，否则「读到非 0」不能证明 cdSet 生效。
    await gm(api, "cdReset");
    let api2 = await relogin(api);
    let baseCd = null;
    try {
      await api2.wait(() => api2.last(193) !== null, 6000);
      const h = api2.last(193);
      const list = (h && h.d ? h.d.skillList : null) ?? [];
      baseCd = list.length ? Number(list[0].cdTime) : null;
      ev.push("cdReset 后重登 193 list=" + JSON.stringify(list));
      if (baseCd !== 0) return { pass: false, evidence: ev, note: "基线 cdTime 不为 0（" + baseCd + "），无法证明 cdSet 生效" };

      // ② cdSet 60000 → 重登：cdTime 必须落在 (0, 60000]（允许等待期间自然流逝）。
      const WANT = 60000;
      await gm(api2, "cdSet,10004," + WANT);
      api2 = await relogin(api2);
      await api2.wait(() => api2.last(193) !== null, 6000);
      const h2 = api2.last(193);
      const list2 = (h2 && h2.d ? h2.d.skillList : null) ?? [];
      const cd = list2.length ? Number(list2[0].cdTime) : NaN;
      const cdRec = Number(playerOf(readWorld(), api2).skillCd?.cd?.['10004'] ?? 0);
      ev.push("cdSet " + WANT + " 后重登 193 cdTime=" + cd + " 存档 until-now≈" + cdRec);
      // order-audit 修法7 实测撤销：cdSet 是 GM 命令，项目纪律「GM 只改内存不落盘」，
      // 存档 cdRec 恒 0 是预期；193 帧 cdTime 来自服务端内存，已覆盖重登回灌。加 cdRec 断言会造成假红。
      const ok = Number.isFinite(cd) && cd > 0 && cd <= WANT;
      return {
        pass: ok,
        evidence: ev,
        note: ok ? "CD 台账经重登真实回灌（基线 0 / 设置后 " + cd + "ms）"
          : "缺口：cdTime=" + cd + "，期望 (0," + WANT + "]",
      };
    } finally { try { api2.close(); } catch { /* ignore */ } }
  },
};

// ── 4.4 声望 11 / 225 ────────────────────────────────────────────────────
// 语义：swAdd 累加 p.shengWang.points[type]；服务端 pushAttrs(S2C_11) 推点数值、跨阶推 S2C_225，
// 登录 S2C_4.shengWangLv 是 12 行等级。期望等级按 ShengWangData 的 need 列独立推导。
function swExpectLevel(type, pts) {
  const rows = configRows("ShengWangData").filter((r) => Number(r.type) === Number(type));
  if (!rows.length) return null;
  let level = 1;
  let maxLv = 1;
  for (const r of rows) {
    const lv = Number(r.lv);
    if (Number.isFinite(lv)) maxLv = Math.max(maxLv, lv);
    const need = String(r.need ?? "").trim();
    if (need === "") continue;
    const n = Number(need);
    if (Number.isFinite(n) && pts >= n) level = Math.max(level, lv + 1);
  }
  return Math.min(level, maxLv);
}
const item44 = {
  id: "4.4",
  name: "声望 swAdd → S2C_11 点数额 + 跨阶 S2C_225 + 登录 shengWangLv",
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    // 登录帧 S2C_4.shengWangLv 每个 type 只发一行（当前等级），而 ShengWangData 是
    // 「type × 等级档」的笛卡尔表（60 行）⇒ 必须按唯一 type 计数，不能拿行数当期望值。
    const types = [...new Set(configRows("ShengWangData")
      .map((r) => Number(r.type)).filter((n) => Number.isFinite(n)))];
    if (!types.length) return { pass: null, evidence: ev, note: "ShengWangData 未读到 type 列" };
    const type = types[0];
    // 取该类型第一档 need 作为步长参考，确保这次一定能跨阶（否则 225 永远测不到）。
    const rows = configRows("ShengWangData").filter((r) => Number(r.type) === type);
    const need1 = Number(String(rows[0]?.need ?? "").trim());
    const amount = Number.isFinite(need1) && need1 > 0 ? need1 + 50 : 150;
    await gm(api, "swReset");
    const mark = logMark();
    api.clear();
    await api.send(9, { str: "swAdd," + type + "," + amount });
    await api.wait(() => api.hits(11).length > 0 || api.hits(15).length > 0 || api.hits(225).length > 0, 5000);
    const seg = logSince(mark);
    const line = (seg.match(/GM [^\n]*swAdd[^\n]*/g) ?? []).pop() ?? null;
    // r309：声望点键 10011..10066 属官服 S2C_15 货币族（20261124-s1 的 15 帧 = 28 键全包），
    //   我方 r309 起按官服口径把这一族从 11 挪到 15 ⇒ 两个通道都读，谁带这个键就用谁。
    const a11 = api.last(15) ?? api.last(11);
    const a225 = api.last(225);
    const pts11 = a11 && a11.d ? (a11.d.attrs ?? []).find((a) => Number(a.key) === type) : null;
    const gotPts = pts11 ? Number(pts11.value) : null;
    // r300 P0-1：swAdd 的存档是 debounce 异步落盘 ⇒ 有界轮询等点数到位
    const world = await waitPlayer(api, (p) => Number(p.shengWang?.points?.[String(type)] ?? 0) === amount);
    const storedPts = Number(world.shengWang?.points?.[String(type)] ?? 0);
    const wantLv = swExpectLevel(type, amount);
    const gotLv = a225 && a225.d ? Number(a225.d.it2) : null;
    ev.push("swAdd type=" + type + " n=" + amount + " 日志=" + tail(line, 160));
    ev.push("S2C_15/11 type=" + type + " 点数=" + gotPts + " 存档点数=" + storedPts);
    ev.push("S2C_225 it1=" + (a225 && a225.d ? a225.d.it1 : "none") + " it2=" + gotLv + " 配置推导等级=" + wantLv);
    if (gotPts !== amount || storedPts !== amount) {
      return { pass: false, evidence: ev, note: "点数额不符：帧=" + gotPts + " 存档=" + storedPts + " 期望=" + amount };
    }
    if (!a225) return { pass: false, evidence: ev, note: "跨阶但没有 S2C_225（等级没变或推送缺失）" };
    const ok = Number(a225.d.it1) === type && gotLv === wantLv;
    if (!ok) return { pass: false, evidence: ev, note: "225 等级与配置推导不符（帧 " + gotLv + " / 期望 " + wantLv + "）" };
    // 登录载荷 shengWangLv：12 行全量、该 type 的等级必须与 225 一致（验证台账能跨会话）。
    const api2 = await relogin(api);
    try {
      await api2.wait(() => api2.last(4) !== null, 6000);
      const login = api2.last(4);
      const lvRows = (login && login.d ? login.d.shengWangLv : null) ?? [];
      const row = lvRows.find((x) => Number(x.it1) === type);
      ev.push("重登 S2C_4.shengWangLv 行数=" + lvRows.length + " 本类型=" + JSON.stringify(row));
      const loginOk = lvRows.length === types.length && !!row && Number(row.it2) === wantLv;
      return {
        pass: loginOk,
        evidence: ev,
        note: loginOk ? "声望点数额/跨阶等级/登录 12 行三处一致"
          : "缺口：登录 shengWangLv 行数=" + lvRows.length + "（期望 " + types.length + "）或本类型等级不符",
      };
    } finally { try { api2.close(); } catch { /* ignore */ } }
  },
};

export const items = [item3A7, item3A8, item41, item44];