# Batch 16A: 登录界面补丁 —— 在官方 loginTest 场景上就地拼「注册 + 密码登录」。
#
# 为什么改 JS 而不是改场景资源：
#   loginTest 场景（backups/official-full-20261123/files/update_res/assets/resources/import/05/
#   050a687e4.json）本来就有整套现成控件：txtAccount / txtPar 两个 cc.EditBox（240x40，
#   y=-447.89 / -399.22）、btnLogin（cc.Button 100x40 + ClickEvent -> LogInTest.onEnterGame，
#   y=-505.88）、lbError（cc.Label 87.8x50.4 红色，y=-173.76）。改 import JSON 要同步改资源
#   索引，错一处就黑屏且 CI 抓不到；而 cc.Node / cc.EditBox / cc.Label / cc.Button 都在引擎
#   cclegacy 上（cc.js 里 t({EditBox:d0,EditBoxComponent:d0}) / t({Node:Cg,BaseNode:Cg})），
#   运行期克隆既有节点最稳。
#
# 做法（全部在 LogInTest.onLoad 里一次完成）：
#   1) 克隆 txtAccount -> 密码输入框（同尺寸/同输入行为，_inputFlag=PASSWORD）；
#   2) 克隆 btnLogin -> 「注册」按钮；
#   3) 复用 lbError 显示中文错误（服务端把中文 msg 直接回给客户端）；
#   4) 隐藏 txtPar（服务器地址由 build-private-hotfix 的 Patch G 预填，玩家不需要看/改）。
#
# 服务端接口：POST /api/account/register 与 /api/account/login（server/src/core/accountapi.ts）。
# 校验通过后照旧走原 onEnterGame 的后半段（写 PlatformManager.accountId + 进 main 场景）。
import json

ANCHOR_ONLOAD = 'onLoad(){I.init(),this.btnLogin=this.node.getChildByName("btnLogin").getComponent(o),this.lbError.node.active=!1;'

# onEnterGame 的方法头（整包唯一）：改名成 __htEnterOriginal，新 onEnterGame 只做「先校验再进」。
ANCHOR_ENTER_HEAD = 'onEnterGame(t){if(!this.txtAccount.string)'

# 方法注入锚点（整包唯一）：showError 之后插入 __ht* 一族。
ANCHOR_METHOD_TAIL = 'showError(t){this.lbError.node.active=!0,this.lbError.string=t,'

# Patch K 的自动选角（build-apk-1b.py 打上去的），这里要还原成官方选角页。
ANCHOR_ROLE_AUTO = 'enterRoleDlg(){if(l.selectedRoleList.length>0){l.selectedRoleId=l.selectedRoleList[0].id,this.login()}else n.instance.showDlg(c.CreateRolesDlg)}'
ANCHOR_ROLE_OFFICIAL = 'enterRoleDlg(){l.selectedRoleList.length>0?n.instance.showDlg(c.HomeEnterDlg):n.instance.showDlg(c.CreateRolesDlg)}'


def _s(x):
    return json.dumps(x, ensure_ascii=False)


def build_methods(api_base):
    """__ht* 一族：建 UI、请求服务端、错误提示、进场景。

    类体里方法之间用 `,` 分隔（rollup 产出的 object-literal 形态），调用方负责补分隔符。
    """
    api = _s(api_base)
    return (
        # -- 建 UI ---------------------------------------------------------
        '__htBuildLogin(){',
        'const C=globalThis.cc||{};',
        'this.__htApi=' + api + ';',
        'if(this.txtPar&&this.txtPar.node)this.txtPar.node.active=!1;',
        'if(this.txtAccount)this.txtAccount.maxLength=32;',
        'const acc=this.txtAccount&&this.txtAccount.node;',
        'if(!acc||!C.instantiate){console.log("[HTLOGIN] skip ui: cc or txtAccount missing");return}',
        # 密码框：克隆账号框，放在原「参数」行的位置（y=-399.224，与账号框同列）。
        'const pwNode=C.instantiate(acc);',
        'pwNode.name="txtPassword";',
        # 顺序是硬约束，写死在这里防止以后被「顺手整理」：
        # ① 克隆出来的 txtAccount 的 PLACEHOLDER_LABEL 上挂着官方 i18n 组件 LabelCustomComp
        # （textKey=UIFANYI000005 → 「输入账号」）。它在节点首次激活时（__preload/onLoad）
        # 会用 textKey 覆盖 Label.string。
        # ② 节点一挂 parent 就会被激活（父节点已在场景里），激活即触发 ①。
        # ③ EditBox._updateLabels 在 string 为空时还会把 PLACEHOLDER_LABEL 置 active。
        # 所以必须**在挂 parent 之前、在节点还游离时**摘掉 i18n 组件，再挂 parent、再写文案。
        'const ph=pwNode.getChildByName("PLACEHOLDER_LABEL");',
        'if(ph){const cs=(ph.components||[]).slice();for(let i=0;i<cs.length;i++){const c=cs[i],n=String((c&&c.constructor&&(c.constructor.__classname__||c.constructor.name))||"");if(n.indexOf("LabelCustomComp")>=0)ph.removeComponent(c)}}',
        'pwNode.parent=acc.parent;',
        'pwNode.setPosition(acc.position.x,-399.224,0);',
        'const pw=pwNode.getComponent(C.EditBox);',
        'if(pw){pw.string="";pw.maxLength=32;',
        'const F=C.EditBox.InputFlag||{};pw.inputFlag=F.PASSWORD!==undefined?F.PASSWORD:0;',
        'if(ph){const l=ph.getComponent(C.Label);if(l)l.string="密码（6-32 位）"}}',
        # 兜底：即便将来引擎把激活时机挪到别处，下一帧再写一次也就够了（成本为零、只做一次）。
        'this.scheduleOnce(()=>{if(ph&&ph.isValid){const l=ph.getComponent(C.Label);if(l&&l.string!=="密码（6-32 位）")l.string="密码（6-32 位）"}},0);',
        'this.txtPassword=pw;',
        # 注册按钮：克隆登录按钮，两个按钮左右并排（原按钮居中 y=-505.88，各 100 宽）。
        'const bn=this.btnLogin&&this.btnLogin.node;',
        'if(bn&&C.instantiate){',
        'const reg=C.instantiate(bn);reg.name="btnRegister";reg.parent=bn.parent;',
        'bn.setPosition(-60,bn.position.y,0);reg.setPosition(60,bn.position.y,0);',
        'const rl=reg.getChildByName("Label");if(rl){const l=rl.getComponent(C.Label);if(l)l.string="注册"}',
        'const rb=reg.getComponent(C.Button);if(rb)rb.clickEvents=[];',
        'reg.on(C.Node.EventType.TOUCH_END,()=>this.__htRegister(),this);',
        'this.btnRegister=reg}',
        'const ll=bn&&bn.getChildByName("Label");if(ll){const l=ll.getComponent(C.Label);if(l)l.string="登录"}',
        'if(this.lbError)this.lbError.node.active=!1;',
        'console.log("[HTLOGIN] ui ready api="+' + api + ')',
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
        'const C=globalThis.cc||{};',
        'if(this.btnRegister&&C.Button){const b=this.btnRegister.getComponent(C.Button);if(b)b.interactable=!on}',
        '}',
        # -- 票据（Batch 16B）：HTTP 成功后写回隐藏 txtPar 的第 2 段。官方 onEnterGame 本来就
        #    解析「IP&token&PID&ServerID」并写进 PlatformManager.token，
        #    NetClient.loginCheckReq 再原样带进 C2S_1 —— 所以 NetClient 零改动。
        '__htTicket(r){',
        'const t=String((r&&r.ticket)||"");',
        'if(!t)return;',
        'const p=String((this.txtPar&&this.txtPar.string)||"").split("&");',
        'while(p.length<4)p.push("");',
        'p[1]=t;',
        'if(this.txtPar)this.txtPar.string=p.join("&");',
        'console.log("[HTLOGIN] ticket ready len="+t.length)',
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
        'this.__htEnterOriginal(null)',
        '})',
        '}',
    )


def apply_login_ui(text, api_base, auto_enter):
    """打 Batch 16A 的三处补丁（建 UI / 登录前置校验 / 恢复选角页）。"""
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

    # 3) 注入 __ht* 一族（放在 showError 之后、同一个类体里）
    n = text.count(ANCHOR_METHOD_TAIL)
    if n != 1:
        raise SystemExit('[FAIL] Patch L3: showError 锚点命中 %d 次（期望 1 次）' % n)
    text = text.replace(ANCHOR_METHOD_TAIL, ''.join(build_methods(api_base)) + ANCHOR_METHOD_TAIL, 1)

    # 4) 选角页：auto_enter 时保留 Patch K（自动选第一个角色），否则还原官方「选角/建角」页
    if not auto_enter:
        # Patch K 只在 auto_enter 时由 build-apk-1b.py 打上去；通用包走 --no-auto-enter，
        # 此时锚点命中 0 次属正常（选角页本来就是官方行为），命中 1 次才需要还原。
        n = text.count(ANCHOR_ROLE_AUTO)
        if n > 1:
            raise SystemExit('[FAIL] Patch L4: Patch K 自动选角锚点命中 %d 次（期望 0 或 1 次）' % n)
        if n == 1:
            text = text.replace(ANCHOR_ROLE_AUTO, ANCHOR_ROLE_OFFICIAL, 1)
    return text
