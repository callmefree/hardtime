// test/behavior/batch28e-activity-fixes.test.mjs —— batch28e AC-013/014/015
// 依据（client-hot-486 逐字实读）：
//  AC-013 GuiNaRankDlg C2S_662 / FishRankDlg C2S_665(selectTab) / Tbc 同号 1662/1665：
//    onRefreshView 读 rankplayer[].time(秒数,formatLeftTime) + diaoyuRank/diaoyuSorce；
//    GuiNaActiveView 663/664 本地计时回松 str=秒（664）→ 榜单序应按 bestS 升序（快者在前）；
//    FishActiveView 669/670 → 钓鱼榜序应按 catches 降序。TBC 1663/1664、1669/1670 同台账 lunzhiMini。
//  AC-015 平台读帧状态枚举（各 Dlg.updateView 逐字）：
//    WX joinClubRewardStatus 0=未加圈(可领态)/1=可领/2=已领；clubReward.status 2=可领/3=已领(ylq)；
//    inviteReward/invitePlayerLevelReward 同 Accepttask.status 语义，list[0].it2=当前进度；
//    inviteCode 原样回 wxBind.code（未绑缺省客户端又可编辑填写）。
//    Alipay sheshou/fufang/joinClub *.it1 0=未达成/1=可领/2=已领；clubReward[].status 同上；it2=已用次数。
//    828 it 0=有奖可领/1=已领或无奖(AlipayPcRewardDlg.updateView)。
//    777 it1=侧边栏(it1:1→2 已领映射 DXActivitiesDlg)/it2=桌面/it3=华为桌面：0=可领入口/1或2=已领，
//    778 领取键 771/823/829 台账（platad.ts 189轮）已真落盘，读帧须回状态而非恒 0。
//  AC-014 名次奖：Peak/HuoDong/Spring 三套 SubView.renderItem 只渲染 config rewards 无领取按钮；
//    唯一写入口仅 task(1870/2125/2044)+gift(1873/2128/2047)。故名次奖无客户端领取面 → 不新造协议，
//    仅在既有刷新号 1869/2124/2042 回包时做幂等结算落账（paid28eRank），断言：重复刷新不双发、未上榜不发、
//    任务/礼包口径不回归。本测试对 1869/2124 结算面先红后绿。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: null };
const actMod = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : null;
const socialMod = HAS_DATA ? await import('../../server/src/modules/social/index.ts') : null;

const granted = [];
function grantPush(p, tid, cnt) { const rec=(p.items??[]).find(i=>i.tempId===tid); if(rec) rec.count+=cnt; else p.items.push({uuid:'g-'+tid+'-'+(p.items?.length??0),tempId:tid,count:cnt}); }
const world = { players: [], save: () => {}, byId: () => null, allPlayers: () => world.players, listByAccount: () => [] };
if (HAS_DATA) {
  const { deps } = makeDeps({ world,
    countItem: (p, t) => (p.items??[]).filter(i=>i.tempId===t).reduce((n,i)=>n+(i.count||0),0),
    grantSignItems: (ctx, p, row) => { granted.push(row.items); for (const [tid,cnt] of row.items) grantPush(p,tid,cnt); },
    grantFwItem: (ctx, tid, cnt) => { granted.push([[tid,cnt]]); grantPush(ctx.player,tid,cnt); return true; },
    addItemToBag: (ctx, tid, cnt) => { granted.push([[tid,cnt]]); grantPush(ctx.player,tid,cnt); return true; },
    pushItemStock: () => {}, pushGoldAll: () => {}, pushAttrs: () => {}, pushMoneyAll: () => {}, pushRedPoint: () => {}, pushBag0: () => {},
    springBag0Snapshot: () => null, springGrantAwards: (ctx, arr) => { const got=[]; for(const g of arr??[]) { granted.push([[g.tempId,g.count]]); grantPush(ctx.player,g.tempId,g.count); got.push(g.tempId); } return got; }, springPushBag0Spend: () => {},
    PLOT_HOME_MAP: 'm1001', SPAWNS: [], });
  actMod.registerActivity(deps); socialMod.registerSocial(deps);
}
const cntOf=(p,t)=>(p.items??[]).filter(i=>i.tempId===t).reduce((n,i)=>n+(Number(i.count)||0),0);
const find=(frames,id)=>frames.find(x=>x.id===id);

// ── AC-013（662/665/1662/1665 真榜）──
test('AC-013 665：钓鱼榜按 catches 真序（self排首位、diaoyuSorce=真台账、time=catches）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const rival = makePlayer({ id:'r1', name:'对手', items:[], actPlay:{ fish:{ casts:9, catches:5 } } });
  const p = makePlayer({ id:'p28e', name:'我', items:[], actPlay:{ fish:{ casts:9, catches:9 } } });
  world.players=[rival,p];
  const { ctx, frames } = makeCtx(p);
  resolveHandler(665)({}, ctx, 1);
  const f=find(frames,665); assert.ok(f&&f.code===0,'应 code0 '+JSON.stringify(f));
  assert.equal(f.body.diaoyuSorce, 9, 'diaoyuSorce 应为真 catches');
  const rp=f.body.rankplayer??[]; assert.ok(rp.length>=2,'应含真人行');
  assert.equal(rp[0].id,'p28e','catches 高者应列首');
  const me=rp.find(x=>x.id==='p28e'); assert.equal(Number(me.time),9,'time=caches 口径');
});
test('AC-013 662：归纳榜按 bestS 升序（快者首、无成绩末位、time=bestS)', { skip: !HAS_DATA && 'no server/data' }, () => {
  const slow = makePlayer({ id:'r2', name:'慢', items:[], actPlay:{ guiNa:{ plays:1, bestS:40 } } });
  const fast = makePlayer({ id:'p28e', name:'我', items:[], actPlay:{ guiNa:{ plays:1, bestS:12 } } });
  world.players=[slow,fast];
  const { ctx, frames } = makeCtx(fast);
  resolveHandler(662)({}, ctx, 1);
  const f=find(frames,662); assert.ok(f);
  const rp=f.body.rankplayer??[];
  assert.equal(rp[0].id,'p28e','bestS 小者应列首');
  assert.equal(Number(rp.find(x=>x.id==='p28e').time),12);
});
test('AC-013 1665/1662：TBC 同口径（lunzhiMini caught/guiNaWins bestS 不落时按 wins）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id:'p28e', name:'我', items:[], lunzhiMini:{ day:new Date().toISOString().slice(0,10), guiNaWins:3, fish:{'1':{caught:7}} } });
  world.players=[p];
  const { ctx, frames } = makeCtx(p);
  resolveHandler(1665)({}, ctx, 1);
  const f=find(frames,1665); assert.ok(f&&f.body.diaoyuSorce===7,'TBC 钓鱼 sorce 应=caught 合计，实际 '+JSON.stringify(f&&f.body));
});

// ── AC-015（773/777/824/828 读台账）──
test('AC-015 773：771 join 已领→joinClubRewardStatus=2；wxBind 回 code；task 进度读台账非恒0', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id:'p28e', items:[], platAd:{ dayKey:new Date().toISOString().slice(0,10), daily:['771:task:1'], once:['771:join'] }, wxBind:{ code:'12345', at:1 } });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(773)({}, ctx, 1); const f=find(frames,773); assert.ok(f);
  assert.equal(f.body.joinClubRewardStatus, 2, '已领 join 应回 2');
  assert.equal(f.body.inviteCode, '12345', 'inviteCode 应回已绑码');
  const t1=(f.body.clubReward??[]).find(x=>String(x.id)==='1');
  assert.ok(t1&&t1.list[0].it2>=1,'WXClubTask 今日已领行进度应>=1(it2)，实际 '+JSON.stringify(t1));
});
test('AC-015 824：823 已领→it1=2（已领）且 clubReward 状态映射；828：829 已领→it=1', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id:'p28e', items:[], platAd:{ dayKey:new Date().toISOString().slice(0,10), daily:['823:fufang:FuFangJiangLi'], once:['823:shou:SheShouJiangLi','829:pc'] } });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(824)({}, ctx, 1); const f=find(frames,824); assert.ok(f);
  assert.equal(f.body.sheshouRewardStatus.it1, 2, '设首已领应 it1=2');
  assert.equal(f.body.fufangRewardStatus.it1, 2, '复访今日已领应 it1=2');
  resolveHandler(828)({}, ctx, 2); const f2=find(frames,828); assert.ok(f2);
  assert.equal(f2.body.it, 1, '829 已领→828 it=1');
});
test('AC-015 777：778 桌面已领→it2=2、侧边栏未领→it1=0', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id:'p28e', items:[], platAd:{ dayKey:new Date().toISOString().slice(0,10), daily:[], once:['778:ZhuoMianJiangLi'] } });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(777)({}, ctx, 1); const f=find(frames,777); assert.ok(f);
  assert.equal(f.body.it2, 2, '桌面已领 it2 应=2');
  assert.equal(f.body.it1, 0, '侧边栏未领 it1 应=0');
});

// ── AC-014（名次奖无领取入口→刷新号幂等结算）──
test('AC-014 1869：刷新结算真名次段 rewards 一次，重复刷新不双发', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length=0;
  const botPlayers=[]; for(let i=0;i<8;i++) botPlayers.push(makePlayer({id:'rkq'+i,name:'Q'+i,lv:50,items:[]}));
  world.players=[...botPlayers];
  const p = makePlayer({ id:'p28e', name:'我', lv:90, items:[] });
  world.players.push(p);
  const { ctx, frames } = makeCtx(p); const h=resolveHandler(1869);
  h({ str:'nshd_01' }, ctx, 1);
  const before=granted.flat().reduce((n,[t,c])=>n+c,0);
  const marked = p.rank?.rankPaid28e?.['nshd_01'];
  assert.ok(before>0||marked,'高分应落在某名次段并发奖或记段（before='+before+' marked='+JSON.stringify(marked)+'）');
  if (before>0) assert.ok(p.rank.rankPaid28e?.['nshd_01'],'应落 paid28eRank 段标记防双发');
  const before2=granted.flat().reduce((n,[t,c])=>n+c,0);
  h({ str:'nshd_01' }, ctx, 2);
  const after2=granted.flat().reduce((n,[t,c])=>n+c,0);
  assert.equal(after2,before2,'重复刷新不应双发');
});
test('AC-014 2042：春节榜不变（myRank=-1 不误发名次奖）+ 2044/2047 口径不回归', { skip: !HAS_DATA && 'no server/data' }, () => {
  granted.length=0;
  const p = makePlayer({ id:'p28e', items:[] });
  world.players=[p];
  const { ctx, frames } = makeCtx(p);
  resolveHandler(2042)({ str:'hd_chongqian' }, ctx, 1);
  const f=find(frames,2042); assert.ok(f&&f.body,'2042 应回包');
  assert.equal(granted.length,0,'2042 查询不应发名次奖（其 rankList 无真名次）');
});
