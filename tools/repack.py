#!/usr/bin/env python3
"""Repack the APK with a patched assets/assets/script/index.js.

Usage: repack.py <in.apk> <out.apk> [--ip 192.168.1.36:9100] [--cdn URL] [--res-cdn URL]

Config data and runtime assets live on two different hosts, so the downloader's
two base URLs are patched separately (--cdn = config, --res-cdn = assets).

Patch: inside PlatformManager.initNative(), force local-test mode and pin the
game server address, so the native client skips SDK login + server list and
dials our own server directly.
"""
import sys, zipfile, shutil, os

TARGET = "assets/assets/script/index.js"
ANCHOR = b"static initNative(){"
MARK = b'console.log("[PATCH] localtest->",v.ip),'
# NativeLogin.onLoad(): skip SDK init/login entirely and jump to the loginTest scene
SDK_ANCHOR = b"C.init()&&this.initView()"
SDK_REPL = b"this.initView(),_.enterScene(p.loginTest)"
# LoginTest.onLoad(): auto-fill the account and enter the game without UI input
LT_ANCHOR = b"onLoad(){S.initNative(),f.init(),"
# SocketManager.onMessage(): wrap the dispatch so handler exceptions print a stack
DISPATCH_ANCHOR = b"l._dealFunCallBack&&l._dealFunCallBack.call(l._dealFunThis,c,i,a,u,n)"
DISPATCH_REPL = (
    b'(function(){var _f=l._dealFunCallBack;try{_f&&_f.call(l._dealFunThis,c,i,a,u,n)}'
    b'catch(err){console.error("[PAT]dispatch",c,"code",a,err&&err.message),'
    b'(err&&err.stack)&&console.error("[PAT]stack",err.stack)}})()'
)
LT_REPL = (
    b'onLoad(){S.initNative(),f.init(),setTimeout(()=>{'
    b'this.txtAccount.string=this.txtAccount.string||"' + b"test1" + b'",'
    b'console.log("[PATCH] auto-enter",this.txtAccount.string),this.onEnterGame(null)},1200),'
)


# DownLoadManager.init(): split the config base from the resource base. The two
# live on different hosts (config on cdn.highgame.com.cn, assets on bsy2).
SPLIT_ANCHOR = (b'static init(){let t=o.getCdnUrl();this.configDownUrl=t+"remote_data/",'
                b'this.resDownUrl=t+"remote_res/"')


# GuideManager.showGuideView(): the newbie guide overlay swallows every touch.
# Off by default so automated play-throughs are possible; --guide keeps it.
GUIDE_ANCHOR = b"showGuideView(e,t=!0){const i=c.getData(v.GuideData2,e);"
# 补丁 7：「新技能」横幅（NewSkillDlg）是全屏模态，弹出后吞掉所有点击（死亡面板/背包都点不动）。
# 这里是它唯一的弹出点：MainQuickCellUI.showNewSkill 里 tabIndex==2 分支。改成弹完 0.6s 自动关，
# 既保留 NEWSKILL_ANI 的装填动画与 skillQuickMap 落盘，又不让它一直挡着 UI。
# 补丁 8：CangManager.sortCardjItem 对「收藏册里每一行」都做 Cardsj.get(id).status，
# 服务端没有收藏进度时必然 undefined.status。默认值兜底，避免每次进游戏刷一串 TypeError。
# 补丁 9：MaoXianManger.isRedPoint 对 maoxianInfo 里缺失的条目直接取 .status。
# 服务端还没做「冒险/征战」进度，缺项时给默认值，避免每次进图刷 TypeError。
MAOXIAN_ANCHOR = (b"isRedPoint(t){return t.some((t=>2===t.status))}")
MAOXIAN_REPL = (b"isRedPoint(t){return t.some((t=>2===(null==t?void 0:t.status)))}")
CARDSJ_ANCHOR = (b"const a=l.playerData.Cardsj.get(t.id),s=l.playerData.Cardsj.get(e.id);")
CARDSJ_REPL = (b"const a=l.playerData.Cardsj.get(t.id)||{status:0},"
               b"s=l.playerData.Cardsj.get(e.id)||{status:0};")
# 补丁 10-12（2026-11-22 真机取证）：幻化面板对「配置里 place/tempIds 为空的整件幻化行」
# 直接读 .length —— HuanhuaManager._init 在进游戏的红点刷新里就会跑到，
# 抛 TypeError: Cannot read properties of null (reading 'length')，dispatch 696 跟着报一次。
# 三处补 null 兜底，配置侧不动。
PLACE_ANCHOR = b"for(let t=0,e=a.place.length;t<e;t++){let e=this.showDataMap"
PLACE_REPL = b"for(let t=0,e=(a.place||[]).length;t<e;t++){let e=this.showDataMap"
HUANPLACE_ANCHOR = b"if(a.state==y.CanUnlock)for(let t=0,e=n.place.length;t<e;t++){"
HUANPLACE_REPL = b"if(a.state==y.CanUnlock)for(let t=0,e=(n.place||[]).length;t<e;t++){"
HUANTEMP_ANCHOR = b"else for(let t=0,e=n.tempIds.length;t<e;t++)this.lockHuanItemId"
HUANTEMP_REPL = b"else for(let t=0,e=(n.tempIds||[]).length;t<e;t++)this.lockHuanItemId"

NEWSKILL_ANCHOR = (b"this.waitNewSkill=!1,this.newSkillsId.length>0&&"
                   b"I.instance.showDlg(D.NewSkillDlg,this.newSkillsId)")
NEWSKILL_REPL = (b"this.waitNewSkill=!1,this.newSkillsId.length>0&&"
                 b"(I.instance.showDlg(D.NewSkillDlg,this.newSkillsId),"
                 b"setTimeout(function(){try{I.instance.closeDlg(D.NewSkillDlg)}catch(e){}},600))")

# 调试用（默认关闭）：把 setMount 的入参打出来
ATTR_ANCHOR = b"initMainData(e){const t=_.playerData.netData;"
ATTR_REPL = (b'initMainData(e){console.log("[PATCH] initMainData n=",e.attrs?e.attrs.length:-1,'
             b'JSON.stringify((e.attrs||[]).filter(function(a){return a.key==20054}))),'
             b'const t=_.playerData.netData;')
# 调试用（DBG_ATK=1）：把「玩家不出手」的每一道门禁打出来（每 1.5s 一行）
ATK_ANCHOR = b"checkUseBaseAttack(t=!1){const e=f.playerData,a=f.player;if(a.isMoving())return;"
ATK_REPL = (b'checkUseBaseAttack(t=!1){const e=f.playerData,a=f.player;try{'
            b'if(!globalThis.__atkdbg||Date.now()-globalThis.__atkdbg>1500){globalThis.__atkdbg=Date.now();'
            b'const _t=A.instance.getThing(e.targetId);'
            b'console.log("[ATKDBG] mov="+a.isMoving()+" voc="+e.vocation+" act="+a.actionType'
            b'+" tid="+e.targetId+" have="+(_t?1:0)+" ing="+a.IsSkillIng'
            b'+" pre="+L.getInstance().PreUseSkill+" nxt="+this.nextBaseAtkTime'
            b'+" now="+P.clientRealTime+" dis="+e.getNetValue(p.net_skill_dis));}}catch(_e){'
            b'console.log("[ATKDBG] err "+_e)}if(a.isMoving())return;')
# 调试用（DBG_ATK=1）：SkillControl.useSkill 的六道门禁逐个求值打印
USESK_ANCHOR = b"useSkill(e=0,l=!1,i=!1,n=!1){let a=U.playerData,s=H.instance.getThing(a.targetId);"
USESK_REPL = (b'useSkill(e=0,l=!1,i=!1,n=!1){let a=U.playerData,s=H.instance.getThing(a.targetId);'
              b'try{const _e0=(e||oe.getInstance().defaultSkillId),_sk=K.getSkill(_e0),_m=_sk&&_sk.model;'
              b'if(_m){console.log("[ATKSK] id="+_e0+" dist="+_m.distance+" scope="+_m.mainAttrScope'
              b'+" needT="+_m.needTarget+" exp="+_m.expend+" cd="+_m.cd'
              b'+" canRel="+oe.checkCanRelease(_e0,s)+" cdOK="+oe.checkCd(_e0)'
              b'+" expOK="+oe.checkExpend(_e0)+" tgtOK="+(s?t(s,!0):"noth")'
              b'+" posOK="+(s?oe.checkPosCanAttack(s.getLogicPos().x,s.getLogicPos().y,s.node.position,_m.distance):"-"));}'
              b'else console.log("[ATKSK] no-skill "+_e0);}catch(_er){console.log("[ATKSK] err "+_er)}')
# 调试用（DBG_ACT=1）：查「站桩掉血无动作」——动作链路五个关键点各打一行。
# A1 useSkillResp 入口（看 startSing/source/castingTime 到底收到什么）
SKR_ANCHOR = b"useSkillResp(e,t=!1){let l=U.playerData,i=e.id==l.id&&!t"
SKR_REPL = (b'useSkillResp(e,t=!1){try{console.log("[SKR] id="+e.id+" sk="+e.skillId+" src="+e.source'
             b'+" sing="+e.startSing+" ct="+e.castingTime+" tgt="+e.targetId+" dir="+e.dir'
             b'+" acts="+(e.actors?e.actors.length:-1))}catch(_a){}'
             b'let l=U.playerData,i=e.id==l.id&&!t')
# A2 playSkillAction 两道门禁（canSkill/canAttack）与动作名
PSA_ANCHOR = b"if(!e.canSkill()||!e.canAttack())return;let n=t.action;if(!n)return;let a=!1;"
PSA_REPL = (b'if(!e.canSkill()||!e.canAttack()){try{console.log("[PSA] blocked id="+e.id'
            b'+" canS="+e.canSkill()+" canA="+e.canAttack())}catch(_b2){}}'
            b'if(!e.canSkill()||!e.canAttack())return;let n=t.action;if(!n)return;'
            b'try{console.log("[PSA] id="+e.id+" type="+e.type+" act="+n+" ing="+e.IsSkillIng)}catch(_b3){}'
            b'let a=!1;')
# A3 doMulAction 入口：status==EndSing/Interrupted 直接 return（客户端只认 -1=Normal）
DMA_ANCHOR = b"doMulAction(t,e,i,s,o){let n=this.getAttValue(E.net_skill_status);if(n==S.EndSing||n==S.Interrupted)return;"
DMA_REPL = (b'doMulAction(t,e,i,s,o){try{console.log("[DMA] id="+this.id+" type="+this.type'
            b'+" status="+this.getAttValue(E.net_skill_status)+" acts="+JSON.stringify(t))}catch(_d){}'
            b'let n=this.getAttValue(E.net_skill_status);if(n==S.EndSing||n==S.Interrupted)return;')
# A4 世界精灵 playAni：动作名在骨骼里是否存在（缺动画=画面上什么都不动）
SPN_ANCHOR = b"playAni(t,i=null,s){var e;if(this.loopCurCount=0,!this.spine||!this.spine.skeletonData||!this.skinName||"
SPN_REPL = (b'playAni(t,i=null,s){try{'
            b'var _sk2=this.spine&&(this.spine._skeleton||this.spine.skeleton);'
            b'var _isP=String(this.resId||"").indexOf("player/")===0||String(this.resId||"").indexOf("PFID0007")>=0;'
            b'globalThis.__spnd=globalThis.__spnd||{};var _k=_isP?("P:"+String(this.resId||"").slice(0,24)):(String(this.resId||"").indexOf("monster/")===0?"M":"X");'
            b'if(_isP&&_sk2&&(!globalThis.__spnt||Date.now()-globalThis.__spnt>3000)){globalThis.__spnt=Date.now();'
            b'var _sp=this.spine,_bs=null;try{_sk2.slots.forEach(function(s){if(s.data.name==="body")_bs=s})}catch(_q1){}'
            b'var _ks=Object.keys(_sp).filter(function(k){return /render|assembl|mesh|batch|cull/i.test(k)});'
            b'console.log("[SPNP] op="+(_sp.node._uiProps?_sp.node._uiProps.opacity:"-")+" ca="+(_sp.color?_sp.color.a:"-")'
            b'+" en="+_sp.enabled+" act="+_sp.node.active+" bs="+(_bs?((_bs.attachment?_bs.attachment.name:"none")+":a"+_bs.color.a):"noslot")'
            b'+" natt="+(Array.prototype.filter.call(_sk2.slots||[],function(s){return !!s.attachment}).length)'
            b'+" keys="+_ks.map(function(k){return k+":"+(typeof _sp[k])}).join(","));'
            b'var _rd0=_sp._renderData;'
            b'console.log("[SPNV] rdkeys="+(_rd0?Object.keys(_rd0).join(","):"-")'
            b'+" vd="+(_rd0&&_rd0._vData?Object.keys(_rd0._vData).join(","):"-")'
            b'+" vlen="+(_rd0&&_rd0._vData&&_rd0._vData.float32View?_rd0._vData.float32View.length:-1)'
            b'+" f="+(_rd0&&_rd0._vData&&_rd0._vData.float32View?Array.prototype.slice.call(_rd0._vData.float32View,0,16).map(function(x){return Math.round(x*10)/10}).join(","):"-")'
            b'+" vc="+(_rd0?_rd0._vCount:"-")+" ic="+(_rd0?_rd0._iCount:"-")+" rf="+_sp._renderFlag+" rdf="+_sp._renderDataFlag)}'
            b'if(_sk2&&_k!=="X"&&!globalThis.__spnd[_k]){globalThis.__spnd[_k]=1;'
            b'var _n=this.spine.node,_out=[],_p=_n,_d=0;'
            b'while(_p&&_d<10){var _op="-";try{_op=(_p._uiProps&&_p._uiProps.opacity!==undefined)?_p._uiProps.opacity:"-"}catch(_e1){}'
            b'_out.push(_p.name+"{si="+_p.getSiblingIndex()+" lay="+_p.layer+" op="+_op+" act="+_p.active+","+_p.activeInHierarchy+" sc="+_p.scale.x+","+_p.scale.y'
            b'+" pos="+Math.round(_p.position.x)+","+Math.round(_p.position.y)'
            b'+" w="+Math.round(_p.worldPosition.x)+","+Math.round(_p.worldPosition.y)+"}");'
            b'_p=_p.parent;_d++}'
            b'var _ms=null,_mp=_n;while(_mp){if(_mp.name==="MainScene"){_ms=_mp;break}_mp=_mp.parent}'
            b'var _mc=_ms?_ms.children.map(function(c){return c.name+"#"+c.getSiblingIndex()}).slice(0,30).join("|"):"-";'
            b'var _tn=this.spine.node.parent;'
            b'var _sib=_tn?_tn.children.map(function(c){var _sf="";(c.components||[]).forEach(function(x){try{if(x.spriteFrame)_sf="/SF:"+x.spriteFrame.name}catch(_q){}});return c.name+"["+((c.components||[]).map(function(x){return (x.constructor&&x.constructor.name)||"?"}).join("/"))+_sf+"]"}).join("|"):"-";'
            b'var _b=null,_sl=null;'
            b'try{_b=_sk2.bones&&_sk2.bones[0]}catch(_e2){}'
            b'try{_sl=_sk2.slots&&_sk2.slots[0]}catch(_e3){}'
            b'var _att=(_sl&&_sl.attachment)||null;'
            b'console.log("[SPND] "+_k+" res="+this.resId+" act="+this.action+" type="+this.type+" id="+this.id'
            b'+" skxy="+_sk2.x+","+_sk2.y+" b0="+(_b?(_b.worldX+","+_b.worldY):"-")'
            b'+" s0="+(_sl?(_sl.data.name+"="+(_sl.attachment?_sl.attachment.name:"none")):"-")'
            b'+" bn="+(_sk2.bones?_sk2.bones.length:"-")+" t="+Math.round((_sk2.time||0)*100)/100+" sks="+_sk2.scaleX+","+_sk2.scaleY+" b1="+(_sk2.bones&&_sk2.bones[1]?(Math.round(_sk2.bones[1].worldX*10)/10+","+Math.round(_sk2.bones[1].worldY*10)/10):"-")+" b2="+(_sk2.bones&&_sk2.bones[2]?(Math.round(_sk2.bones[2].worldX*10)/10+","+Math.round(_sk2.bones[2].worldY*10)/10):"-")+" b5="+(_sk2.bones&&_sk2.bones[5]?(Math.round(_sk2.bones[5].worldX*10)/10+","+Math.round(_sk2.bones[5].worldY*10)/10):"-")+" tex="+((this.spine.skeletonData&&this.spine.skeletonData.textures)?this.spine.skeletonData.textures.map(function(t){return t?("T"+Math.round(t.width)+"x"+Math.round(t.height)):"null"}).join(","):"-")+" sib="+_sib+" mc="+_mc+" a0wh="+(_att?_att.width+"x"+_att.height:"-")'
            b'+" slots="+((_sk2.slots||[]).map(function(s){var a=s.attachment;return s.data.name+":"+(a?a.name+"@"+Math.round(a.width)+"x"+Math.round(a.height):"none")+":a"+s.color.a}).join(","))+" chain="+_out.join(" <- "))}}catch(_nn){}'
            b';(function(_c){try{var _s=_c&&_c.spine;if(!_s)return;var _n=_s.node;var _pi=_n._uiProps||{};var _ut=_pi.uiTransformComp;var _m=_s.customMaterial||null;var _sk=_s._skeleton||null;var _col=(_sk&&_sk.color)?[_sk.color.r,_sk.color.g,_sk.color.b,_sk.color.a]:null;if(!(_n.parent&&_n.parent.parent&&_n.parent.parent.name==="ThingNode"))return;var _k2=String(_c.resId||"");var _tag=_k2.indexOf("player/")===0?"P":(_k2.indexOf("monster/")===0?"M":"X");globalThis.__spnc=globalThis.__spnc||{};var _tk=_tag+":"+_k2;if(globalThis.__spnc[_tk])return;globalThis.__spnc[_tk]=1;console.log("[SPNC] "+_tag+" res="+_k2+" useTint="+_s.useTint+" mat="+(_m?_m.name:"-")+" ut="+(_ut?(_ut.width+"x"+_ut.height):"-")+" wp="+Math.round(_n.worldPosition.x)+","+Math.round(_n.worldPosition.y)+" sc="+_n.scale.x+","+_n.scale.y+" ang="+Math.round(_n.angle)+" lay="+_n.layer+" aih="+_n.activeInHierarchy+" ein="+_s.enabledInHierarchy+" ca="+(_s.color?_s.color.a:"-")+" skcol="+(_col?_col.join(","):"-")+" prem="+_s.premultipliedAlpha+" comps="+((_n.components||[]).map(function(x){return (x.constructor&&x.constructor.name)||"?"}).join("/"))+" n="+_n.name+" pn="+(_n.parent?_n.parent.name:"-")+" act="+_c.action+" sk="+(_sk?_sk.animation:"-"))}catch(_zz){}})(this);'
            b'try{if(!(this.spine&&this.spine.skeletonData&&this.skinName)'
            b'||(this.loadEvent&&this.loadEvent.isAlive))console.log("[SPNskipped] name="+t'
            b'+" spine="+(this.spine?1:0)+" data="+(this.spine&&this.spine.skeletonData?1:0)'
            b'+" skin="+this.skinName+" loading="+(this.loadEvent&&this.loadEvent.isAlive?1:0)'
            b'+" res="+this.resId+" n="+this.node.name+" p="+(this.node.parent?this.node.parent.name:"-"))}catch(_c4){}'
            b'var e;if(this.loopCurCount=0,!this.spine||!this.spine.skeletonData||!this.skinName||')
# setAnimation 返回 falsy = 骨骼里没有这个名字的动画（画面上什么都放不出来）
SPN2_ANCHOR = b"this.spine.setAnimation(this.trackIndex,this.action,this.isLoop)||s&&s()"
SPN2_REPL = (b'(function(_r){var _x="";'
             b'try{var _sd=this.spine.skeletonData,_a=_sd&&_sd.skeletonJson&&_sd.skeletonJson.animations;'
             b'_x=_a?(Array.isArray(_a)?_a.map(function(q){return q&&q.name}).join("|"):Object.keys(_a).join("|")):"none"}catch(_z){_x="err"}'
             b'console.log("[SPN] name="+this.action+" ok="+(_r?1:0)+" skin="+this.skinName'
             b'+( _r?"":" anims="+_x+" res="+this.resId))'
             b'}).call(this,this.spine.setAnimation(this.trackIndex,this.action,this.isLoop))||s&&s()')
# A5 Thing.notifyUseSkill 基类：THING_SELF 且 IsSkillIng 时整包丢掉
NUS_ANCHOR = b"notifyUseSkill(t,e,i,s,o=!1){if(!this.isArena&&this.type==U.THING_SELF&&this.IsSkillIng)return;"
NUS_REPL = (b'notifyUseSkill(t,e,i,s,o=!1){try{console.log("[NUS] id="+this.id+" type="+this.type'
            b'+" ing="+this.IsSkillIng+" act="+t)}catch(_c5){}'
            b'if(!this.isArena&&this.type==U.THING_SELF&&this.IsSkillIng)return;')

MOUNT_ANCHOR = b"setMount(e,i){if(e){this.bodyNode.setPosition(-100,0);"
MOUNT_REPL = b'setMount(e,i){console.log("[PATCH] setMount",e);if(e){this.bodyNode.setPosition(-100,0);'


def patch_js(data: bytes, ip: str, cdn: str, res_cdn: str, guide: bool = False) -> bytes:
    if data.count(ANCHOR) != 1:
        raise SystemExit(f"initNative anchor count = {data.count(ANCHOR)} (expected 1)")
    inject = (
        ANCHOR
        + b'v._isLocalTest=!0,v.isMobileGame=!0,v.ip="' + ip.encode() + b'",'
        + b'v.cdnUrl="' + cdn.encode() + b'",'
        + MARK
    )
    out = data.replace(ANCHOR, inject, 1)
    if out.count(SDK_ANCHOR) != 1:
        raise SystemExit(f"NativeLogin anchor count = {out.count(SDK_ANCHOR)} (expected 1)")
    out = out.replace(SDK_ANCHOR, SDK_REPL, 1)
    if out.count(LT_ANCHOR) != 1:
        raise SystemExit(f"LoginTest anchor count = {out.count(LT_ANCHOR)} (expected 1)")
    out = out.replace(LT_ANCHOR, LT_REPL, 1)
    if out.count(DISPATCH_ANCHOR) != 1:
        raise SystemExit(f"dispatch anchor count = {out.count(DISPATCH_ANCHOR)} (expected 1)")
    out = out.replace(DISPATCH_ANCHOR, DISPATCH_REPL, 1)
    if out.count(MAOXIAN_ANCHOR) != 1:
        raise SystemExit(f"maoxian anchor count = {out.count(MAOXIAN_ANCHOR)} (expected 1)")
    out = out.replace(MAOXIAN_ANCHOR, MAOXIAN_REPL, 1)
    if out.count(CARDSJ_ANCHOR) != 1:
        raise SystemExit(f"cardsj anchor count = {out.count(CARDSJ_ANCHOR)} (expected 1)")
    out = out.replace(CARDSJ_ANCHOR, CARDSJ_REPL, 1)
    for anchor, repl, name in (
        (PLACE_ANCHOR, PLACE_REPL, "huanhua-place-init"),
        (HUANPLACE_ANCHOR, HUANPLACE_REPL, "huanhua-place-info"),
        (HUANTEMP_ANCHOR, HUANTEMP_REPL, "huanhua-tempids"),
    ):
        if out.count(anchor) != 1:
            raise SystemExit(f"{name} anchor count = {out.count(anchor)} (expected 1)")
        out = out.replace(anchor, repl, 1)
    if out.count(NEWSKILL_ANCHOR) != 1:
        raise SystemExit(f"newskill anchor count = {out.count(NEWSKILL_ANCHOR)} (expected 1)")
    out = out.replace(NEWSKILL_ANCHOR, NEWSKILL_REPL, 1)
    if out.count(SPLIT_ANCHOR) != 1:
        raise SystemExit(f"split anchor count = {out.count(SPLIT_ANCHOR)} (expected 1)")
    split_repl = (b'static init(){let t=o.getCdnUrl(),_rb="' + res_cdn.encode() + b'";'
                  b'this.configDownUrl=t+"remote_data/",this.resDownUrl=_rb+"remote_res/"')
    out = out.replace(SPLIT_ANCHOR, split_repl, 1)
    if not guide:
        if out.count(GUIDE_ANCHOR) != 1:
            raise SystemExit(f"guide anchor count = {out.count(GUIDE_ANCHOR)} (expected 1)")
        out = out.replace(
            GUIDE_ANCHOR,
            b"showGuideView(e,t=!0){if(!globalThis.__HT_GUIDE)return;const i=c.getData(v.GuideData2,e);",
            1,
        )
    if os.environ.get("DBG_ATK"):
        if out.count(ATK_ANCHOR) != 1:
            raise SystemExit(f"atk anchor count = {out.count(ATK_ANCHOR)} (expected 1)")
        out = out.replace(ATK_ANCHOR, ATK_REPL, 1)
        if out.count(USESK_ANCHOR) != 1:
            raise SystemExit(f"useskill anchor count = {out.count(USESK_ANCHOR)} (expected 1)")
        out = out.replace(USESK_ANCHOR, USESK_REPL, 1)
    if os.environ.get("DBG_ACT"):
        for anchor, repl, name in (
            (SKR_ANCHOR, SKR_REPL, "act-skillresp"),
            (PSA_ANCHOR, PSA_REPL, "act-playskillaction"),
            (DMA_ANCHOR, DMA_REPL, "act-domulaction"),
            (SPN_ANCHOR, SPN_REPL, "act-spine-ani"),
            (SPN2_ANCHOR, SPN2_REPL, "act-spine-setanimation"),
            (NUS_ANCHOR, NUS_REPL, "act-notifyuseskill"),
        ):
            if out.count(anchor) != 1:
                raise SystemExit(f"{name} anchor count = {out.count(anchor)} (expected 1)")
            out = out.replace(anchor, repl, 1)
    if os.environ.get("DBG_MOUNT"):
        if out.count(MOUNT_ANCHOR) != 1:
            raise SystemExit(f"mount anchor count = {out.count(MOUNT_ANCHOR)} (expected 1)")
        out = out.replace(MOUNT_ANCHOR, MOUNT_REPL, 1)
        if out.count(ATTR_ANCHOR) != 1:
            raise SystemExit(f"attr anchor count = {out.count(ATTR_ANCHOR)} (expected 1)")
        out = out.replace(ATTR_ANCHOR, ATTR_REPL, 1)
    print(f"[repack] index.js {len(data)} -> {len(out)} bytes (+{len(out)-len(data)})")
    return out


def main():
    src, dst = sys.argv[1], sys.argv[2]
    ip = "192.168.1.36:9100"
    if "--ip" in sys.argv:
        ip = sys.argv[sys.argv.index("--ip") + 1]
    cdn = "https://cdn.highgame.com.cn/azeroth_res/"
    if "--cdn" in sys.argv:
        cdn = sys.argv[sys.argv.index("--cdn") + 1]
    res_cdn = "https://bsy2.highgame.com.cn/azeroth_res/"
    if "--res-cdn" in sys.argv:
        res_cdn = sys.argv[sys.argv.index("--res-cdn") + 1]
    guide = "--guide" in sys.argv

    tmp = dst + ".part"
    if os.path.exists(tmp):
        os.unlink(tmp)
    replaced = False
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(tmp, "w") as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == TARGET:
                data = patch_js(data, ip, cdn, res_cdn, guide)
                replaced = True
                # keep original compression settings
            zi = zipfile.ZipInfo(item.filename, date_time=item.date_time)
            zi.compress_type = item.compress_type
            zi.external_attr = item.external_attr
            zi.internal_attr = item.internal_attr
            zi.create_system = item.create_system
            zout.writestr(zi, data)
    if not replaced:
        raise SystemExit(f"{TARGET} not found in {src}")
    shutil.move(tmp, dst)
    print(f"[repack] wrote {dst} ({os.path.getsize(dst)} bytes)")


if __name__ == "__main__":
    main()
