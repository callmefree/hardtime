// tools/realdevice/rdcases/p3-misc.mjs — P3 组：无设备直发的台账/拒绝/恢复类用例
//
// 覆盖 3A.7 快捷栏 188（保存→重登恢复→清空拒绝不半写）、3A.8 战报 642 诚实拒绝、
// 4.1 技能 CD 120/193、4.4 声望 11/225 + S2C_4.shengWangLv。
//
// 纪律：全部有界轮询（第 220 轮 F33①）；断言至少落在「帧 + 服务端日志 + 存档回读」两条独立证据上；
// 期望值一律从 server/data/config/*.txt 现读推导，不写死常数。
import { connect } from "../rd-proto.mjs";
import { readWorld, readServerLog, playerOf, configRows, tail } from "../rd-case-lib.mjs";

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
    const saved = (playerOf(readWorld(), api).skillQuick ?? []);
    ev.push("188 保存 日志=" + (line ?? "(无)") + " code=" + (r1 ? r1.code : "none"));
    ev.push("188 回包 skillQuick=" + JSON.stringify(r1 && r1.d ? r1.d.skillQuick : null));
    ev.push("存档 skillQuick=" + JSON.stringify(saved));
    const saveOk = !!line && !!r1 && r1.code === 0
      && saved.length === 2 && saved.every((s) => s.skillId === "10004" || s.skillId === "10005");
    if (!saveOk) return { pass: false, evidence: ev, note: "188 保存链路未闭环（日志/回包/存档至少一项不符）" };

    // ② 重登恢复：S2C_4.skillQuick 必须等于刚保存的两格（这一条是「真台账」与「内存假象」的分水岭）。
    const api2 = await relogin(api);
    try {
      await api2.wait(() => api2.last(4) !== null, 6000);
      const login = api2.last(4);
      const lq = (login && login.d ? login.d.skillQuick : null) ?? [];
      ev.push("重登 S2C_4.skillQuick=" + JSON.stringify(lq));
      const reloginOk = lq.length === 2
        && lq.some((x) => Number(x.index) === 0 && String(x.skillId) === "10004")
        && lq.some((x) => Number(x.index) === 1 && String(x.skillId) === "10005");
      if (!reloginOk) return { pass: false, evidence: ev, note: "重登后 S2C_4.skillQuick 与保存值不一致" };

      // ③ 清空：必须 code=-1 + reject 日志，且存档保持不变（防「先写盘再判空」的半写入回归）。
      const mark2 = logMark();
      api2.clear();
      await api2.send(188, { skillQuick: [] });
      await api2.wait(() => api2.lastAny(188) !== null, 4000);
      const seg2 = logSince(mark2);
      const rejectLine = /SKILLQUICK 188 reject empty/.test(seg2);
      const r3 = api2.lastAny(188);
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
    const mark = logMark();
    api.clear();
    await api.send(642, { str: "battle-does-not-exist" });
    await api.wait(() => api.lastAny(642) !== null, 4000);
    const seg = logSince(mark);
    const reject = (seg.match(/ARENA 642 reject no-combat-log/g) ?? []).length;
    const r = api.lastAny(642);
    const forged = api.hits(637).length;
    ev.push("642 code=" + (r ? r.code : "none") + " 载荷=" + JSON.stringify(r ? r.d : null));
    ev.push("拒绝日志条数=" + reject + " 同期 637 帧=" + forged);
    const pass = !!r && r.code === -1 && reject >= 1 && forged === 0;
    return {
      pass,
      evidence: ev,
      note: pass ? "642 拒绝码 + 拒绝日志双证，且未伪造 637 回放帧"
        : "缺口：" + [!r && "无回包", r && r.code !== -1 && "code 不为 -1", reject < 1 && "无拒绝日志", forged !== 0 && "出现 637 伪造帧"].filter(Boolean).join(", "),
    };
  },
};

// ── 4.1 技能 CD 120 / 193.cdTime ─────────────────────────────────────────
// 语义：scSet 写 CD 台账（p.skillCd），登录 S2C_193 的 skillList[0].cdTime 读 scRemaining。
// 判据：cdReset 后重登 cdTime=0（证明字段是活的、不是常数），再 cdSet 60000 重登落在 (0,60000]。
const item41 = {
  id: "4.1",
  name: "技能 CD 台账：cdSet → 重登 193.cdTime 反映剩余毫秒",
  device: false,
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
    await api.wait(() => api.hits(11).length > 0 || api.hits(225).length > 0, 5000);
    const seg = logSince(mark);
    const line = (seg.match(/GM [^\n]*swAdd[^\n]*/g) ?? []).pop() ?? null;
    const a11 = api.last(11);
    const a225 = api.last(225);
    const pts11 = a11 && a11.d ? (a11.d.attrs ?? []).find((a) => Number(a.key) === type) : null;
    const gotPts = pts11 ? Number(pts11.value) : null;
    const world = playerOf(readWorld(), api);
    const storedPts = Number(world.shengWang?.points?.[String(type)] ?? 0);
    const wantLv = swExpectLevel(type, amount);
    const gotLv = a225 && a225.d ? Number(a225.d.it2) : null;
    ev.push("swAdd type=" + type + " n=" + amount + " 日志=" + tail(line, 160));
    ev.push("S2C_11 type=" + type + " 点数=" + gotPts + " 存档点数=" + storedPts);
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