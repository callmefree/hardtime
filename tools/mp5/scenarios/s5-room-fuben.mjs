// tools/mp5/scenarios/s5-room-fuben.mjs — 场景 s5：副本房间 + 5 人进本 / 战斗 / 掉落 / 结算（只诊断，不改 server/src）。
// 端口 9364，隔离产物 /workspace/.tmp/b11a/mp5-s5/。状态只用 ok | partial | broken。
import { readFileSync } from "node:fs";
import { newClient, item, fmtFrame, sleep } from "../lib.mjs";

export const meta = { id: "s5", title: "副本房间 + 5 人进本/战斗/掉落/结算" };

const MAP = "f1001";
const TEAM_MAP = "T_f1001";

const clip = (s, n = 190) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const pick = (log, needle, n = 170) => {
  const i = String(log ?? "").indexOf(needle);
  return i < 0 ? "" : clip(String(log).slice(i, i + n + 60), n);
};
const lastOf = (a) => (a.length ? a[a.length - 1] : null);
const of = (c, id, pred = () => true) => c.frames.filter((f) => f.id === id && pred(f));
const roomFrames = (c) => c.frames.filter((f) => (f.id === 303 || f.id === 703) && f.body);

function monstersOf(c) {
  const out = new Map();
  for (const f of c.frames) {
    if (f.id !== 17 || !f.body) continue;
    for (const m of f.body.monsterMsgList ?? []) {
      if (m && m.id != null && !out.has(String(m.id))) out.set(String(m.id), m);
    }
  }
  return [...out.values()];
}

async function waitMonsters(c, min = 1, ms = 6000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const list = monstersOf(c);
    if (list.length >= min) return list;
    await sleep(100);
  }
  return monstersOf(c);
}

const castAt = (c, mapId, m) => c.send(111, {
  skillId: "10004001", mapId, targetId: String(m.id), targetList: [String(m.id)], dir: 0,
  selfX: Number(m.x) || 0, selfY: -(Number(m.y) || 0),
}, { wait: 220 });

// 单刀可能被 DODGE/招架（attackResult 0/3/6），必须按 111 的 death actor 确认死亡后重试。
async function killMonster(c, mapId, m, tries = 8) {
  for (let i = 0; i < tries; i += 1) {
    const from = c.frames.length;
    await castAt(c, mapId, m);
    await sleep(120);
    const dead = c.frames.slice(from).some((fr) => fr.id === 111 && (fr.body?.actors ?? []).some((a) => String(a.id) === String(m.id) && Number(a.death) === 1));
    if (dead) return true;
  }
  return false;
}

export async function run(env) {
  const items = [];
  const roles = env.roles;
  const cs = roles.map((r, i) => newClient({ port: env.port, codec: env.codec }, "c" + (i + 1)));
  await Promise.all(cs.map((c) => c.open()));
  const lr = [];
  for (let i = 0; i < cs.length; i += 1) lr.push(await cs[i].login(roles[i].acc, roles[i].id));
  const bad = lr.map((r, i) => (r.ok ? "" : "c" + (i + 1) + ":" + r.step)).filter(Boolean);
  if (bad.length) {
    items.push(item("0. 5 人登录", "broken", "登录失败 " + bad.join(",") + " " + clip(fmtFrame(lr[0].frame))));
    cs.forEach((c) => c.close());
    return items;
  }
  await sleep(300);
  let w0 = null;
  try { w0 = JSON.parse(readFileSync(env.worldPath, "utf8")); } catch { w0 = null; }
  const rec0 = roles.map((r) => ((w0?.players ?? []).find((p) => p.accountId === r.acc)));
  const clears0 = rec0.map((p) => Number(p?.fubenClears?.[MAP] ?? 0));
  const money0 = rec0.map((p) => Number(p?.money ?? -1));
  let monsAll = [];

  // ── ① 310 匹配（RoomMatch 无 resp 类型） ─────────────────────────
  const L1 = env.serverLog().length;
  cs[0].clear();
  await cs[0].send(310, { mapId: MAP, type: 0 }, { wait: 0 });
  await sleep(700);
  const f310 = of(cs[0], 310);
  const lg1 = env.serverLog().slice(L1);
  const enc310 = pick(lg1, "!! encode S2C_310 failed");
  const m310 = pick(lg1, "ROOM MATCH");
  const u311 = await cs[0].send(311, {}, { wait: 0 });
  const f311 = await cs[0].waitCode(311, u311, 3000);
  const room310 = String(f311?.body?.roomId ?? "");
  items.push(item("① 310 匹配：客户端是否收到 S2C_310 帧", f310.length ? "ok" : "broken",
    "客户端 310 帧=" + f310.length + "；server.log「" + (enc310 || "(无 encode 报错)") + "」"));
  items.push(item("①b 310 匹配：房间是否真在服务端建出（311 查房）", f311?.code === 0 && !!room310 ? "ok" : "broken",
    "311 code=" + f311?.code + " roomId=" + room310 + " leaderId=" + f311?.body?.leaderId +
    " playersNum=" + f311?.body?.playersNum + " playerInfo=" + ((f311?.body?.playerInfo ?? []).length) +
    "；server.log「" + (m310 || "(无 ROOM MATCH 日志)") + "」"));

  // ── ② 312 申请（房间还在，才能证明 handler 真落库） ────────────────
  const L2 = env.serverLog().length;
  cs[0].clear();
  await cs[0].send(312, { intValue: 0, strValue: roles[0].id }, { wait: 0 });
  await sleep(600);
  const f312 = of(cs[0], 312);
  const lg2 = env.serverLog().slice(L2);
  const enc312 = pick(lg2, "!! encode S2C_312 failed");
  const apply312 = pick(lg2, "ROOM APPLY ");
  items.push(item("② 312 申请：客户端是否收到 S2C_312 帧", f312.length ? "ok" : "broken",
    "客户端 312 帧=" + f312.length + "；server.log「" + (enc312 || "(无 encode 报错)") + "」"));
  items.push(item("②b 312 申请：服务端是否真落库（ROOM APPLY 台账）", apply312 ? "ok" : "broken",
    "server.log「" + (apply312 || "(无 ROOM APPLY)") + "」；312 回包帧=" + f312.length));

  // 清掉 310 建出的房，避免干扰后面的 302 建房
  await cs[0].send(306, { roomId: room310 }, { wait: 250 });
  await sleep(200);

  // ── ③ 302 建房 ────────────────────────────────────────────────
  cs[0].clear();
  const u302 = await cs[0].send(302, { mapId: MAP, zhanli: 5000, pwd: "", allocationType: 0, join: 0 }, { wait: 0 });
  const f302 = await cs[0].waitCode(302, u302, 4000);
  const b302 = f302?.body ?? {};
  const roomId = String(b302.roomId ?? "");
  items.push(item("③ 302 建房（CreateRoom → Room）", f302?.code === 0 && !!roomId ? "ok" : "broken",
    "S2C_302 code=" + f302?.code + " roomId=" + roomId + " mapId=" + b302.mapId + " leaderId=" + b302.leaderId +
    " playersNum=" + b302.playersNum + " allocationType=" + b302.allocationType + " playerInfo=" + ((b302.playerInfo ?? []).length)));
  if (!roomId) { cs.forEach((c) => c.close()); return items; }

  // ── ④ 5 人 304 入房 ────────────────────────────────────────────
  const L4 = env.serverLog().length;
  cs.forEach((c) => c.clear());
  for (let i = 1; i < 5; i += 1) await cs[i].send(304, { mapId: MAP, roomId, pwd: "", type: 0 }, { wait: 150 });
  await sleep(700);
  const pushes = cs.map((c) => lastOf(roomFrames(c)));
  const nums = pushes.map((f) => Number(f?.body?.playersNum ?? -1));
  const ids = [...new Set(pushes.map((f) => (f ? f.id : "none")))].join("/");
  const groups = pushes.map((f) => ((f?.body?.ginfoList ?? []).length));
  const lg4 = env.serverLog().slice(L4);
  const join5 = pick(lg4, "ROOM JOIN");
  items.push(item("④ 5 人 304 入房：房态 playersNum=5 且 5 人都收到推送",
    nums.every((n) => n === 5) ? "ok" : nums.some((n) => n > 1) ? "partial" : "broken",
    "推送号=" + ids + "；5 人各自最后一条房态 playersNum=[" + nums.join(",") + "] ginfoList=[" + groups.join(",") +
    "]；server.log「" + (join5 || "(无 ROOM JOIN)") + "」"));

  // ── ⑤ 309 开本 + 5 人 305 准备 ─────────────────────────────────
  cs.forEach((c) => c.clear());
  await cs[0].send(309, { mapId: MAP, roomId }, { wait: 0 });
  await sleep(600);
  const f309 = cs.map((c) => lastOf(of(c, 309)));
  const got309 = f309.filter((f) => f && f.code === 0).length;
  items.push(item("⑤ 309 开本：5 人都收到 S2C_309", got309 === 5 ? "ok" : got309 > 1 ? "partial" : "broken",
    "收到 309 的连接=" + got309 + "/5 code=[" + f309.map((f) => (f ? f.code : "none")).join(",") + "] uuid=[" +
    f309.map((f) => (f ? f.uuid : "x")).join(",") + "]"));

  const L5 = env.serverLog().length;
  cs.forEach((c) => c.clear());
  for (let i = 0; i < 5; i += 1) await cs[i].send(305, { mapId: MAP, roomId, type: 0 }, { wait: 150 });
  await sleep(400);
  const f201 = [];
  for (const c of cs) f201.push(await c.waitFor(201, (f) => String(f.body?.mapId ?? "") === MAP, 5000));
  const ok201 = f201.filter((f) => f && f.code === 0).length;
  const lg5 = env.serverLog().slice(L5);
  const launch = pick(lg5, "ROOM LAUNCH");
  items.push(item("⑤b 5 人 305 准备 → 5 人 201 进同一副本实例", ok201 === 5 ? "ok" : ok201 > 1 ? "partial" : "broken",
    "201 收到=" + ok201 + "/5 mapId=[" + f201.map((f) => (f?.body?.mapId ?? "none")).join(",") + "]；server.log「" +
    (launch || "(无 ROOM LAUNCH)") + "」"));

  // ── ⑤c 副本内互见（320） ───────────────────────────────────────
  cs.forEach((c) => c.clear());
  for (const c of cs) await c.send(320, { str: MAP }, { wait: 120 });
  await sleep(500);
  const v320 = cs.map((c) => lastOf(of(c, 320)));
  const pl = v320.map((f) => ((f?.body?.players ?? []).length));
  const lead = [...new Set(v320.map((f) => String(f?.body?.leaderId ?? "none")))];
  const pids = ((v320[0]?.body?.players ?? []).map((p) => String(p?.playerMsg?.id ?? p?.id ?? ""))).sort().join(",");
  items.push(item("⑤c 副本内互见 320（5 人同实例）", pl.every((n) => n === 5) && lead.length === 1 ? "ok" : pl.some((n) => n > 1) ? "partial" : "broken",
    "各连接 players 数=[" + pl.join(",") + "] leaderId=[" + lead.join("/") + "] 玩家=" + clip(pids, 80)));

  try {
    // ── ⑥ 副本内战斗：打一只怪，看伤害/血量是否同步给 5 人 ─────────
    for (const c of cs) await c.send(9, { str: "setatk,99999999" }, { wait: 120 });
    const mons0 = await waitMonsters(cs[0], 1, 6000);
    const per = cs.map((c) => monstersOf(c).length);
    if (!mons0.length) {
      items.push(item("⑥ 副本内战斗：伤害/怪物血量同步给 5 人", "broken", "进图后 5 人 17 帧里 0 只怪，各连接怪物数=[" + per.join(",") + "]"));
    } else {
      const target = mons0[0];
      monsAll = mons0;
      cs.forEach((c) => c.clear());
      await killMonster(cs[0], MAP, target);
      await sleep(400);
      const rows = cs.map((c) => {
        for (const f of of(c, 111)) {
          const a = (f.body?.actors ?? []).find((x) => String(x.id) === String(target.id));
          if (a) return a;
        }
        return null;
      });
      const syncN = rows.filter((a) => a && Number(a.hurt ?? 0) > 0).length;
      items.push(item("⑥ 副本内战斗：伤害/怪物血量同步给 5 人", syncN === 5 ? "ok" : syncN > 1 ? "partial" : "broken",
        "目标怪 id=" + target.id + " tId=" + (target.tId ?? "") + "；各连接怪物数=[" + per.join(",") +
        "]；收到含该怪 actor 的 111 的连接=" + rows.filter(Boolean).length + "/5 hurt>0=" + syncN +
        "/5 death=[" + rows.map((a) => (a ? Number(a.death ?? 0) : -1)).join(",") + "] hurt=[" +
        rows.map((a) => (a ? Number(a.hurt ?? 0) : -1)).join(",") + "] curHp=[" +
        rows.map((a) => (a ? Number(a.curHp ?? -1) : -1)).join(",") + "]"));
    }

    // ── ⑦ 掉落分配：allocationType=0 时 203/218 谁收到 ─────────────
    const L7 = env.serverLog().length;
    cs.forEach((c) => c.clear());
    for (let i = 0; i < 5; i += 1) await cs[i].send(203, { currIndex: 0, itemIndex: 0, num: 2 }, { wait: 160 });
    await sleep(500);
    const cnt = (id) => cs.map((c) => of(c, id).length);
    const ack203 = cnt(203);
    const p205 = cnt(205);
    const p206 = cnt(206);
    const p208 = cnt(208);
    const p216 = cnt(216);
    const lg7 = env.serverLog().slice(L7);
    const alloc203 = pick(lg7, "FUBEN ALLOC 203");
    cs.forEach((c) => c.clear());
    for (const c of cs) await c.send(218, {}, { wait: 160 });
    await sleep(500);
    const t218 = cs.map((c) => ((lastOf(of(c, 218))?.body?.teamInfo ?? []).map((x) => String(x.strValue ?? ""))));
    const t218n = t218.map((a) => a.length);
    const lg7b = env.serverLog().slice(L7);
    const alloc218 = pick(lg7b, "FUBEN ALLOC 218");
    items.push(item("⑦ 掉落分配：allocationType=0 的 203/218 覆盖范围",
      t218n.every((n) => n === 5) ? "ok" : t218n.some((n) => n > 0) ? "partial" : "broken",
      "5 人各发 203(num=2 掷点)：203 回帧数=[" + ack203.join(",") + "] 205=[" + p205.join(",") + "] 206=[" +
      p206.join(",") + "] 208=[" + p208.join(",") + "] 216=[" + p216.join(",") + "]；218 teamInfo 条数=[" +
      t218n.join(",") + "] ids=" + clip(t218[0].join("|"), 70) + "；日志「" + (alloc203 || "(无 203 日志)") + "」"));

    // ── ⑧ f1001 结算：清掉剩余怪，5 人各自 202 ─────────────────────
    cs.forEach((c) => c.clear());
    const rest = monsAll;
    const deadFlags = [];
    for (const m of rest) deadFlags.push(await killMonster(cs[0], MAP, m));
    const f202 = [];
    for (const c of cs) f202.push(await c.waitFor(202, (f) => (f.body?.items ?? []).length > 0, 9000));
    const f11 = cs.map((c) => lastOf(of(c, 11, (fr) => (fr.body?.attrs ?? []).some((a) => Number(a.key) === 10001))));
    const m11 = f11.map((fr) => Number(((fr?.body?.attrs ?? []).find((a) => Number(a.key) === 10001) ?? {}).value ?? -1));
    const ok202 = f202.filter(Boolean).length;
    const items202 = f202.map((f) => ((f?.body?.items ?? []).map((x) => String(x.tempId) + "x" + Number(x.count ?? 0)).join("+")));
    const c318 = cs.map((c) => of(c, 318).length);
    await sleep(500);
    let w = null;
    try { w = JSON.parse(readFileSync(env.worldPath, "utf8")); } catch { w = null; }
    const recs = roles.map((r) => ((w?.players ?? []).find((p) => p.accountId === r.acc)));
    const clears = recs.map((p) => Number(p?.fubenClears?.[MAP] ?? 0));
    const money = recs.map((p) => Number(p?.money ?? -1));
    items.push(item("⑧ f1001 结算：5 人各自 202 奖励（各算各的）", ok202 === 5 ? "ok" : ok202 > 1 ? "partial" : "broken",
      "202 收到=" + ok202 + "/5 怪物=" + rest.length + " 击杀确认=[" + deadFlags.map((x) => (x ? 1 : 0)).join(",") +
      "] 奖励=[" + clip(items202.join(" / "), 80) + "]；11 帧 money=[" + m11.join(",") + "]（初始 [" + money0.join(",") +
      "]）；world.json fubenClears." + MAP + " 前=[" + clears0.join(",") + "] 后=[" + clears.join(",") +
      "] money=[" + money.join(",") + "]；318 帧数=[" + c318.join(",") + "]"));

    // ── ⑧c f1001 结算奖励是否按 FubenConfig 表取值（防「下沉一层漏改路径」） ──
    let cfgF = null;
    try { cfgF = JSON.parse(readFileSync(new URL("../../../server/data/fuben.json", import.meta.url), "utf8"))[MAP]; } catch { cfgF = null; }
    const clearLine = pick(env.serverLog(), "FUBEN CLEAR " + MAP);
    const cfgExp = Number(cfgF?.exp ?? -1);
    const cfgMoney = Number(cfgF?.money ?? -1);
    items.push(item("⑧c f1001 结算奖励是否按 FubenConfig（server/data/fuben.json）取值",
      clearLine.includes("exp=" + cfgExp + " money=" + cfgMoney) ? "ok" : "broken",
      "server.log「" + (clearLine || "(无 FUBEN CLEAR)") + "」；表配置 exp=" + cfgExp + " money=" + cfgMoney +
      " rewards=" + clip(((cfgF?.rewards ?? []).map((x) => String(x.tId) + "x" + Number(x.count))).join(","), 60)));

    // ── ⑧b 团本 T_f1001：318 是否 5 人都收到 ──────────────────────
    for (const c of cs) await c.send(214, { str: MAP }, { wait: 150 });
    await sleep(500);
    cs.forEach((c) => c.clear());
    const u702 = await cs[0].send(702, { mapId: TEAM_MAP, pwd: "", join: 0, teamMode: 1, Magnification: 0 }, { wait: 0 });
    const f702 = await cs[0].waitCode(702, u702, 4000);
    const tRoom = String(f702?.body?.roomId ?? "");
    let step = "702 code=" + f702?.code + " roomId=" + tRoom;
    if (tRoom) {
      for (let i = 1; i < 5; i += 1) await cs[i].send(704, { roomId: tRoom, pwd: "", iszhuzhan: 0, magnificationCount: 0 }, { wait: 150 });
      await sleep(500);
      const tRoomNums = lastOf(roomFrames(cs[0]))?.body?.playersNum;
      step += " 704 后 playersNum=" + tRoomNums;
      cs.forEach((c) => c.clear());
      await cs[0].send(709, { mapId: TEAM_MAP, roomId: tRoom }, { wait: 0 });
      await sleep(400);
      for (let i = 0; i < 5; i += 1) await cs[i].send(705, { mapId: TEAM_MAP, roomId: tRoom, type: 0 }, { wait: 150 });
      const t201 = [];
      for (const c of cs) t201.push(await c.waitFor(201, (f) => String(f.body?.mapId ?? "") === TEAM_MAP, 5000));
      const t201n = t201.filter(Boolean).length;
      step += " 201=" + t201n + "/5";
      const tMons = await waitMonsters(cs[0], 1, 8000);
      step += " 怪物=" + tMons.length;
      const tDead = [];
      for (const m of tMons) tDead.push(await killMonster(cs[0], TEAM_MAP, m));
      step += " 击杀确认=[" + tDead.map((x) => (x ? 1 : 0)).join(",") + "]";
      const t202 = [];
      const t318 = [];
      for (const c of cs) {
        t202.push(await c.waitFor(202, (f) => (f.body?.items ?? []).length > 0, 12000));
        t318.push(await c.waitFor(318, (f) => (f.body?.items ?? []).length > 0, 6000));
      }
      const n202 = t202.filter(Boolean).length;
      const n318 = t318.filter(Boolean).length;
      const rlt = t318.map((f) => (f ? Number(f.body?.rlt ?? -1) : -1));
      const tItems = t318.map((f) => ((f?.body?.items ?? []).map((x) => String(x.tempId) + "x" + Number(x.count ?? 0)).join("+")));
      items.push(item("⑧b T_f1001 团本结算：318 是否 5 人都收到", n318 === 5 ? "ok" : n318 > 0 ? "partial" : "broken",
        "202=" + n202 + "/5 318=" + n318 + "/5 rlt=[" + rlt.join(",") + "] 奖励=[" + clip(tItems.join(" / "), 90) + "]；" + step));
      for (const c of cs) await c.send(214, { str: TEAM_MAP }, { wait: 120 });
    } else {
      items.push(item("⑧b T_f1001 团本结算：318 是否 5 人都收到", "broken", "702 建房失败，卡在 " + step));
    }
  } catch (e) {
    items.push(item("⑥-⑧ 段落异常（已保留前面结论）", "partial", clip("exception: " + String((e && e.message) || e), 200)));
  }

  cs.forEach((c) => c.close());
  return items;
}
