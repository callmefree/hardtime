// tools/realdevice/rdcases/p1-basic.mjs — P1 组：无设备直发的 GM/面板/红点项
//
// 覆盖 0.4 GM 发放 / 3.2 战令 426-430-427-531槽8 / 3.3 签到 451-452-531槽6 /
// 3.9 职业战令 933 / 3.10 世界 Boss 1781+1793。
//
// 每项 { id, name, device:false, run(api) -> { pass, evidence, note } }；pass=null 表示 SKIP。
// api 来自 tools/realdevice/rd-proto.mjs；证据三证：TRAFFIC_LOG 帧 / 服务端日志 / 存档回读。
import { statSync } from 'node:fs';
import { readWorld, readServerLog, playerOf, attrOf, slotOf, tail, configRows, walletOf, bagCount, parseItems, WORLD, sleep } from '../rd-case-lib.mjs';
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
/** 负向断言（要求「存档不变」）专用：等文件静止 ≥1 个 debounce 窗口（1s + 余量）再取快照。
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
// ── 0.4 GM 发放（无设备即可） ─────────────────────────────────────────────
// 判据：①审计行 GM ... cmd=addItem args=10002|1000 act=give 10002x1000
//       ②S2C_15 里 key=10002 的值 = 基线 money+1000 ③存档回读 p.money 同步 +1000
// 偏差：第 232 轮给 addItem 族补了 world.save()，否则第三证取不到（见 server/src/index.ts:13960-13963）。
const item04 = {
  id: '0.4',
  name: 'GM 发放（货币+背包）三路闭环',
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const before = playerOf(readWorld(), api);
    const money0 = Number(before.money ?? 0);
    const log0 = readServerLog().length;
    api.clear();
    await api.send(9, { str: 'addItem,10002,1000' });
    const ok15 = await api.wait(() => api.resps(15).some((h) => attrOf(h, 10002) !== null), 3000);
    if (!ok15) {
      return { pass: false, evidence: ev.concat('no S2C_15 within 3000ms after GM addItem,10002,1000'), note: 'GM 未生效或未推货币帧' };
    }
    const f15 = api.resps(15).filter((h) => attrOf(h, 10002) !== null).pop();
    const money1 = attrOf(f15, 10002);
    ev.push('S2C_15 key=10002 value=' + money1 + ' (baseline ' + money0 + ')');
    // ② 审计行：用字面量子串匹配。原写法 new RegExp('...args=10002\|1000...') 里的 \| 在字符串层被吃掉，
    //    正则变成「args=10002 或 1000」的择一，args/act 校验等于失效（args=10002|999 act=fail 也能通过）。
    const seg = readServerLog().slice(log0);
    const want = 'cmd=addItem args=10002|1000 act=give 10002x1000';
    const line = seg.split('\n').find((l) => l.includes('GM ') && l.includes(want)) ?? '';
    ev.push(line ? 'serverlog: ' + tail(line) : 'serverlog: GM audit line NOT found');
    // ③ 双键镜像：同一帧里 10001 与 10002 必须同为 money0+1000（server/src/index.ts 的 pushMoneyAll 口径）
    const m10001 = attrOf(f15, 10001);
    ev.push('S2C_15 key=10001 value=' + m10001 + ' 与 10002 镜像一致=' + (m10001 === money1));
    // ④ 存档回读（注意 ②③④ 不独立：money1 与 money2 同源于 p.money，存档回读只证明落盘）
    // r300 P0-1：GM addItem 的 world.save() 是 debounce 异步落盘 ⇒ 有界轮询等 money 到位
    const after = await waitPlayer(api, (p) => Number(p.money ?? 0) === money0 + 1000);
    const money2 = Number(after.money ?? 0);
    ev.push('world.json money=' + money2 + ' (delta ' + (money2 - money0) + ')');
    // ③b 独立性：10001/10002 同源于 p.money、10003/10004 同源于 p.gold。只用一次 money 造数
    //     无法区分「两键各自取值」与「一键镜像另一键」，所以再独立发一次 10003 并确认 money 不动。
    const gold0 = Number(before.gold ?? 0);
    api.clear();
    // GM 发放口（grantFwItem）只认 10002→p.money、10004→p.gold 两个键；10003 会被当非法纯数字 id 丢弃。
    // 用 10004 发一次，验证 10003/10004 双键镜像同步、且 money 不动（这才是「与 money 独立」的正确证法）。
    await api.send(9, { str: 'addItem,10004,500' });
    const okGold = await api.wait(() => api.resps(15).some((h) => attrOf(h, 10003) !== null), 3000);
    const fGold = okGold ? api.resps(15).filter((h) => attrOf(h, 10003) !== null).pop() : null;
    const g10003 = fGold ? attrOf(fGold, 10003) : null;
    const g10004 = fGold ? attrOf(fGold, 10004) : null;
    // 等 gold +500 落盘（同一份快照里再看 money 是否被动过，等价于「金币键与 money 独立」）
    const afterGold = await waitPlayer(api, (p) => Number(p.gold ?? 0) === gold0 + 500);
    const moneyAfterGold = Number(afterGold.money ?? 0);
    ev.push('S2C_15 key=10003 ' + g10003 + ' / 10004 ' + g10004 + ' (gold baseline ' + gold0 + ', 期望 +500 via GM 10004)；money 未受影响=' + (moneyAfterGold === money2));
    const goldOk = !!fGold && g10003 === gold0 + 500 && g10004 === gold0 + 500 && moneyAfterGold === money2;
    const pass = money1 === money0 + 1000 && m10001 === money0 + 1000 && money2 === money0 + 1000 && !!line && goldOk;
    return {
      pass,
      evidence: ev,
      note: pass
        ? '货币帧+审计行+存档三证一致（+1000）'
        : '缺口：' + [!ok15 && 'S2C_15', !line && 'GM 审计行', money2 !== money0 + 1000 && '存档回读', !goldOk && '金币键独立取值'].filter(Boolean).join(', '),
    };
  },
};

// ── 3.2 战令面板与领奖（426/427/430 + 531 槽 8） ───────────────────────────
// 判据：①426 面板 time 是距赛季结束的剩余毫秒 (0,30天]、list 覆盖整期档位、每个 it2∈{0,1,2}
//       ②槽 8 红点与「426 里存在 it2===1」同真同假
//       ③427 领奖：成功回 IntStrs{id:track} 且随后 426 里对应档 it2 变 2；无档可领则要求 ZHANLING 427 reject reason=none
// 注：不主动改存档；本期若已无可领档，用「拒绝路径」验证判据（并说明原因）。
const item32 = {
  id: '3.2',
  name: '战令面板 426 / 买活跃度 430 / 领奖 427 / 531 槽8',
  device: false,
  device: false, mutates: true,
  // 判据：①426 time 是剩余毫秒 (0,30天]（batch61 起，不再要求 1.8e12 绝对时间戳）、list 覆盖整期 26 档、状态值合法
  //       ②531 槽8 与「426 存在 it2===1」同真同假
  //       ③可领档为空时先 430 买活跃度（金币 -it*3、zlHyd +it、S2C_15 key=10004 同步、日志 ZHANLING 430 buy=）
  //       ④427 领免费轨：回 IntStrs{strs}、随后 426 对应档 it2=2、日志 ZHANLING 427 track=、531 槽8 随可领数归零
  async run(api) {
    const ev = [];
    // 登录自带的 531 必须先取快照再 clear，否则被清掉 → 槽位判定恒 null。
    const rpLogin = api.last(531)?.d?.list?.[0]?.list ?? null;
    api.clear();
    await api.send(426, {});
    if (!(await api.wait(() => api.resps(426).length > 0, 3000))) {
      return { pass: false, evidence: ev.concat('no S2C_426'), note: '426 面板未下发' };
    }
    const p1 = api.last(426).d ?? {};
    const list1 = p1.list ?? [];
    const time = Number(p1.time ?? 0);
    const hyd1 = Number(p1.zlHyd ?? -1);
    const period1 = Number(p1.period ?? 0);
    // 原断言 list1.length===26 恒真（ZhanLingData 每期都恰好 26 行，期号错了也是 26）；
    // 原断言 bad.length===0 也恒真（stateOfTier 只产出 0/1/2）。改成「期号 → 配置行 id 序列」逐位比对，
    // 并校验档位状态与 (zlHyd, 配置 hyd 门槛) 自洽：1=可领 ⇒ hyd>=need；0=未达 ⇒ hyd<need；2=已领（门槛无关）。
    const zlCfgAll = configRows('ZhanLingData');
    const zlCfg = zlCfgAll.map((r) => ({ id: Number(r.id), type: Number(r.type), hyd: Number(r.hyd) }));
    const expRows = zlCfg.filter((r) => r.type === period1).sort((a, b) => a.id - b.id);
    const idSeqOk = expRows.length > 0 && list1.length === expRows.length && expRows.every((r, i) => Number(list1[i]?.it1) === r.id);
    const tierBad = list1.filter((row, i) => {
      const need = expRows[i]?.hyd ?? 0;
      const a = Number(row.it2);
      const b = Number(row.it3);
      if (![0, 1, 2].includes(a) || ![0, 1, 2].includes(b)) return true;
      return (a === 1 && !(hyd1 >= need)) || (a === 0 && !(hyd1 < need)) || (b === 1 && !(hyd1 >= need)) || (b === 0 && !(hyd1 < need));
    });
    const claim1 = list1.filter((r) => Number(r.it2) === 1).map((r) => r.it1);
    ev.push('426 status=' + p1.status + ' period=' + p1.period + ' zlHyd=' + p1.zlHyd + ' list=' + list1.length + '/配置 ' + expRows.length + ' time(ms)=' + time);
    ev.push('426 可领(免费轨)=' + (claim1.join(',') || '(无)') + ' id序列对配置=' + idSeqOk + (tierBad.length ? ' 门槛不自洽行=' + tierBad.length : ''));
    const panelOk = time > 0 && time <= 30 * 86400000 && idSeqOk && period1 >= 1 && period1 <= 7 && tierBad.length === 0 && hyd1 >= 0;
    // 426 handler 只 send 426、不推 531（server/src/index.ts:10661-10664）；531 由登录与领奖等事件推送。
    // 因此领前槽位必须取登录快照：发 426 后 api 里没有新的 531 是正常行为，不是「红点推送被删」。
    const rp1 = api.last(531)?.d?.list?.[0]?.list ?? rpLogin ?? [];
    const slot8a = slotOf(rp1, 8);
    const redOk1 = slot8a === null ? false : (slot8a === 1) === (claim1.length > 0);
    ev.push('531 槽8=' + slot8a + ' / 426 可领=' + (claim1.length > 0) + ' ⇒ ' + (redOk1 ? '一致' : '不一致'));

    // ③ 无可领档时买活跃度（否则跳过这一步，避免无谓扣金币）
    let buyNote = '';
    let buyOk = true;
    let atFull = false;
    if (claim1.length === 0) {
      const w0 = playerOf(readWorld(), api);
      const gold0 = Number(w0.gold ?? 0);
      const need = 100; // zlBuyCheck 会 clamp 到剩余空间；cost 必须从服务端日志读，硬编码 need×3 会因为 clamp 而假红/假绿
      const logBuy0 = readServerLog().length;
      api.clear();
      await api.send(430, { it: need });
      const gotAck = await api.wait(() => api.hits(430).length > 0, 3000);
      const ackCode430 = gotAck ? api.lastAny(430).code : null;
      const goldFrame = await api.wait(() => api.resps(15).some((h) => attrOf(h, 10004) !== null), 2000);
      await api.wait(() => api.resps(426).length > 0, 2000);
      const p2 = api.last(426)?.d ?? {};
      // r300 P0-1：430 的金币扣减是 debounce 落盘；被拒（reason=full）不写盘，等文件静止即可
      let w1;
      if (ackCode430 === -1) { await waitQuiet(); w1 = playerOf(readWorld(), api); }
      else w1 = await waitPlayer(api, (p) => Number(p.gold ?? 0) !== gold0);
      const gold1 = Number(w1.gold ?? 0);
      const bought = Number(p2.zlHyd ?? 0) - Number(p1.zlHyd ?? 0);
      const g15 = goldFrame ? attrOf(api.resps(15).filter((h) => attrOf(h, 10004) !== null).pop(), 10004) : null;
      ev.push('430 买活跃度 it=' + need + ' ⇒ ack code=' + ackCode430 + ' zlHyd ' + p1.zlHyd + ' -> ' + p2.zlHyd + ' (Δ' + bought + ')');
      // 服务端日志 ZHANLING 430 buy=<points> cost=<gold> gold=<余额>：cost 由 zlBuyCheck 算（points=min(need,room) × buyHuoYueDu）
      const segBuy = readServerLog().slice(logBuy0);
      const buyLine = (segBuy.match(/ZHANLING 430 buy=\d+ cost=\d+ gold=\d+/) ?? ['(无)'])[0];
      const bm = buyLine.match(/buy=(\d+) cost=(\d+) gold=(\d+)/);
      const points = bm ? Number(bm[1]) : -1;
      const cost = bm ? Number(bm[2]) : -1;
      const logGold = bm ? Number(bm[3]) : -1;
      const hydPer = Number(configRows('ZhanLingCLData').find((r) => String(r.key ?? r.id ?? '').trim() === 'buyHuoYueDu')?.value ?? 3) || 3;
      ev.push('430 金币 ' + gold0 + ' -> ' + gold1 + ' (Δ' + (gold1 - gold0) + ') S2C_15 key10004=' + g15 + ' 日志 buy=' + points + ' cost=' + cost + ' gold=' + logGold);
      ev.push('serverlog: ' + buyLine);
      buyOk = ackCode430 === 0 && bought > 0 && cost > 0 && points === bought && cost === points * hydPer && gold1 === gold0 - cost && gold1 >= 0 && logGold === gold1;
      buyNote = buyOk ? '430 买活跃度闭环（金币扣减与 zlHyd 推进一致）' : '430 买活跃度存疑';
      // 活跃度已满（2400）：430 会 reject reason=full，此时 427 必然无可领档，
      // 重复跑的正确期望是「负向路径」，不能记成假红。
      atFull = ackCode430 === -1 && /ZHANLING 430 reject reason=full/.test(segBuy);
      if (atFull) { ev.push('430 判定：本季活跃度已满（reason=full）⇒ 后续按负向路径断言'); buyOk = true; }
    } else {
      ev.push('430 未触发（当前已有可领档，不必买）');
    }

    // ④ 427 领免费轨
    // 发货验证（审计 §2/§3）：427 日志的 items= 是计划条数（zhanling.ts:225 按配置先填好），
    // 删掉 index.ts:10673 的发货循环日志数字不变 ⇒ 必须对 claim1 各档 rewards 做背包前后比对。
    const want427 = {};
    for (const id of claim1) {
      const cfg = zlCfgAll.find((r) => Number(r.id) === Number(id));
      for (const [t, n] of parseItems(String(cfg?.rewards ?? ''))) want427[t] = (want427[t] ?? 0) + n;
    }
    const bag427before = {};
    for (const t of Object.keys(want427)) bag427before[t] = walletOf(playerOf(readWorld(), api), t);
    api.clear();
    const log0 = readServerLog().length;
    await api.send(427, { it1: -1, it2: 0 });
    if (!(await api.wait(() => api.resps(427).length > 0 || api.hits(20).length > 0, 3000))) {
      return { pass: false, evidence: ev.concat('427 无回包'), note: '领奖无响应' };
    }
    const ok427 = api.resps(427).length > 0;
    if (!ok427) {
      const seg = readServerLog().slice(log0);
      const rej = (seg.match(/ZHANLING 427 reject reason=(\S+)/) ?? ['', '(无)'])[1];
      ev.push('427 被拒 reason=' + rej);
      // 满档赛季：可领集合本就为空，服务端给 reject reason=none 才是正确行为。
      const negativeOk = atFull && rej === 'none';
      return {
        pass: negativeOk && panelOk && redOk1,
        evidence: ev,
        note: negativeOk
          ? '本季活跃度已满：430 reject reason=full + 427 reject reason=none，负向路径正确'
          : '买活跃度后仍无可领档（reason=' + rej + '）',
      };
    }
    const r427 = api.last(427).d ?? {};
    const ids = (r427.strs ?? []).map(String);
    await api.send(426, {});
    await api.wait(() => api.resps(426).length > 0, 2000);
    const p3 = api.last(426)?.d ?? {};
    const still1 = (p3.list ?? []).filter((r) => Number(r.it2) === 1).map((r) => r.it1);
    // 审计 §4：原来只要求「回包里的 id 在面板里 it2=2」，回历史已领档也能过。
    // 现在要求回包 id 集合恰好等于本轮可领集合 claim1，且可领数按差值精确减少。
    const idSetOk = ids.length === claim1.length && claim1.every((id) => ids.includes(String(id)));
    const flipped = ids.length > 0 && ids.every((id) => {
      const row = (p3.list ?? []).find((r) => String(r.it1) === id);
      return row && Number(row.it2) === 2;
    }) && idSetOk && still1.length === claim1.length - ids.length;
    const seg427 = readServerLog().slice(log0);
    const line427 = (seg427.match(/ZHANLING 427 track=\d+ claimed=\[[^\]]*\] items=\d+/) ?? ['(无)'])[0];
    // 427 handler 里 world.save() 之后紧跟 pushRedPoint（server/src/index.ts:10681），领奖后 531 必到；
    // 缺失即判红，不再回落到空数组（空数组会让 slotOf 返回 null 从而恒假，掩盖「没推」与「推错」的区别）。
    const rp3raw = api.last(531)?.d?.list?.[0]?.list ?? null;
    const rp3 = rp3raw ?? [];
    const slot8b = rp3raw ? slotOf(rp3raw, 8) : null;
    // 427 handler 里 world.save() 之后紧跟 pushRedPoint（server/src/index.ts:10681），所以领奖后 531 必到；
    // 原写法的 slot8b===null||… 让「红点帧缺失」恒过（假绿），这里缺失直接判不一致。
    const redOk2 = slot8b === null ? false : (slot8b === 1) === (still1.length > 0);
    ev.push('427 回包 strs=' + JSON.stringify(ids) + ' track=' + r427.id + ' 与可领集合一致=' + idSetOk + ' 可领数 ' + claim1.length + '→' + still1.length);
    ev.push('领后 426 剩余可领=' + (still1.join(',') || '(无)') + ' 档位翻转it2=2? ' + flipped);
    ev.push('serverlog: ' + line427);
    ev.push('领后 531 槽8=' + slot8b + ' / 剩余可领=' + still1.length + ' ⇒ ' + (redOk2 ? '一致' : '不一致'));
    // r300 P0-1：427 发货 + 存档都是 debounce 异步落盘 ⇒ 有界轮询等每类奖励到位
    const after427 = await waitPlayer(api, (p) => Object.keys(want427).every((t) => walletOf(p, t) === bag427before[t] + want427[t]));
    const bag427after = {};
    for (const t of Object.keys(want427)) bag427after[t] = walletOf(after427, t);
    const bagBad427 = Object.keys(want427).filter((t) => bag427after[t] !== bag427before[t] + want427[t]);
    ev.push('427 发货核对（' + Object.keys(want427).length + ' 类）：' + Object.keys(want427).map((t) => t + ' ' + bag427before[t] + '→' + bag427after[t] + '(期望+' + want427[t] + ')').join(', ') + ' ⇒ 不符=' + bagBad427.length);
    const grantOk427 = Object.keys(want427).length > 0 && bagBad427.length === 0;
    const pass = panelOk && redOk1 && buyOk && ids.length > 0 && flipped && line427 !== '(无)' && redOk2 && grantOk427;
    return {
      pass,
      evidence: ev,
      note: pass
        ? '面板时间窗/' + (buyNote ? '买活跃度/' : '') + '领奖翻转/红点 四条一致'
        : '缺口：' + [!panelOk && '426 面板形状或时间窗', !redOk1 && '领前 531 槽8', !buyOk && '430 买活跃度', ids.length === 0 && '427 未回 strs', !flipped && '档位未翻 2', line427 === '(无)' && '427 无日志', !redOk2 && '领后 531 槽8', !grantOk427 && '427 奖励未入包'].filter(Boolean).join(', '),
    };
  },
};

// ── 3.3 签到（451 面板 + 452 领取 + 531 槽 6） ────────────────────────────
// 判据：①451 回包 loginDays 与存档一致、awards 的 state 符合 dailyState 口径（3 已领/2 可领/1 未到）
//       ②452 领一条「可领」档：回 IdsMsg{strs:[id]}、审计行 QD CLAIM id=、存档 qdClaimed 追加
//       ③领后 451 该档 state=3；若因此无可领档，531 槽 6 归 0
const item33 = {
  id: '3.3',
  name: '签到 451 面板 / 452 领取 / 531 槽6 红点',
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    const before = playerOf(readWorld(), api);
    const claimed0 = before.qdClaimed ?? [];
    api.clear();
    await api.send(451, {});
    const ok451 = await api.wait(() => api.resps(451).length > 0, 3000);
    if (!ok451) return { pass: false, evidence: ev.concat('no S2C_451'), note: '451 面板未下发' };
    const qd = api.last(451).d ?? {};
    const awards = qd.awards ?? [];
    const claimable = awards.filter((a) => Number(a.state) === 2).map((a) => a.qdIndex);
    ev.push('451 loginDays=' + qd.loginDays + ' (存档 ' + before.loginDays + ') difday=' + qd.difday + ' awards=' + awards.length);
    ev.push('451 可领 day=' + (claimable.join(',') || '(无)'));
    const daysOk = Number(qd.loginDays) === Number(before.loginDays ?? 0);
    // 找一条可领档对应的 config id：awards 给的是 day，需要映射回 meiri_reward_<day>。
    // 前置耗尽时的兜底：①还有未到日子 ⇒ 走补签（intValue=1）；②全领完 ⇒ 验重复领取被拒。
    let target = claimable.length ? claimable[0] : null;
    let makeup = 0;
    if (target === null) {
      const future = awards.filter((a) => Number(a.state) === 1).map((a) => a.qdIndex);
      if (future.length) {
        // 第 232 轮：makeup=1 不再绕过天数门槛（server/src/index.ts 的 452），未来档必须被拒。
        // 原写法「可领档耗尽 ⇒ 用未来档 + makeup=1 领」在修好后会红，正好改建为负向断言，覆盖刚封掉的越权路径。
        const futId = 'meiri_reward_' + future[0];
        const logF = readServerLog().length;
        api.clear();
        await api.send(452, { strValue: futId, intValue: 1 });
        await api.wait(() => api.resps(452).length > 0 || api.hits(20).length > 0, 3000);
        const rejectedF = api.resps(452).length === 0 && api.hits(20).length > 0 && Number(api.lastAny(20).code) === -1;
        const earlyLine = (readServerLog().slice(logF).match(/QD CLAIM too early id=\S+ day=\d+ login=\d+ makeup=1/) ?? ['(无)'])[0];
        await waitQuiet(); // r300 P0-1：越权领取被拒（不写盘）⇒ 等文件静止再取「存档未变」的证据
        const grewF = (playerOf(readWorld(), api).qdClaimed ?? []).length !== claimed0.length;
        ev.push('补签越权负向：452 ' + futId + ' intValue=1 ⇒ 拒绝=' + rejectedF + ' 存档未变=' + !grewF);
        ev.push('serverlog: ' + tail(earlyLine));
        return {
          pass: daysOk && rejectedF && !grewF && earlyLine !== '(无)',
          evidence: ev,
          note: rejectedF && !grewF ? '可领档已耗尽：未来档用 makeup=1 越权领取被拒（第 232 轮修正）' : 'makeup=1 仍能提前领取未来档（越权路径未修好）',
        };
      } else {
        const claimedId = (claimed0[claimed0.length - 1] ?? 'meiri_reward_1');
        ev.push('兜底：全部档位已领，改验重复领取被拒 id=' + claimedId);
        const logR = readServerLog().length;
        api.clear();
        await api.send(452, { strValue: claimedId, intValue: 0 });
        await api.wait(() => api.hits(20).length > 0, 3000);
        const rejected = api.hits(20).length > 0 && Number(api.lastAny(20).code) === -1;
        await waitQuiet(); // r300 P0-1：重复领取被拒（不写盘）⇒ 等文件静止再取「存档未变」的证据
        const afterR = playerOf(readWorld(), api);
        const grew = (afterR.qdClaimed ?? []).length !== claimed0.length;
        ev.push('重复领取：S2C_20 code=' + (api.lastAny(20)?.code ?? 'none') + ' 存档未变=' + !grew);
        return {
          pass: daysOk && rejected && !grew,
          evidence: ev,
          note: rejected && !grew ? '全部领完后重复领取被拒且存档未变' : '重复领取未被正确拒绝',
        };
      }
    }
    const cfgId = 'meiri_reward_' + target;
    // ② 452 正向
    // 发货核对（审计 §2/§3）：452 日志的 items= 是配置行计划值，删掉 grantSignItems 也照旧，
    // 只能靠 QianDaoDayRewardData 该行 item 逐项做背包/钱包前后比对。
    const qdCfgRow = configRows('QianDaoDayRewardData').find((r) => String(r.id).trim() === cfgId);
    const want452 = parseItems(String(qdCfgRow?.item ?? ''));
    const bag452before = {};
    for (const [t] of want452) bag452before[t] = walletOf(playerOf(readWorld(), api), t);
    const log0 = readServerLog().length;
    api.clear();
    await api.send(452, { strValue: cfgId, intValue: makeup });
    const ok452 = await api.wait(() => api.resps(452).length > 0 || api.hits(20).length > 0, 3000);
    const ok = api.resps(452).length > 0;
    const seg = readServerLog().slice(log0);
    // 审计 §4：原来的 /QD CLAIM .*id=S+/ 会被拒绝行 'QD CLAIM too early id=…' 命中。
    // 锚定成功行的完整格式（index.ts 的 QD CLAIM id=<id> day=<n> items=<m>），并要求不含 too early。
    const okLine = (seg.match(/QD CLAIM id=\S+ day=\d+ items=\S+/) ?? ['(无)'])[0];
    const line = okLine !== '(无)' ? okLine : ((seg.match(/QD CLAIM too early id=\S+/) ?? ['(无)'])[0]);
    ev.push('452 ' + (ok ? 'strs=' + JSON.stringify(api.last(452)?.d?.strs ?? []) : '被拒 S2C_20'));
    ev.push('serverlog: ' + tail(line));
    // 452 成功后服务端会 pushQdInfo + pushRedPoint，531 就在当前缓冲里；先取快照再 clear。
    const rpAfterClaim = api.last(531)?.d?.list?.[0]?.list ?? null;
    // r300 P0-1：452 领奖写盘是 debounce 异步的 ⇒ 有界轮询等台账出现本档
    const after = await waitPlayer(api, (p) => (p.qdClaimed ?? []).includes(cfgId));
    const claimed1 = after.qdClaimed ?? [];
    ev.push('world.json qdClaimed ' + claimed0.length + ' -> ' + claimed1.length + ' (含 ' + cfgId + '=' + claimed1.includes(cfgId) + ')');
    // ③ 领取后 451 状态
    api.clear();
    await api.send(451, {});
    await api.wait(() => api.resps(451).length > 0, 2000);
    const qd2 = api.last(451)?.d ?? {};
    const row2 = (qd2.awards ?? []).find((a) => Number(a.qdIndex) === Number(target));
    const state2 = row2 ? Number(row2.state) : null;
    const left = (qd2.awards ?? []).filter((a) => Number(a.state) === 2).length;
    const rp = api.last(531)?.d?.list?.[0]?.list ?? rpAfterClaim ?? [];
    const slot6 = slotOf(rp, 6);
    ev.push('领后 451 该档 state=' + state2 + '（3=已领）剩余可领=' + left);
    ev.push('531 槽6(签到)=' + slot6 + ' (剩余可领>0 时应为 1)');
    // 452 成功后 pushQdInfo + pushRedPoint（server/src/index.ts:13047-13048），531 必到；缺失即判不一致。
    const slotOk = slot6 === null ? false : (slot6 === 1) === (left > 0);
    const after452 = await waitPlayer(api, (p) => want452.every(([t, n]) => walletOf(p, t) === bag452before[t] + n));
    const bag452bad = want452.filter(([t, n]) => walletOf(after452, t) !== bag452before[t] + n);
    ev.push('452 发货核对（' + want452.length + ' 类）：' + want452.map(([t, n]) => t + ' ' + bag452before[t] + '→' + walletOf(after452, t) + '(期望+' + n + ')').join(', ') + ' ⇒ 不符=' + bag452bad.length);
    const grantOk452 = want452.length > 0 && bag452bad.length === 0;
    const pass = daysOk && ok && claimed1.includes(cfgId) && state2 === 3 && okLine.includes(cfgId) && slotOk && grantOk452;
    return {
      pass,
      evidence: ev,
      note: pass ? '签到面板/领取/存档/红点闭环一致' : '缺口：' + [!daysOk && 'loginDays 与存档不一致', !ok && '452 被拒', !claimed1.includes(cfgId) && '存档未追加', state2 !== 3 && '451 状态未翻到 3', !okLine.includes(cfgId) && '无 QD CLAIM 成功日志', !slotOk && ('领后 531 槽6=' + slot6 + ' 与剩余可领 ' + left + ' 不一致'), !grantOk452 && '452 奖励未入包'].filter(Boolean).join(', '),
    };
  },
};
// ── 3.9 职业战令入口（933 开启位 + 931/932 真发） ───────────────────────
// 语义：cfEndNotice() 恒返 {intValue:0,strValue:''} ⇒ 客户端打开 so_zhiyezhanling 入口；
// 933 本身不是行为闭环，必须再走 931 面板 + 932 领奖（fundData 现读奖励与等级门槛）。
const item39 = {
  id: '3.9',
  name: '职业战令 933 开启 + 931 面板 + 932 真发（fundData 配置驱动）',
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    // 不能依赖 connect 的固定 400ms：登录载荷可能晚到，必须自己有界等（F33 第①条）。
    await api.wait(() => api.last(933) !== null, 3000);
    const h = api.last(933);
    if (!h) return { pass: false, evidence: ev.concat('登录链里没有 S2C_933'), note: '933 未推送（pushExtend 只在 isHot 下发）' };
    const d = h.d ?? {};
    ev.push('S2C_933 code=' + h.code + ' d=' + JSON.stringify(d));
    const openOk = h.code === 0 && Number(d.intValue) === 0;
    if (!openOk) return { pass: false, evidence: ev, note: '933 开启位不为 0，前置失败' };

    // 931 面板：从 fundData 现读低等级档，校验 type/list/门槛状态与配置一致。
    const fundRows = configRows('fundData').filter((r) => String(r.type ?? '1') === '1');
    if (!fundRows.length) return { pass: false, evidence: ev, note: 'fundData type=1 无配置行' };
    const lv = Number(playerOf(readWorld(), api).lv ?? 0);
    const row = fundRows.find((r) => Number(r.conditionPara) <= lv) ?? fundRows[0];
    const type = 1;
    api.clear();
    await api.send(931, { it: type });
    await api.wait(() => api.resps(931).length > 0, 4000);
    const info = api.last(931)?.d ?? {};
    const list = info.list ?? [];
    ev.push('931 type=' + info.type + ' status=' + info.status + ' count=' + info.count + ' list=' + list.length + '(表 ' + fundRows.length + ') 玩家lv=' + lv);
    const rowIt1 = Number(row.id);
    const infoRow = list.find((x) => Number(x.it1) === rowIt1);
    // it2 口径按 server/src/careerfund.ts cfInfoPayload：已领 ⇒ 2，否则按等级 1/0。
    // 之前只比 (lv>=conditionPara?1:0)，一旦该档领过（存档 fundClaimed 含 '1:<id>'）就假红。
    const claimedAt = (playerOf(readWorld(), api).fundClaimed ?? []).map(String);
    const wantIt2 = claimedAt.includes('1:' + rowIt1) ? 2 : (lv >= Number(row.conditionPara) ? 1 : 0);
    const panelOk = Number(info.type) === type && list.length === fundRows.length && !!infoRow && Number(infoRow.it2) === wantIt2;
    if (!panelOk) return { pass: false, evidence: ev, note: '931 面板与 fundData/等级口径不符' };

    // 932 真发：若目标档已领则改找同表里未领且等级达标的一档；都没有则验证拒绝路径。
    const claimed = (playerOf(readWorld(), api).fundClaimed ?? []).map(String);
    const keyOf = (id) => '1:' + id;
    const claimable = fundRows.filter((r) => Number(r.conditionPara) <= lv && !claimed.includes(keyOf(r.id)));
    if (!claimable.length) {
      api.clear();
      await api.send(932, { it1: type, it2: rowIt1, it3: 0 });
      await api.wait(() => api.hits(20).length > 0 || api.hits(932).length > 0, 4000);
      const code = api.lastAny(20)?.code ?? api.lastAny(932)?.code ?? null;
      const c2 = api.last(20)?.d?.errorNum ?? code;
      ev.push('932 无未领档 ⇒ 拒绝 code=' + c2);
      return { pass: Number(c2) === -1, evidence: ev, note: Number(c2) === -1 ? '所有档已领，拒绝路径正确' : '无未领档却未拒绝' };
    }
    const target = claimable[0];
    // 奖励第一件必须是「可量化」的：纯数字货币（10001–10004 走 money/gold 镜像、10201/10202 走 wallets）
    // 或背包道具。原写法只认 10002/10003，遇到 10004 直接 NaN ⇒ 判据恒假（第 232 轮实测 3.9 假红）。
    const reward0 = String(target.rewards ?? '').split(';').map((s) => s.split(','))
      .find((a) => /^[A-Za-z0-9_]+$/.test(String(a[0] ?? '').trim()) && Number(a[1] ?? 0) > 0);
    const rewardId = String(reward0?.[0] ?? '').trim();
    const rewardN = Number(reward0?.[1] ?? 0);
    const before = playerOf(readWorld(), api);
    const cur0 = rewardId ? walletOf(before, rewardId) : NaN;
    const mark = readServerLog().length;
    api.clear();
    await api.send(932, { it1: type, it2: Number(target.id), it3: 0 });
    await api.wait(() => /CAREER FUND CLAIM/.test(readServerLog().slice(mark)) || api.hits(932).length > 0, 5000);
    const seg = readServerLog().slice(mark);
    const line = (seg.match(/CAREER FUND CLAIM[^\n]*/) ?? [])[0] ?? null;
    const code = api.lastAny(932)?.code ?? null;
    // r300 P0-1：932 的台账与发货是 debounce 异步落盘 ⇒ 有界轮询等到两者都到位
    const after = await waitPlayer(api, (p) => (p.fundClaimed ?? []).map(String).includes(keyOf(target.id))
      && (!rewardId || walletOf(p, rewardId) === cur0 + rewardN));
    const cur1 = rewardId ? walletOf(after, rewardId) : NaN;
    ev.push('932 领 id=' + target.id + ' 日志=' + (line ?? '(无)') + ' code=' + code + ' fundClaimed 含=' + (after.fundClaimed ?? []).includes(keyOf(target.id)));
    ev.push('奖励 ' + rewardId + ' ' + cur0 + '→' + cur1 + ' (期望 +' + rewardN + ', 配置 ' + (target.rewards ?? '') + ')');
    const pass = !!line && code === 0 && (after.fundClaimed ?? []).includes(keyOf(target.id)) && !!rewardId && Number.isFinite(cur0) && Number.isFinite(cur1) && cur1 === cur0 + rewardN;
    return { pass, evidence: ev, note: pass ? '933 开启 + 931 面板对配置 + 932 真发配置奖励并写 fundClaimed' : '缺口：' + [!line && '932 日志', code !== 0 && '932 code', !(after.fundClaimed ?? []).includes(keyOf(target.id)) && 'fundClaimed', cur1 !== cur0 + rewardN && '奖励'].filter(Boolean).join(', ') };
  },
};
//       ②1793 回 IntStrMsgList，list 条数 = shiJieBossGift 表行数（2），每项 intValue = 剩余次数
// 注：服务端未设 SJBOSS_FORCE_OPEN，必须按真实时间窗断言，不能硬编码 1。
const item310 = {
  id: '3.10',
  name: '世界 Boss 入口 1781 / 商店 1793',
  device: false,
  device: false, mutates: true,
  async run(api) {
    const ev = [];
    await api.wait(() => api.last(1781) !== null, 3000);
    const h = api.last(1781);
    if (!h) return { pass: false, evidence: ev.concat('登录链里没有 S2C_1781'), note: '1781 未推送' };
    const d = h.d ?? {};
    const st = Number(d.intValue2 ?? -1);
    const open = Number(d.intValue ?? -1);
    const remain = Number(d.strValue ?? -1);
    // 复刻 worldboss.ts 的 sjPhase，但 openWeek 与开闭时间全部从 shiJieBossData.txt 读（原写法硬编码 12:00~14:30，
    // 配置一改就假红，且完全没有校验 openWeek 这条分支）。
    const cfg = configRows('shiJieBossData')[0] ?? {};
    const week = String(cfg.openWeek ?? '').split(',').map((x) => Number(x.trim())).filter((x) => x > 0);
    const hm = (spec) => {
      const [hh, mm] = String(spec ?? '').split(':');
      return { h: Number(hh) || 0, m: Number(mm) || 0 };
    };
    const openHM = hm(String(cfg.openTime ?? '').split('~')[0]);
    const closeHM = hm(String(cfg.endTime ?? '').split('~')[1] ?? cfg.endTime);
    const now = new Date();
    const dow = now.getDay() === 0 ? 7 : now.getDay();
    const startMs = new Date(now.getFullYear(), now.getMonth(), now.getDate(), openHM.h, openHM.m, 0, 0).getTime();
    const endMs = new Date(now.getFullYear(), now.getMonth(), now.getDate(), closeHM.h, closeHM.m, 0, 0).getTime();
    // 审计 §4：openWeek 留空时 weekOk 恒真，「非开放日」分支永远覆盖不到 ⇒ 配置缺失不能算通过。
    if (!week.length) {
      return { pass: null, evidence: ev.concat('shiJieBossData.openWeek 为空：sjPhase 的「非开放日」分支无法自证'), note: '配置 openWeek 缺失，跳过（不算通过）' };
    }
    const weekOk = week.includes(dow);
    const want = !weekOk ? 0 : now.getTime() < startMs ? 1 : now.getTime() < endMs ? 2 : 3;
    ev.push('S2C_1781 intValue=' + open + ' intValue2=' + st + ' remain=' + remain);
    ev.push('配置 openWeek=[' + week.join(',') + '] 开放 ' + String(cfg.openTime) + ' 结算 ' + String(cfg.endTime) + '；本地 ' + now.toTimeString().slice(0, 8) + ' dow=' + dow + ' ⇒ 期望 state=' + want);
    // SJBOSS_FORCE_OPEN=1 时 sjPhase 恒返 {state:2, remain:7200}：窗口外无法自证，标 SKIP 而不是假红。
    if (st === 2 && want !== 2 && remain === 7200) {
      return { pass: null, evidence: ev, note: '服务端带 SJBOSS_FORCE_OPEN=1（强制开启态），窗口外无法自证；验收服请去掉该开关' };
    }
    // 审计 §4：open 完全由 st 推导、remain>=0 恒真（sjGiftPayload 用 Math.max 兜底）。
    // 改成用已算出的窗口端点求「期望剩余秒」并与 remain 比对（±120s 容差，覆盖请求与本地时钟漂移）。
    // 注意 state 0（非开放日）/3（已结束）时 sjPhase 的 remain 语义是 0，只有 2（进行中）才有剩余秒。
    // sjPhase 实际口径（server/src/worldboss.ts:662-675）：state=1 ⇒ 距开场秒数（不是 0）、
    // state=2 ⇒ 距结束秒数、state=0/3 ⇒ 0。之前只按 state=2 算，state=1 时会假红。
    const wantRemain = st === 2 ? Math.round((endMs - now.getTime()) / 1000)
      : st === 1 ? Math.round((startMs - now.getTime()) / 1000) : 0;
    const remainOk = Math.abs(remain - Math.max(0, wantRemain)) <= 120;
    ev.push('1781 remain 期望=' + Math.max(0, wantRemain) + '（state=' + st + '，容差 ±120s）⇒ ' + (remainOk ? '一致' : '不符'));
    const phaseOk = st === want && open === (st === 1 || st === 2 ? 1 : 0) && remainOk;
    // ② 1793 商店（先按配置+台账核对），随后 1794 真买一档并复核（见 ③）。
    // 原写法只核 intValue === max(0, buyNum - 已买)，而夹具里「已买」恒空 ⇒ 退化成回显 buyNum：
    // 把 sjGiftBuy 的 s.gift[g.id] = got + 1 删掉（限购永不消耗、可无限买）也照样绿。
    api.clear();
    await api.send(1793, {});
    const ok1793 = await api.wait(() => api.hits(1793).length > 0, 3000);
    if (!ok1793) return { pass: false, evidence: ev.concat('no S2C_1793'), note: '世界 Boss 商店未下发' };
    const shop = api.lastAny(1793);
    const list = shop?.d?.list ?? [];
    const gifts = configRows('shiJieBossGift').map((r) => ({
      id: String(r.id), giftId: String(r.giftId), buyNum: Number(r.buyNum), awards: parseItems(String(r.awards ?? '')),
    }));
    const ledger0 = playerOf(readWorld(), api).worldBoss?.gift ?? {};
    const remainOf = (rows, g) => Number((rows ?? []).find((r) => String(r.strValue) === g.giftId)?.intValue ?? -1);
    const expectRemain = (g, ledger) => Math.max(0, g.buyNum - Number(ledger?.[g.id] ?? 0));
    const shopBad0 = gifts.filter((g) => remainOf(list, g) !== expectRemain(g, ledger0));
    ev.push('S2C_1793 code=' + shop.code + ' list=' + JSON.stringify(list));
    ev.push('配置 ' + gifts.map((g) => g.giftId + '×' + g.buyNum).join(',') + ' 存档已买=' + JSON.stringify(ledger0) + ' ⇒ 不匹配档=' + shopBad0.length);
    let shopOk = shop.code === 0 && list.length === gifts.length && shopBad0.length === 0;

    // ③ 1794 真买：买一档必须四证 —— ①服务端日志 ok=1 ②存档 s.gift[id] +1 ③再拉 1793 该档剩余 -1
    // ④买到上限后再买必须 ok=0 reason=limit 且台账不变（限购真生效，不是只回显）。
    let buyOk = true;
    const target = gifts.find((g) => expectRemain(g, ledger0) > 0) ?? null;
    if (!target) return { pass: null, evidence: ev.concat('1794 跳过：所有档位已买满（夹具耗尽），无法验证购买'), note: '所有世界 Boss 礼包档位已买满（需独立夹具重置 worldBoss.gift）' }; // order-audit 修法1：note 写跳过就别判 FAIL
    else {
      let ledSeen = Number(ledger0?.[target.id] ?? 0);
      const buyOnce = async () => {
        const mark = readServerLog().length;
        api.clear();
        await api.send(1794, { str: target.giftId });
        await api.wait(() => /SJBOSS 1794 gift /.test(readServerLog().slice(mark)) || api.hits(1794).length > 0, 4000);
        const line = (readServerLog().slice(mark).match(/SJBOSS 1794 gift [^\n]*/) ?? [])[0] ?? null;
        const code = api.lastAny(1794)?.code ?? null;
        // r300 P0-1：购买台账是 debounce 异步落盘。ok=1 ⇒ 有界轮询等台账真的变大；
        // ok=0（限购拒绝，不写盘）⇒ 等文件静止，旧快照即拒绝后的真实台账。
        let led;
        if (/ok=1/.test(line ?? '')) {
          led = (await waitPlayer(api, (p) => Number(p.worldBoss?.gift?.[target.id] ?? 0) > ledSeen)).worldBoss?.gift ?? {};
          ledSeen = Number(led?.[target.id] ?? 0);
        } else {
          await waitQuiet();
          led = playerOf(readWorld(), api).worldBoss?.gift ?? {};
        }
        api.clear();
        await api.send(1793, {});
        await api.wait(() => api.hits(1793).length > 0, 3000);
        const rows = api.lastAny(1793)?.d?.list ?? [];
        return { line, code, led, remain: remainOf(rows, target) };
      };
      const want0 = expectRemain(target, ledger0);
      const first = await buyOnce();
      const ok1 = !!first.line && /ok=1/.test(first.line) && first.code === 0
        && Number(first.led?.[target.id] ?? 0) === Number(ledger0?.[target.id] ?? 0) + 1
        && first.remain === want0 - 1;
      ev.push('1794 首买 ' + target.giftId + ' 日志=' + (first.line ?? '(无)') + ' code=' + first.code + ' 台账=' + Number(ledger0?.[target.id] ?? 0) + '→' + Number(first.led?.[target.id] ?? 0) + ' 剩余 ' + want0 + '→' + first.remain);
      let last = first;
      for (let k = 0; k < Math.max(0, target.buyNum - 1) && last.remain > 0; k += 1) last = await buyOnce();
      const limit = await buyOnce();
      const okLimit = /ok=0/.test(limit.line ?? '') && /limit/.test(limit.line ?? '') && limit.code === -1
        && Number(limit.led?.[target.id] ?? 0) === target.buyNum && limit.remain === 0;
      ev.push('1794 限购 日志=' + (limit.line ?? '(无)') + ' code=' + limit.code + ' 台账=' + Number(limit.led?.[target.id] ?? 0) + '/' + target.buyNum + ' 剩余=' + limit.remain);
      buyOk = ok1 && okLimit;
      shopOk = shopOk && limit.remain === 0;
    }
    const pass = phaseOk && shopOk && buyOk;    return {
      pass,
      evidence: ev,
      note: pass ? '1781 与 sjPhase（配置窗口）同口径、1793 各档剩余次数 = buyNum − 已买' : '缺口：' + [!phaseOk && ('1781 与配置窗口不符（state=' + st + ' 期望 ' + want + ' remain=' + remain + ' 期望 ' + Math.max(0, wantRemain) + '）'), !shopOk && '1793 载荷不符（档位/剩余次数对不上配置）'].filter(Boolean).join(', '),
    };
  },
};

export const items = [item04, item32, item33, item39, item310];

