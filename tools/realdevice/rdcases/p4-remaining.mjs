// tools/realdevice/rdcases/p4-remaining.mjs — P4 组：单一 server 进程内的跨接口链路用例
// 覆盖 1.4 副本分配（203→208）、3A.4 团本首通/英魂兑换（1514/1553）、5.3 断线重连。
// 2.4/2.5 魔塔链路依赖 C2S_237 建公会（污染共享存档，且 mota 状态是进程内 Map），按 R7 保守留待独立夹具。
// 纪律：全部有界轮询；帧 + 服务端日志 + 存档回读三证；期望从配置与存档推导。
import { connect } from '../rd-proto.mjs';
import { statSync } from 'node:fs';
import { readWorld, readServerLog, playerOf, configRows, bagCount, WORLD, sleep } from '../rd-case-lib.mjs';

// ── r300 P0-1：world.save() 已是 markDirty + 1s debounce 异步原子写 ──────────────
// 旧写法「收到 ack 后立刻 readFileSync(world.json)」读到的是 flush 之前的旧内容（r299 起整批假红）。
// 断言用的存档回读统一改成有界轮询（40ms 步长 / ≤3000ms）；超时返回最后一次快照，让原断言照旧失败。
async function waitPlayer(api, pred, timeoutMs = 3000) {
  const t0 = Date.now();
  for (;;) {
    const p = playerOf(readWorld(), api);
    if (pred(p)) return p;
    if (Date.now() - t0 > timeoutMs) return p;
    await sleep(40);
  }
}
const worldMtime = () => { try { return statSync(WORLD).mtimeMs; } catch { return 0; } };
/** 负向断言（要求「余额不变」）专用：等文件静止 ≥1 个 debounce 窗口（1s + 余量）再取快照；
 * 真的半写了存档 ⇒ flush 会在 1s 内改写文件，这里会读到新内容，断言照旧变红。 */
async function waitQuiet(quietMs = 1300, timeoutMs = 3000) {
  const t0 = Date.now();
  let m = worldMtime();
  let quietFrom = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await sleep(40);
    const n = worldMtime();
    if (n !== m) { m = n; quietFrom = Date.now(); continue; }
    if (Date.now() - quietFrom >= quietMs) return;
  }
}

function logMark(){ return readServerLog().length; }
function logSince(m){ return readServerLog().slice(m); }
async function gm(api, cmd){ api.clear(); await api.send(9,{str:cmd}); await api.wait(()=>api.hits(9).length>0,3000); }
async function relogin(api){ try{ api.close(); }catch{} return await connect({login:true}); }
async function waitAny(api,id,ms=4000){ return await api.wait(()=>api.hits(id).length>0, ms); }
async function waitDec(api,id,ms=4000){ return await api.wait(()=>api.last(id)!==null, ms); }
function num(v){ const n=Number(v); return Number.isFinite(n)?n:0; }
function countItem(p,id){
  const key=String(id);
  if(key==='10002') return num(p.money); if(key==='10004') return num(p.gold);
  const bag=Array.isArray(p.items)?p.items:(Array.isArray(p.bag)?p.bag:[]);
  let n=0; for(const it of bag){ if(String(it?.tempId??it?.itemId??'')===key) n+=num(it?.count??it?.num??0); }
  if(n) return n;
  const map=p.items&&typeof p.items==='object'&&!Array.isArray(p.items)?p.items:{}; return num(map[key]);
}

const item14 = {
  id:'1.4', name:'副本分配 203→208（同连接即推、逐行回读）', device:false, mutates:true,
  async run(api){
    const ev=[];
    const cfg=configRows('FubenConfig'); const bcf=configRows('FubenBossConfig');
    let mapId='', bossId='', specs=[];
    for(const row of cfg){
      const id=String(row.id??'').trim(); const bosses=String(row.boss??'').split(';').map(x=>x.trim()).filter(Boolean);
      for(const b of bosses){ const br=bcf.find(r=>String(r.id??'')===b); if(!br) continue; const sp=String(br.firstDrops??'').split(';').map(x=>x.trim()).filter(Boolean); if(sp.length){ mapId=id; bossId=b; specs=sp; break; } }
      if(mapId) break;
    }
    if(!mapId) return {pass:null,evidence:ev,note:'配置里找不到带 firstDrops 的副本，无法测分配'};
    ev.push('配置取图 map='+mapId+' boss='+bossId+' firstDrops='+specs.join('|'));
    const mark=logMark(); api.clear(); await api.send(201,{strValue:mapId,intValue:1,intValue2:0});
    const okMap=await waitDec(api,201,5000);
    ev.push('201 mapChange decoded='+okMap+' code='+(api.last(201)?.code??'none'));
    if(!okMap) return {pass:false,evidence:ev,note:'201 未收到解码后的 MapChangeRes'};
    const p=playerOf(readWorld(),api); const pid=String(p.id);
    // P1-1（第236轮审计）：旧断言只看 208 回显了请求里的 bidNum=10 ⇒ 退化成纯回显也能绿。
    // 现在三段合取：①203 帧 code===0（落账被接受，不是 reject）；②208 行里本玩家竞价 == 提交值；
    // ③台账防重：同 (currIndex,itemIndex) 用不同 num 再提交一次，208 必须只剩最后那次的值
    //（ffAllocApply「同一行只留最后一次选择」，server/src/fubenflow.ts:274-284）——纯回显实现无法满足。
    api.clear(); await api.send(203,{currIndex:0,itemIndex:0,num:10});
    await waitAny(api,203,2500);
    await waitDec(api,208,5000);
    // 203 的回包是空 ack（server/src/index.ts:3617 附近 ctx.ack(203, uuid)）⇒ d=null，
    // api.last() 只认解码帧会永远取到 null，必须用 lastAny 取裸帧的 code。
    const code203=api.lastAny(203)?.code??null;
    const frames=api.hits(208).filter(h=>h.d!==null);
    const rows=frames.flatMap(h=>[h.d,...(Array.isArray(h.d?.items)?h.d.items:[])].filter(Boolean));
    const bidOf=(rs,want)=>rs.filter(r=>Array.isArray(r?.playerBid)&&r.playerBid.some(b=>String(b?.playerMsg?.id??'')===pid&&num(b.bidNum)===want));
    const picked=bidOf(rows,10);
    const seg=logSince(mark);
    const logOk=/FUBEN ALLOC 203 /.test(seg);
    // 第二次提交：同一行换 num=100（同档位组，仍合法），台账必须覆盖成 100。
    api.clear(); await api.send(203,{currIndex:0,itemIndex:0,num:100});
    await waitAny(api,203,2500);
    await waitDec(api,208,5000);
    const code203b=api.lastAny(203)?.code??null;
    const rows2=api.hits(208).filter(h=>h.d!==null).flatMap(h=>[h.d,...(Array.isArray(h.d?.items)?h.d.items:[])].filter(Boolean));
    const pickedB=bidOf(rows2,100); const staleA=bidOf(rows2,10);
    const dedupeOk=pickedB.length>0&&staleA.length===0;
    const seg2=logSince(mark); const logOk2=(seg2.match(/FUBEN ALLOC 203 /g)||[]).length>=2;
    ev.push('203 帧='+api.hits(203).length+' code='+code203+' 208 解码帧='+frames.length+' 候选行='+rows.length+' 本玩家竞价行='+picked.length+' 日志203='+logOk);
    ev.push('防重：二次提交 num=100 code='+code203b+' 覆盖行='+pickedB.length+' 残留旧值行='+staleA.length+' 两条日志='+logOk2);
    const pass=code203===0&&logOk&&picked.length>0&&code203b===0&&dedupeOk&&logOk2;
    return {pass,evidence:ev,note:pass?'203 落账被接受（code=0）→ 208 逐行可见本玩家竞价 → 同行改档只留最后一次（台账非回显）':'缺口：'+([code203!==0&&'203 未回 code=0',!logOk&&'无 203 落账日志',!picked.length&&'208 无本玩家竞价行',code203b!==0&&'二次提交未回 code=0',!dedupeOk&&('防重失效(覆盖行='+pickedB.length+',残留='+staleA.length+')'),!logOk2&&'二次提交无落账日志'].filter(Boolean).join(','))};
  },
};

// P1-2（第236轮审计）：旧用例名写"真发货"，但 TuanBenCengData 的第 1 层 reward 是空串
//（实测 270 行里只有 54 行有 reward，且都在第 5/10/15 层，如 T_f1001_5 = 10203,400）
// ⇒ 领首层永远没有金额可验，断言只看标记与日志。现在改为走层链（同图低层已领才开放本层，
// server/src/hjx.ts:290-298）领到首个带 reward 的层，断言钱包真增量；并补重复领取的余额不变。
const item34a = {
  id:'3A.4a', name:'大米精集齐 1514（层链真发货 + 重复拒 + 余额不变）', device:false, mutates:true,
  async run(api){
    const ev=[];
    const cfg=configRows('TuanBenCengData');
    const rows=cfg.map(r=>({mapId:String(r.mapId),layer:num(r.layerNum),reward:String(r.reward??'').trim()})).filter(r=>r.mapId&&r.layer>0);
    const byMap=new Map();
    for(const r of rows){ const a=byMap.get(r.mapId)??[]; a.push(r); byMap.set(r.mapId,a); }
    for(const a of byMap.values()) a.sort((x,y)=>x.layer-y.layer);
    const save0=playerOf(readWorld(),api);
    const claimedOf=save0.tfShouTong??{};
    // 优先选「本图零已领 + 存在带 reward 的层」的图，才能同时验证发货与重复拒。
    const maps=[...byMap.keys()].sort();
    const fresh=maps.find(m=>!Object.keys(claimedOf).some(k=>k.startsWith(m+'_'))&&(byMap.get(m)??[]).some(r=>r.reward));
    if(!fresh) return {pass:null,evidence:ev,note:'所有图都有已领层或没有带 reward 的层，无法验证层链发货（需独立夹具重置 tfShouTong）'};
    const chain=byMap.get(fresh)??[];
    const firstReward=chain.find(r=>r.reward);
    const upTo=firstReward.layer;
    ev.push('选图 map='+fresh+' 目标层='+upTo+' reward='+firstReward.reward);
    // reward 形如 "10203,400"：数字 id 落钱包（purseOf 命中 10001/10002/10003/10004 否则按惯例落 money）
    const [rwId,rwCnt]=firstReward.reward.split(';')[0].split(',');
    const rewardCount=num(rwCnt);
    const purse=(String(rwId)==='10002'||String(rwId)==='10001')?'money':(String(rwId)==='10003'||String(rwId)==='10004')?'gold':'money';
    let chainOk=true, lastCode=null, lastLog='';
    for(const r of chain){
      if(r.layer>upTo) break;
      const m0=logMark(); api.clear(); await api.send(1514,{intValue:r.layer,strValue:fresh});
      const got=await waitDec(api,1514,5000);
      const code=api.last(1514)?.code??null;
      const seg=logSince(m0); const line=seg.split('\n').find(l=>l.includes('TF SHOUTONG 1514 '));
      // r300 P0-1：逐层落账是 debounce 异步落盘 ⇒ 有界轮询等本层标记 saved=2 出现
      const saved=String((await waitPlayer(api,(p)=>String(p.tfShouTong?.[fresh+'_'+r.layer]??'')==='2')).tfShouTong?.[fresh+'_'+r.layer]??'');
      if(!got||code!==0||saved!=='2'||!line){ chainOk=false; ev.push('层 '+r.layer+' FAIL got='+got+' code='+code+' saved='+saved+' 日志='+(line?'有':'无')); break; }
      if(r.layer===upTo){ lastCode=code; lastLog=line.trim(); }
      else ev.push('层 '+r.layer+' code=0 saved=2（无 reward，链条推进）');
    }
    // r300 P0-1：末层发货也走异步落盘 ⇒ 有界轮询等钱包增量到位（超时即按原断言报红）
    const after=await waitPlayer(api,(p)=>num(p[purse])===num(save0[purse])+rewardCount);
    const delta=num(after[purse])-num(save0[purse]);
    ev.push('末层日志='+lastLog.slice(0,140));
    ev.push(purse+' '+num(save0[purse])+'→'+num(after[purse])+' 增量='+delta+' 期望='+rewardCount);
    // 重复领取同一层：必须 code=-1 + 日志 claimed + 余额不变
    const m2=logMark(); api.clear(); await api.send(1514,{intValue:upTo,strValue:fresh});
    const got2=await waitDec(api,1514,5000);
    const code2=api.last(1514)?.code??null;
    const seg2=logSince(m2); const line2=seg2.split('\n').find(l=>l.includes('TF SHOUTONG 1514 '));
    await waitQuiet(); // r300 P0-1：重复领取被拒（不写盘）⇒ 等文件静止再取「余额不变」的证据
    const after2=playerOf(readWorld(),api);
    const delta2=num(after2[purse])-num(after[purse]);
    const dupOk=got2&&code2===-1&&/-> claimed /.test(line2||'')&&delta2===0;
    ev.push('重复领取 code='+code2+' 日志='+(line2?line2.trim().slice(0,100):'(无)')+' 余额再增量='+delta2);
    const pass=chainOk&&delta===rewardCount&&dupOk;
    return {pass,evidence:ev,note:pass?('1514 层链 1..'+upTo+' 逐层落账 → 末层真发 '+rwId+'x'+rewardCount+'（'+purse+' +'+delta+'）→ 重复领取被拒且余额不变'):'缺口：'+([!chainOk&&'层链中途失败',delta!==rewardCount&&('钱包增量 '+delta+' ≠ 期望 '+rewardCount),!dupOk&&'重复领取未被正确拒绝'].filter(Boolean).join(','))};
  },
};

const item34b = {
  id:'3A.4b', name:'英魂兑换 1553（HJY EXCH BUY 真扣真发）', device:false, mutates:true,
  async run(api){
    const ev=[];
    const cfg=configRows('HeroJiYuanExchangeData');
    const constants=configRows('HeroJiYuanConstData');
    const coinId=String(constants.find(r=>String(r.key??'')==='exChangeItemId')?.value??'I0120034');
    const row=cfg.slice().sort((a,b)=>num(a.currPrice)-num(b.currPrice))[0];
    const gid=String(row?.id??'');
    if(!gid) return {pass:null,evidence:ev,note:'无 HeroJiYuanExchangeData 行'};
    const price=num(row.currPrice); const need=Math.max(1,price);
    await gm(api,'addItem,'+coinId+','+need);
    // GM addItem 走 grantFwItem 不落盘，磁盘 world.json 与服务端内存态会分叉；
    // 必须用 S2C_1552 的 ydAllcount（hjyItemCount 即时内存口径）作权威前后快照。
    api.clear(); await api.send(1552,{}); await waitDec(api,1552,4000);
    const coinId0=num(api.last(1552)?.d?.ydAllcount);
    if(coinId0<need) return {pass:null,evidence:ev,note:'1552 内存英魂 '+coinId0+' 不足 '+need+'，无法验证扣减'};
    const mark=logMark(); api.clear(); await api.send(1553,{intValue:1,strValue:gid});
    const got=await waitAny(api,1553,5000);
    const code=api.lastAny(1553)?.code??null;
    const seg=logSince(mark); const line=seg.split('\n').find(l=>l.includes('HJY EXCH BUY ')&&l.includes(' id='+gid+' '));
    api.clear(); await api.send(1552,{}); await waitDec(api,1552,4000);
    const coinId1=num(api.last(1552)?.d?.ydAllcount);
    ev.push('1553 gid='+gid+' coinId='+coinId+' 内存英魂(1552) '+coinId0+'→'+coinId1+' price='+price+' 帧='+got+' code='+code+' 日志='+(line?line.trim().slice(0,140):'(无)'));
    const pass=got&&code===0&&!!line&&coinId1===coinId0-need;
    return {pass,evidence:ev,note:pass?'1553 兑换真扣英魂并留下审计行':'缺口：'+([!got&&'无回帧',code!==0&&'code 非 0',!line&&'无 HJY EXCH BUY 日志',coinId1!==coinId0-need&&'英魂未按配置扣减'].filter(Boolean).join(','))};
  },
};

// P0-3（第236轮审计）：旧实现把 fbFreeEnterCount（repeated SImap 数组）与 gm（在 S2C_3
// LoginPlayerRes tag15，不在 S2C_4）都塞进 num() ⇒ 双双归一成常量 0，"跨重启相等"必然成立。
// 现在改为：fbFreeEnterCount 逐元素 JSON 比较；gm 从 S2C_3 取（独立字段）；且对每个字段
// 先做「非常量性前置」——取不到或为空则显式记为 skipped，不冒充"已保持"。
function fbRows(d){
  const rows=Array.isArray(d?.fbFreeEnterCount)?d.fbFreeEnterCount:[];
  return JSON.stringify(rows.map(r=>String(r?.key??'')+':'+String(r?.value??'')).sort());
}
function gmOf(api){ const r=api.last(3); return r&&r.d?String(r.d.gm??''):null; }
function firstRechargeOf(d){ const a=d?.firstRechargeOrders; return JSON.stringify(Array.isArray(a)?a.slice().sort():[]); }

const item53 = {
  id:'5.3', name:'断线重连：S2C_4/S2C_3 关键快照逐字段复现', device:false,
  async run(api){
    const ev=[];
    await waitDec(api,4,6000);
    const a=api.last(4)?.d??{};
    const gm0=gmOf(api);
    const pick=(d,gm)=>({
      skillQuick:JSON.stringify(d.skillQuick??[]),
      shengWangLv:JSON.stringify(d.shengWangLv??[]),
      fbFreeEnterCount:fbRows(d),
      firstRechargeOrders:firstRechargeOf(d),
      gm:gm,
    });
    const snapA=pick(a,gm0);
    const api2=await relogin(api);
    try{
      await waitDec(api2,4,6000);
      const gm1=gmOf(api2);
      const snapB=pick(api2.last(4)?.d??{},gm1);
      ev.push('重连前 '+JSON.stringify(snapA)); ev.push('重连后 '+JSON.stringify(snapB));
      // 非常量性前置：每项必须至少有一侧取到非空值，否则该字段记为 skipped（不参与 pass 计算，
      // 但会让 note 显式列出），防止再次出现"两项恒 0 也算一致"的假绿。
      const skipped=Object.keys(snapA).filter(k=>{
        const v=snapA[k], w=snapB[k];
        const empty=v==='[]'||v===''||v===null||v===undefined;
        return empty&&v===w;
      });
      const keys=Object.keys(snapA).filter(k=>!skipped.includes(k));
      const bad=keys.filter(k=>snapA[k]!==snapB[k]);
      const gmOk=gm0!==null&&gm0===gm1;
      ev.push('实际参与比较='+keys.join(',')+(skipped.length?' 跳过(双侧空)='+skipped.join(','):'')+' gm='+gm0+'→'+gm1+' 一致='+gmOk);
      const ok=bad.length===0&&gmOk&&keys.length>=2;
      return {pass:ok,evidence:ev,note:ok?('断线重连后 '+keys.length+' 项非空快照逐字段一致（gm 独立取自 S2C_3）'):'缺口：'+[...bad.map(k=>k+' 不一致'),!gmOk&&'gm 不一致或缺失',keys.length<2&&'可比较字段不足 2 项'].filter(Boolean).join(',')};
    } finally{ try{api2.close();}catch{} }
  },
};

export const items=[item14,item34a,item34b,item53];
