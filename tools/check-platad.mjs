// tools/check-platad.mjs - 第 189 轮 Batch-B3b：平台推广族 7 号（771/772/778/811/812/823/829）
// 用法：
//   node tools/check-platad.mjs --unit     # 纯逻辑单测（不需要服务器，不连端口）
// 说明：本探针只做单元级契约核对（配置表解析 / 台账幂等 / 跨日重置 / 回包字段），
//       端到端联调需先在 server/src/index.ts 按 impl-b3b-wiring.md 接线后再另跑。
const UNIT = process.argv.includes('--unit');
if (!UNIT) {
  console.log('check-platad: unit-only probe, pass --unit (no server, no port)');
  process.exit(0);
}

const G = await import('../server/src/modules/shop/platad.ts');
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const DAY = 86400000;
const T0 = Date.UTC(2026, 10, 19, 3, 0, 0); // 2026-11-19T03:00:00Z
const T1 = T0 + DAY; // 次日

/** 记录发奖的假 grant，同时可模拟失败 */
function mkGrant(failTempId) {
  const got = [];
  const fn = (t, c) => { if (failTempId && t === failTempId) return false; got.push([t, c]); return true; };
  return { fn, got };
}
const P = () => ({ accountId: 'test1' });

// ---- 0. 公共工具 ----
const pi = G.parseItems('10004,300;I0020001,50;I0020005,200');
ck('parseItems 三段解析', pi.length === 3 && pi[0][0] === '10004' && pi[0][1] === 300 && pi[2][0] === 'I0020005');
ck('parseItems 空串 -> []', G.parseItems('').length === 0 && G.parseItems(null).length === 0 && G.parseItems(undefined).length === 0);
ck('parseItems 缺数量默认 1', (() => { const r = G.parseItems('I0020001'); return r.length === 1 && r[0][1] === 1; })());
ck('parseItems 跳过空段', G.parseItems('10004,20;;  ;I1,2').length === 2);
ck('dayKey 是 UTC YYYY-MM-DD', G.platAdDayKey(T0) === '2026-11-19' && G.platAdDayKey(0) === '1970-01-01');
ck('dayKey 用 UTC 而非本地（03:00Z 仍属同日）', G.platAdDayKey(Date.UTC(2026, 10, 19, 23, 59, 0)) === '2026-11-19');

// ---- 1. 771 微信小游戏 ----
{
  const p = P(); const g = mkGrant();
  const r = G.wxClubClaim(p, 0, 'jiaRuReward', g.fn, T0);
  ck('771 加圈奖励领取成功 code=0', r.code === 0 && r.note === 'ok');
  ck('771 加圈奖励发 3 件且首件 10004x300', g.got.length === 3 && g.got[0][0] === '10004' && g.got[0][1] === 300);
  ck('771 回包 IdMsg.str 原样回 id', r.body && r.body.str === 'jiaRuReward');
  ck('771 台账 once 记 771:join', p.platAd.once.includes('771:join') && p.platAd.dayKey === '2026-11-19');
  const g2 = mkGrant();
  const r2 = G.wxClubClaim(p, 0, 'jiaRuReward', g2.fn, T0);
  ck('771 重复领取 code=2 且不再发奖', r2.code === 2 && g2.got.length === 0);
  ck('771 未知 id 被拒', G.wxClubClaim(P(), 0, 'nope', mkGrant().fn, T0).code === 1);
  ck('771 kind 与配置 type 不一致被拒', G.wxClubClaim(P(), 2, 'jiaRuReward', mkGrant().fn, T0).code === 1);
  ck('771 空 id 被拒', G.wxClubClaim(P(), 0, '  ', mkGrant().fn, T0).note === 'empty_id');
  ck('771 未知 kind 被拒', G.wxClubClaim(P(), 99, 'jiaRuReward', mkGrant().fn, T0).note.indexOf('unknown_kind') === 0);
  ck('771 无玩家被拒', G.wxClubClaim(null, 0, 'jiaRuReward', mkGrant().fn, T0).note === 'no_player');
}
{
  const GATE = { done: () => true };
  // 任务类行（1/3/4）没有真实进度源时必须 needs_state：不发奖、不落台账
  const q = P();
  const s0 = G.wxClubClaim(q, 1, '1', mkGrant().fn, T0);
  ck('771 每日任务无进度源回 needs_state', s0.code === 1 && s0.note === 'needs_state:1');
  ck('771 needs_state 仍回 IdMsg 体且不落台账', s0.body.str === '1' && q.platAd === undefined);
  ck('771 邀请奖励 101 无 gate 被拒', G.wxClubClaim(P(), 3, '101', mkGrant().fn, T0).note === 'needs_state:101');
  ck('771 等级奖励 100001 无 gate 被拒', G.wxClubClaim(P(), 4, '100001', mkGrant().fn, T0).note === 'needs_state:100001');
  ck('771 gate 返回 false 仍拒', G.wxClubClaim(P(), 1, '1', mkGrant().fn, T0, { done: () => false }).note === 'needs_state:1');
  let seen = null;
  const spy = { done: (id, need) => { seen = [id, need]; return true; } };
  G.wxClubClaim(P(), 1, '3', mkGrant().fn, T0, spy);
  ck('771 gate 收到 (id, 配置 taskNeed)', seen !== null && seen[0] === '3' && seen[1] === 3);

  const p = P();
  const a = G.wxClubClaim(p, 1, '1', mkGrant().fn, T0, GATE);
  const b = G.wxClubClaim(p, 1, '1', mkGrant().fn, T0, GATE);
  const c = G.wxClubClaim(p, 1, '1', mkGrant().fn, T1, GATE);
  ck('771 每日任务 gate 放行后当日可领、当日重复拒、次日重置', a.code === 0 && b.code === 2 && c.code === 0);
  ck('771 跨日重置清空 daily 但保留 once', p.platAd.dayKey === '2026-11-20' && p.platAd.daily.length === 1 && p.platAd.daily[0] === '771:task:1');
  const g = mkGrant();
  const d = G.wxClubClaim(P(), 3, '101', g.fn, T0, GATE);
  ck('771 邀请奖励 101 gate 放行可领', d.code === 0 && g.got.length > 0);
  ck('771 邀请奖励 999 被拒', G.wxClubClaim(P(), 3, '999', mkGrant().fn, T0, GATE).code === 1);
  const p4 = P();
  const f1 = G.wxClubClaim(p4, 4, '100001', mkGrant().fn, T0, GATE);
  const f2 = G.wxClubClaim(p4, 4, '100001', mkGrant().fn, T1, GATE);
  ck('771 等级奖励 100001 gate 放行且终身一次（次日仍拒）', f1.code === 0 && f2.code === 2);
}
{
  const p = P();
  const g = mkGrant('I0020001');
  const r = G.wxClubClaim(p, 0, 'jiaRuReward', g.fn, T0);
  ck('771 发奖失败回 code=1 且 note 指明物品', r.code === 1 && r.note === 'grant_failed:I0020001');
  ck('771 发奖失败不落台账（可重试）', G.platAdClaimed(p, '771:join', T0) === false);
  ck('771 发奖失败带回已发部分', r.items.length === 1 && r.items[0][0] === '10004');
  ck('771 缺 grant 回调被拒', G.wxClubClaim(P(), 0, 'jiaRuReward', undefined, T0).note === 'no_grant_fn');
}

// ---- 2. 772 邀请码绑定 ----
{
  const p = P();
  const bad1 = G.wxInviteBind(p, 'ab', T0);
  const bad2 = G.wxInviteBind(p, '', T0);
  const bad3 = G.wxInviteBind(p, '1234567890123', T0);
  ck('772 非数字/空/超长一律 it=0', bad1.body.it === 0 && bad2.body.it === 0 && bad3.body.it === 0 && bad1.code === 1);
  const ok = G.wxInviteBind(p, '12345', T0);
  ck('772 合法邀请码 it=1 且 code=0', ok.code === 0 && ok.body.it === 1);
  ck('772 落 wxBind 台账', p.wxBind && p.wxBind.code === '12345' && p.wxBind.at === T0);
  const dup = G.wxInviteBind(p, '54321', T0);
  ck('772 已绑定后任何再绑 it=0', dup.body.it === 0 && dup.note === 'already_bound' && p.wxBind.code === '12345');
  ck('772 无玩家也回 it=0 不崩', G.wxInviteBind(null, '1234', T0).body.it === 0);
}

// ---- 3. 778 加桌面 / 侧边栏 ----
{
  const p = P(); const g = mkGrant();
  const a = G.dxDesktopClaim(p, 'ZhuoMianJiangLi', g.fn, T0);
  ck('778 桌面奖励领取成功且发 3 件', a.code === 0 && g.got.length === 3);
  ck('778 回包无 body（该号只能 ack）', a.body === undefined);
  ck('778 重复领取 code=2', G.dxDesktopClaim(p, 'ZhuoMianJiangLi', mkGrant().fn, T0).code === 2);
  ck('778 华为桌面键独立记账', G.dxDesktopClaim(p, 'HuaWeiZhuoMianJiangLi', mkGrant().fn, T0).code === 0);
  ck('778 侧边栏键独立记账', G.dxDesktopClaim(p, 'CeBianLanJiangLi', mkGrant().fn, T0).code === 0);
  ck('778 advertData 的 GGFL 号不是 778 的 id（用错表即拒）', G.dxDesktopClaim(P(), 'GGFL10001', mkGrant().fn, T0).code === 1);
  ck('778 终身后次日仍拒', G.dxDesktopClaim(p, 'ZhuoMianJiangLi', mkGrant().fn, T1).code === 2);
}

// ---- 4. 811 尊享状态 ----
{
  const z = G.zunxiangPayload();
  ck('811 list 至少 1 行（客户端读 list.length）', Array.isArray(z.list) && z.list.length >= 1);
  ck('811 intValue 全是 zunXiangData 真实数字 id', z.list.every((x) => Number.isInteger(x.intValue) && x.intValue >= 1));
  ck('811 intValue2 全 0（与 494 既有约定一致）', z.list.every((x) => x.intValue2 === 0));
  ck('811 id 与 zunXiangData 行数一致', z.list.length === G.zunxiangIds().length && G.zunxiangIds().every((i) => /^[0-9]+$/.test(i)));
}

// ---- 5. 812 广告回执 ----
{
  const a = G.adReceiptPayload(null, T0);
  ck('812 无玩家回空 list 不崩', Array.isArray(a.list) && a.list.length === 0 && a.str === '');
  const p = P();
  const b = G.adReceiptPayload(p, T0);
  ck('812 只读：不给玩家建 platAd 台账', b.list.length === 0 && p.platAd === undefined);
  p.platAd = { dayKey: '2026-11-19', daily: ['812:GGFL10001'], once: [] };
  const c = G.adReceiptPayload(p, T0);
  ck('812 回显当日已领广告档', c.list.length === 1 && c.list[0].strValue === 'GGFL10001' && c.list[0].intValue === 1);
  const d = G.adReceiptPayload(p, T1);
  ck('812 跨日后不再回显（dayKey 过期）', d.list.length === 0);
}

// ---- 6. 823 支付宝 ----
{
  const p = P();
  const a = G.alipayClaim(p, 0, 'SheShouJiangLi', mkGrant().fn, T0);
  const b = G.alipayClaim(p, 0, 'SheShouJiangLi', mkGrant().fn, T1);
  ck('823 设首奖励终身一次（次日仍拒）', a.code === 0 && b.code === 2);
  ck('823 回包 IdMsg.str 原样回 id', a.body && a.body.str === 'SheShouJiangLi');
  const c = G.alipayClaim(p, 1, 'FuFangJiangLi', mkGrant().fn, T0);
  const d = G.alipayClaim(p, 1, 'FuFangJiangLi', mkGrant().fn, T0);
  const e = G.alipayClaim(p, 1, 'FuFangJiangLi', mkGrant().fn, T1);
  ck('823 复访奖励每日一次、当日重复拒、次日可再领', c.code === 0 && d.code === 2 && e.code === 0);
  ck('823 加圈奖励领取成功', G.alipayClaim(p, 2, 'JiaQuanJiangLi', mkGrant().fn, T0).code === 0);
  const tq = P();
  const t0 = G.alipayClaim(tq, 3, '1', mkGrant().fn, T0);
  ck('823 游戏圈任务无进度源 needs_state 且不落台账', t0.code === 1 && t0.note === 'needs_state:1' && tq.platAd === undefined);
  const GATE = { done: () => true };
  const t1 = G.alipayClaim(p, 3, '1', mkGrant().fn, T0, GATE);
  const t2 = G.alipayClaim(p, 3, '1', mkGrant().fn, T0, GATE);
  ck('823 游戏圈任务 gate 放行后每日一次', t1.code === 0 && t2.code === 2);
  ck('823 kind 与配置 type 不一致被拒', G.alipayClaim(P(), 0, 'FuFangJiangLi', mkGrant().fn, T0).note === 'kind_mismatch:FuFangJiangLi');
  ck('823 任务表 id 当奖励表 id 用会被拒', G.alipayClaim(P(), 3, 'ZhiFuBaoPcJiangLi', mkGrant().fn, T0).code === 1);
  ck('823 未知 kind 被拒', G.alipayClaim(P(), 9, '1', mkGrant().fn, T0).note.indexOf('unknown_kind') === 0);
  ck('823 发奖失败不落台账', (() => { const q = P(); const r = G.alipayClaim(q, 0, 'SheShouJiangLi', mkGrant('10004').fn, T0); return r.code === 1 && G.platAdClaimed(q, '823:shou:SheShouJiangLi', T0) === false; })());
}

// ---- 7. 829 支付宝 PC ----
{
  const p = P(); const g = mkGrant();
  const a = G.alipayPcClaim(p, 'ZhiFuBaoPcJiangLi', g.fn, T0);
  ck('829 领取成功且 it=1', a.code === 0 && a.body.it === 1 && g.got.length >= 1);
  const b = G.alipayPcClaim(p, 'ZhiFuBaoPcJiangLi', mkGrant().fn, T0);
  ck('829 重复领取 code=2 且 it=0', b.code === 2 && b.body.it === 0);
  ck('829 type 非 3 的行被拒', G.alipayPcClaim(P(), 'SheShouJiangLi', mkGrant().fn, T0).note.indexOf('unknown_id') === 0);
  ck('829 未知 id 也回 it=0 便于客户端判失败', G.alipayPcClaim(P(), 'nope', mkGrant().fn, T0).body.it === 0);
}

// ---- 8. 台账健壮性 ----
{
  const p = { accountId: 'x', platAd: { dayKey: '2026-11-19' } }; // 缺数组字段的脏存档
  const st = G.platAdStateOf(p, T0);
  ck('脏存档缺 daily/once 被补成数组', Array.isArray(st.daily) && Array.isArray(st.once));
  const q = { accountId: 'y', platAd: null };
  const st2 = G.platAdStateOf(q, T0);
  ck('platAd=null 被重建', st2.dayKey === '2026-11-19' && q.platAd === st2);
  ck('platAdClaimed 无玩家返回 false', G.platAdClaimed(null, '771:join', T0) === false);
  const r = P();
  G.wxClubClaim(r, 0, 'jiaRuReward', mkGrant().fn, T0);
  const snapshot = JSON.stringify(r.platAd);
  G.wxClubClaim(r, 0, 'jiaRuReward', mkGrant().fn, T0);
  ck('重复请求不改台账内容（幂等）', JSON.stringify(r.platAd) === snapshot);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('unit ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS platad-unit' : 'FAIL platad-unit');
process.exit(pass === checks.length ? 0 : 1);
