# Batch 16C: 登录界面补丁 —— 在官方 loginTest 场景上就地拼「注册 + 密码登录」。
#
# 为什么改 JS 而不是改场景资源：
#   loginTest 场景（backups/official-full-20261123/files/update_res/assets/resources/import/05/
#   050a687e4.json）本来就有整套现成控件：txtAccount / txtPar 两个 cc.EditBox（240x40，
#   y=-447.89 / -399.22）、btnLogin（cc.Button 100x40 + ClickEvent -> LogInTest.onEnterGame，
#   y=-505.88）、lbError（cc.Label 87.8x50.4，y=-173.76）。改 import JSON 要同步改资源索引，
#   错一处就黑屏且 CI 抓不到；运行期克隆既有节点只依赖引擎公开 API。
#
# ==== 16A 为什么在真机上「只看到一个框 + 一个按钮」（16C 实测根因，全部有引擎源码依据）====
#
# ① 坐标被 Widget 弹回原位（两个按钮重叠成「注册」、密码框压在账号框上）
#    cc.js: Widget.onEnable(){...r._widgetManager.add(this)...} —— 节点一激活就登记进 widget 管理器，
#    管理器在**下一帧**按 _left/_bottom/_horizontalCenter 重新对齐，把 onLoad 里 setPosition 设的坐标
#    整块覆盖。loginTest 的 txtAccount/txtPar/btnLogin/lbError 都挂着 cc.Widget，于是：克隆出来的
#    密码框被对齐回 txtAccount 的位置（完全重合，后挂的兄弟在上面 ⇒ "只看到一个框"），
#    btnRegister 被对齐回 btnLogin 的位置（完全重合 ⇒ "只看到注册，没有登录"）。
#    真机证据（16C logcat）：onLoad 里设的是 acc=(0,-448.7) btn=(-56,-562.7)，
#    下一帧 after1f 变成 acc=(12.8,-447.6) btn=(0,-505.5) —— 全部弹回场景设计位。
#    修法：对我们移动/克隆的节点先摘掉 Widget/Layout（按 duck-typing，不认被压缩的类名），再设坐标。
#
# ② 占位文字取错了节点（占位显示成 i18n 键 UIFANYI000005）
#    cc.js: _updatePlaceholderLabel(){let t=this._placeholderLabel; if(!t){...getChildByName("PLACEHOLDER_LABEL")...}}
#    —— 只有「场景没给 EditBox 指定占位 Label」时引擎才建 "PLACEHOLDER_LABEL" 子节点；loginTest 已显式
#    赋了 _placeholderLabel，子节点名字不是这个，所以 16A 的 getChildByName("PLACEHOLDER_LABEL") 恒为
#    null：既没摘 i18n 组件、也没写文案。而 LabelCustomComp.__preload 会用 _textKey 调 I18nMgr.getText()
#    覆盖 Label.string，该键在表里缺 ⇒ 直接把键名当文案显示。
#    修法：一律走 editBox.placeholderLabel（引擎公开 getter），先摘 LabelCustomComp 再写文案。
#
# ③ 这个引擎是 cocos-js（3.x 内核 + 2.x 风格 API），globalThis.cc 上**没有** EditBox / UITransform /
#    Label / Button / color（16C logcat 实测 getComponent(cc.UITransform) 全 undefined）。所以本补丁
#    不查 cc 类名，改用：节点自身的组件实例（this.txtAccount.constructor）、node._uiProps.uiTransformComp、
#    以及按「有 string + overflow」认 Label、按「有 updateAlignment/updateLayout」认 Widget/Layout。
#
# ④ 开发服列表：服务器地址已由 Patch G 写死在包里，列表只是噪音，整块隐藏。
#
# 服务端接口：POST /api/account/register 与 /api/account/login（server/src/core/accountapi.ts）。
import json

ANCHOR_ONLOAD = 'onLoad(){I.init(),this.btnLogin=this.node.getChildByName("btnLogin").getComponent(o),this.lbError.node.active=!1;'

# onEnterGame 的方法头（整包唯一）：改名成 __htEnterOriginal，新 onEnterGame 只做「先校验再进」。
ANCHOR_ENTER_HEAD = 'onEnterGame(t){if(!this.txtAccount.string)'

# 方法注入锚点（整包唯一）：showError 之前插入 __ht* 一族（类体内方法无需分隔符）。
ANCHOR_METHOD_TAIL = 'showError(t){this.lbError.node.active=!0,this.lbError.string=t,'

# Patch K 的自动选角（build-apk-1b.py 打上去的），这里要还原成官方选角页。
ANCHOR_ROLE_AUTO = 'enterRoleDlg(){if(l.selectedRoleList.length>0){l.selectedRoleId=l.selectedRoleList[0].id,this.login()}else n.instance.showDlg(c.CreateRolesDlg)}'
ANCHOR_ROLE_OFFICIAL = 'enterRoleDlg(){l.selectedRoleList.length>0?n.instance.showDlg(c.HomeEnterDlg):n.instance.showDlg(c.CreateRolesDlg)}'


def _s(x):
    return json.dumps(x, ensure_ascii=False)


def build_methods(api_base):
    """__ht* 一族：建 UI、请求服务端、错误提示、进场景。"""
    api = _s(api_base)
    return [
        # -- 建 UI ---------------------------------------------------------
        '__htBuildLogin(){',
        'const C=globalThis.cc||{},L=m=>console.log("[HTLOGIN] "+m);',
        'this.__htApi=' + api + ';',
        'if(!C.instantiate||!C.Node){L("skip ui: cc missing");return}',
        'const accN=this.txtAccount&&this.txtAccount.node,btnN=this.btnLogin&&this.btnLogin.node;',
        'if(!accN||!btnN){L("skip ui: node missing");return}',
        # 引擎能力自查（真机证据：这个 cocos-js 内核上 cc.EditBox / cc.UITransform 不存在，cc.Widget 存在）
        'L("cc "+["Node","EditBox","Label","Widget","Layout","UITransform","Button","Component","instantiate"].map(k=>k+"="+(typeof C[k])).join(","));',
        # 服务器地址写死在包里（Patch G），玩家不选服；txtPar 只留作登录票据载体
        'if(this.svrList&&this.svrList.node)this.svrList.node.active=!1;',
        'if(this.txtPar&&this.txtPar.node)this.txtPar.node.active=!1;',
        'const ay=accN.position.y;',
        # 摘 Widget/Layout：Widget.onEnable 会把自己登记进 _widgetManager，下一帧按 _left/_bottom
        # 重新对齐 —— 会把 onLoad 里 setPosition 设的坐标整块弹回场景设计位（16A 两按钮重叠的根因）。
        'const drop=n=>{if(!n||!n.isValid)return 0;let k=0;const kill=c=>{try{c.enabled=!1}catch(e){}n.removeComponent(c);k++};',
        'if(C.Widget){const a=n.getComponents(C.Widget)||[];for(let i=0;i<a.length;i++)kill(a[i])}',
        'if(C.Layout){const a=n.getComponents(C.Layout)||[];for(let i=0;i<a.length;i++)kill(a[i])}',
        'return k};',
        # 摘 i18n（LabelCustomComp 有 textKey 属性），否则它会在节点激活时把文案改回键名
        'const noI18n=n=>{if(!n||!n.isValid)return 0;const a=(n._components||[]).slice();let k=0;for(let i=0;i<a.length;i++){const c=a[i];if(c&&typeof c.textKey==="string"&&c._textKey!==void 0){n.removeComponent(c);k++}}return k};',
        'const labelOf=n=>{if(!n)return null;const a=(n&&n._components)||[];for(let i=0;i<a.length;i++){const c=a[i];if(c&&typeof c.string==="string"&&c.overflow!==void 0)return c}return null};',
        'const phOf=eb=>{if(!eb)return null;const l=eb.placeholderLabel||eb._placeholderLabel;return l&&l.node&&l.node.isValid?l:null};',
        'const uiT=n=>n&&n._uiProps&&n._uiProps.uiTransformComp;',
        'const setSize=(n,w,h)=>{const u=uiT(n);if(u)u.setContentSize(w,h===void 0?u.height:h)};',
        'const setPh=(eb,t,w)=>{const l=phOf(eb);if(!l)return "no-ph";noI18n(l.node);l.string=t;if(l.node)l.node.active=!0;if(eb._updateLabels)eb._updateLabels();const OV=l.constructor&&l.constructor.Overflow;if(OV&&OV.SHRINK!==void 0){l.overflow=OV.SHRINK;l.enableWrapText=!1}if(w)setSize(l.node,w);return l.string};',
        'const EB=this.txtAccount.constructor;',
        # 密码框：克隆账号框（同输入行为），inputFlag=PASSWORD 由引擎 _updateLabelStringStyle 掩成 ●
        'const pwN=C.instantiate(accN);pwN.name="txtPassword";drop(pwN);pwN.parent=accN.parent;',
        'const pw=pwN.getComponent(EB);',
        'if(pw){pw.string="";pw.maxLength=32;const F=EB.InputFlag||{};pw.inputFlag=F.PASSWORD===void 0?0:F.PASSWORD}',
        'this.txtPassword=pw;',
        # 登录 / 注册 并排（原按钮居中 y=-505.88，各 100 宽）
        'const regN=C.instantiate(btnN);regN.name="btnRegister";drop(regN);regN.parent=btnN.parent;',
        'const setLab=(n,t)=>{const c=n.getChildByName("Label")||n.getChildByName("label");const l=labelOf(c);if(l)l.string=t};',
        'setLab(btnN,"登录");',
        'setLab(regN,"注册");',
        'const rb=regN.getComponent(this.btnLogin.constructor);if(rb)rb.clickEvents=[];',
        'regN.on((C.Node.EventType&&C.Node.EventType.TOUCH_END)||"touch-end",()=>this.__htRegister(),this);',
        'this.btnRegister=regN;',
        # Batch 20K：「记住密码」勾选（克隆登录按钮，默认勾上；方框文字用 ASCII，避免字体缺字形）
        'const remN=C.instantiate(btnN);remN.name="btnRemember";drop(remN);remN.parent=btnN.parent;',
        'const rb2=remN.getComponent(this.btnLogin.constructor);if(rb2)rb2.clickEvents=[];',
        'setLab(remN,"[x] 记住密码");',
        'const remLb=labelOf(remN.getChildByName("Label")||remN.getChildByName("label"));',
        'if(remLb){const OV=remLb.constructor&&remLb.constructor.Overflow;if(OV&&OV.SHRINK!==void 0){remLb.overflow=OV.SHRINK;remLb.enableWrapText=!1}}',
        'setSize(remN,300,44);',
        'remN.on((C.Node.EventType&&C.Node.EventType.TOUCH_END)||"touch-end",()=>this.__htToggleRemember(),this);',
        'this.btnRemember=remN;',
        'const W=420,par=accN.parent;',
        # 隐藏「账号：」静态标签（表单改成居中 420 宽，不然新宽度会压住它）
        'if(par){const ch=par.children.slice();for(let i=0;i<ch.length;i++){const c=ch[i];if(c===accN||c===btnN||c===pwN||c===regN)continue;const lb=labelOf(c);if(lb&&String(lb.string).indexOf("账号")>=0)c.active=!1}}',
        'L("drop acc="+drop(accN)+" btn="+drop(btnN)+" pw="+drop(pwN)+" reg="+drop(regN));',
        # 「账号：」是 txtAccount 节点**内部**的子 Label（不是场景根的兄弟节点），420 宽后会压在占位文字上，
        # 克隆出来的密码框也带了一份 ⇒ 两框里都多出一段「账号：」。按文案认出来整块隐藏。
        'const hideInner=(n,keep)=>{if(!n)return 0;let k=0;const ch=n.children.slice();for(let i=0;i<ch.length;i++){const c=ch[i];if(c===keep)continue;const lb=labelOf(c);if(lb&&String(lb.string).indexOf("账号")>=0){c.active=!1;k++}}return k};',
        'L("accInner="+(accN.children||[]).map(c=>c.name+"="+((labelOf(c)||{}).string||"")).join("|"));',
        'const phAccN=(phOf(this.txtAccount)||{}).node,phPwN=(phOf(pw)||{}).node;',
        'L("hideInner acc="+hideInner(accN,phAccN)+" pw="+hideInner(pwN,phPwN));',
        'this.__htUI={accN:accN,pwN:pwN,btnN:btnN,regN:regN,remN:remN,remLb:remLb,ay:ay,W:W};',
        'setPh(pw,"密码 6-32 位",W);',
        'setPh(this.txtAccount,"账号 3-16 位字母数字",W);',
        'if(this.txtAccount)this.txtAccount.maxLength=16;',
        'this.__htPaintRemember();',
        'this.__htLayout(0);',
        # 第二遍：万一还有组件在下一帧抢坐标，这一遍把位置重新压回来（幂等，只跑一次）；
        # 同时在下一次（官服 onLoad 最后写 txtAccount 之后）把本地存的密码填回输入框
        'this.scheduleOnce(()=>{this.__htLayout(1);this.__htRestorePw()},0);',
        '}',
        # -- 布局（幂等，可重复调用）--
        '__htLayout(pass){',
        'const C=globalThis.cc||{},U=this.__htUI,L=m=>console.log("[HTLOGIN] "+m);',
        'if(!U)return;',
        'const uiT=n=>n&&n._uiProps&&n._uiProps.uiTransformComp;',
        'const setSize=(n,w,h)=>{const u=uiT(n);if(u)u.setContentSize(w,h===void 0?u.height:h)};',
        'setSize(U.accN,U.W);setSize(U.pwN,U.W);',
        'U.accN.setPosition(0,U.ay,0);',
        'U.pwN.setPosition(0,U.ay-56,0);',
        'U.btnN.setPosition(-56,U.ay-114,0);',
        'U.regN.setPosition(56,U.ay-114,0);',
        'if(U.remN)U.remN.setPosition(0,U.ay-160,0);',
        # 红字错误提示：按钮下面，加宽防截断
        # Batch 20K：有了「记住密码」这一行，错误行改到账号框上方（原位置会被挤出屏幕）
        'if(this.lbError&&this.lbError.node){const en=this.lbError.node;en.setPosition(0,U.ay+60,0);setSize(en,700,60);const OV=this.lbError.constructor&&this.lbError.constructor.Overflow;if(OV&&OV.SHRINK!==void 0)this.lbError.overflow=OV.SHRINK;const Cc=en.color&&en.color.constructor;if(Cc)en.color=new Cc(255,64,64,255);en.active=!1}',
        'const f=n=>n.position.x.toFixed(1)+","+n.position.y.toFixed(1);',
        'L("layout#"+pass+" acc="+f(U.accN)+" pw="+f(U.pwN)+" btn="+f(U.btnN)+" reg="+f(U.regN)+" rem="+(U.remN?f(U.remN):"-")+" err="+(this.lbError&&this.lbError.node?f(this.lbError.node):"-"));',
        'const par=U.accN.parent;',
        'if(par){const pu=uiT(par);L("parent="+par.name+" size="+(pu?pu.width+"x"+pu.height:"-")+" children="+par.children.length);if(pass===0){const ch=par.children.slice();for(let i=0;i<ch.length;i++){const n=ch[i],u=uiT(n);L(" child "+n.name+" act="+n.active+" pos="+n.position.x.toFixed(1)+","+n.position.y.toFixed(1)+" size="+(u?u.width+"x"+u.height:"-")+" ncomp="+(n._components||[]).length)}}}',
        'if(pass===0){const ph=U.pwN&&this.txtPassword&&(this.txtPassword.placeholderLabel||this.txtPassword._placeholderLabel);L("phAcc="+((this.txtAccount&&(this.txtAccount.placeholderLabel||this.txtAccount._placeholderLabel)||{}).string)+" phPw="+((ph||{}).string)+" svrList="+(this.svrList&&this.svrList.node?this.svrList.node.active:"-"))}',
        '}',
        # -- 错误提示：复用 lbError，8 秒自动消失（官方 showError 是 3 秒，锁定原因要看清） --
        '__htError(m){',
        'if(!this.lbError){console.log("[HTLOGIN] "+m);return}',
        'this.lbError.node.active=!0;this.lbError.string=m;',
        'if(this.__htErrTimer)clearTimeout(this.__htErrTimer);',
        'this.__htErrTimer=setTimeout(()=>{if(this.lbError&&this.lbError.node&&this.lbError.node.isValid)this.lbError.node.active=!1},8000)',
        '}',
        # -- HTTP：用引擎自带的 XMLHttpRequest（native 下是 jsb.XMLHttpRequest，见 web-adapter.js） --
        '__htPost(p,b,cb){',
        'const x=new XMLHttpRequest();',
        'x.open("POST",this.__htApi+p,true);',
        'x.setRequestHeader("Content-Type","application/json");',
        'x.timeout=8000;',
        'x.onreadystatechange=()=>{',
        'if(4!==x.readyState)return;',
        'if(200!==x.status){cb({ok:!1,code:"NET",msg:"连不上服务器（"+x.status+"）"});return}',
        'let r=null;try{r=JSON.parse(x.responseText)}catch(e){r=null}',
        'cb(r||{ok:!1,code:"NET",msg:"服务器返回异常"})',
        '};',
        'x.onerror=()=>cb({ok:!1,code:"NET",msg:"网络错误，请检查是否连上服务器"});',
        'x.ontimeout=()=>cb({ok:!1,code:"NET",msg:"请求超时，请重试"});',
        'x.send(JSON.stringify(b))',
        '}',
        '__htBusy(on){',
        'if(this.btnLogin)this.btnLogin.interactable=!on;',
        'if(this.btnRegister&&this.btnLogin){const b=this.btnRegister.getComponent(this.btnLogin.constructor);if(b)b.interactable=!on}',
        '}',
        # -- 票据（Batch 16B）：HTTP 成功后写回隐藏 txtPar 的第 2 段。官方 onEnterGame 本来就
        #    解析「IP&token&PID&ServerID」并写进 PlatformManager.token，NetClient.loginCheckReq
        #    再原样带进 C2S_1 —— 所以 NetClient 零改动。
        '__htTicket(r){',
        'const t=String((r&&r.ticket)||"");',
        'if(!t)return;',
        'const p=String((this.txtPar&&this.txtPar.string)||"").split("&");',
        'while(p.length<4)p.push("");',
        'p[1]=t;',
        'if(this.txtPar)this.txtPar.string=p.join("&");',
        'console.log("[HTLOGIN] ticket ready len="+t.length)',
        '}',
        # -- 记住账号/密码（Batch 20K）------------------------------------------
        # 存量与官服同一个 cc.sys.localStorage（官服 LoginTest 就是 h.localStorage.getItem("lastAccount")，
        # h = cc.sys），所以账号继续由官服那条 lastAccount 负责，本补丁只加密码与勾选位。
        # 键：ht20kRem = "1"/"0"（缺省=勾上）；ht20kPw.<accId> = 明文密码；ht20kLast = 上次成功的账号。
        '__htStore(){',
        'const C=globalThis.cc||{};',
        'try{const s=(C.sys&&C.sys.localStorage)||globalThis.localStorage;if(s&&typeof s.getItem==="function"&&typeof s.setItem==="function")return s}catch(e){}',
        'return null',
        '}',
        '__htRememberOn(){',
        'const s=this.__htStore();if(!s)return !0;',
        'let v=null;try{v=s.getItem("ht20kRem")}catch(e){}',
        'return v!=="0"',
        '}',
        '__htForgetPw(a){',
        'const s=this.__htStore();if(!s||!a)return;',
        'try{s.removeItem("ht20kPw."+a)}catch(e){}',
        '}',
        '__htPaintRemember(){',
        'const U=this.__htUI;if(!U||!U.remLb)return;',
        'const on=this.__htRememberOn();',
        'U.remLb.string=on?"[x] 记住密码":"[ ] 记住密码";',
        'const n=U.remN,Cc=n&&n.color&&n.color.constructor;',
        'if(Cc)n.color=new Cc(on?255:140,on?255:140,on?255:140,255)',
        '}',
        '__htToggleRemember(){',
        'const on=!this.__htRememberOn(),s=this.__htStore();',
        'if(s)try{s.setItem("ht20kRem",on?"1":"0")}catch(e){}',
        'if(!on)this.__htForgetPw(((this.txtAccount&&this.txtAccount.string)||"").trim());',
        'this.__htPaintRemember();',
        'console.log("[HTLOGIN] remember="+(on?"on":"off"))',
        '}',
        '__htSavePw(a,p){',
        'const s=this.__htStore();if(!s||!a)return;',
        'if(!this.__htRememberOn()){this.__htForgetPw(a);return}',
        'try{s.setItem("ht20kPw."+a,p);s.setItem("ht20kLast",a)}catch(e){}',
        'console.log("[HTLOGIN] pw saved acc="+a+" len="+String(p).length)',
        '}',
        '__htRestorePw(){',
        'const s=this.__htStore();if(!s)return;',
        'let a=((this.txtAccount&&this.txtAccount.string)||"").trim();',
        'if(!a){try{a=String(s.getItem("ht20kLast")||"").trim()}catch(e){a=""}}',
        'if(!a)return this.__htPaintRemember();',
        'if(!this.txtAccount)return;',
        'if(!this.txtAccount.string)this.txtAccount.string=a;',
        'let p=null;try{p=s.getItem("ht20kPw."+a)}catch(e){}',
        'if(p&&this.txtPassword){this.txtPassword.string=p;console.log("[HTLOGIN] pw restored acc="+a+" len="+String(p).length)}else console.log("[HTLOGIN] pw none acc="+a);',
        'this.__htPaintRemember()',
        '}',
        # -- 注册：新账号 3-16 位字母数字；老账号（v01/v09/p1-p5）首登时设密 --
        '__htRegister(){',
        'const a=((this.txtAccount&&this.txtAccount.string)||"").trim();',
        'const p=(this.txtPassword&&this.txtPassword.string)||"";',
        'if(!a)return this.__htError("请先输入账号");',
        'if(!/^[A-Za-z0-9]{3,16}$/.test(a))return this.__htError("账号格式不对：3-16 位字母或数字");',
        'if(p.length<6||p.length>32)return this.__htError("密码格式不对：6-32 位");',
        'this.__htBusy(!0);',
        'this.__htPost("/api/account/register",{accId:a,pw:p,pw2:p},r=>{',
        'this.__htBusy(!1);',
        'if(!r.ok)return this.__htError(r.msg||"注册失败");',
        'this.__htTicket(r);',
        'this.__htSavePw(a,p);',
        'console.log("[HTLOGIN] register ok acc="+a);',
        'this.__htError(r.legacyAdopted?"老账号已设密，正在进入…":"注册成功，正在进入…");',
        'this.__htEnterOriginal(null)',
        '})',
        '}',
        # -- 登录：先校验，通过后走原 onEnterGame 的后半段 --
        '__htLogin(){',
        'const a=((this.txtAccount&&this.txtAccount.string)||"").trim();',
        'const p=(this.txtPassword&&this.txtPassword.string)||"";',
        'if(!a)return this.__htError("请先输入账号");',
        'if(!p)return this.__htError("请输入密码");',
        'this.__htBusy(!0);',
        'this.__htPost("/api/account/login",{accId:a,pw:p},r=>{',
        'this.__htBusy(!1);',
        'if(!r.ok)return this.__htError(r.msg||"登录失败");',
        'this.__htTicket(r);',
        'this.__htSavePw(a,p);',
        'console.log("[HTLOGIN] login ok acc="+a);',
        'this.__htEnterOriginal(null)',
        '})',
        '}',
    ]


def apply_login_ui(text, api_base, auto_enter):
    """打 Batch 16A/16C 的补丁（建 UI / 登录前置校验 / 恢复选角页）。"""
    # 1) onLoad 末尾插入建 UI 调用（用分号不用逗号：后面紧跟 let，逗号表达式里不能出现 let）
    n = text.count(ANCHOR_ONLOAD)
    if n != 1:
        raise SystemExit('[FAIL] Patch L1: onLoad 锚点命中 %d 次（期望 1 次）' % n)
    text = text.replace(ANCHOR_ONLOAD, ANCHOR_ONLOAD + 'this.__htBuildLogin();', 1)

    # 2) onEnterGame 改名为 __htEnterOriginal，插入新的 onEnterGame（只做前置校验）
    n = text.count(ANCHOR_ENTER_HEAD)
    if n != 1:
        raise SystemExit('[FAIL] Patch L2: onEnterGame 锚点命中 %d 次（期望 1 次）' % n)
    text = text.replace(ANCHOR_ENTER_HEAD, 'onEnterGame(t){return this.__htLogin()}__htEnterOriginal(t){if(!this.txtAccount.string)', 1)

    # 3) 注入 __ht* 一族（放在 showError 之前、同一个类体里）
    n = text.count(ANCHOR_METHOD_TAIL)
    if n != 1:
        raise SystemExit('[FAIL] Patch L3: showError 锚点命中 %d 次（期望 1 次）' % n)
    text = text.replace(ANCHOR_METHOD_TAIL, '\n' + '\n'.join(build_methods(api_base)) + '\n' + ANCHOR_METHOD_TAIL, 1)

    # 4) 选角页：auto_enter 时保留 Patch K（自动选第一个角色），否则还原官方「选角/建角」页
    if not auto_enter:
        n = text.count(ANCHOR_ROLE_AUTO)
        if n > 1:
            raise SystemExit('[FAIL] Patch L4: Patch K 自动选角锚点命中 %d 次（期望 0 或 1 次）' % n)
        if n == 1:
            text = text.replace(ANCHOR_ROLE_AUTO, ANCHOR_ROLE_OFFICIAL, 1)
    return text