#!/usr/bin/env python3
"""Official-server read-only recorder patch (REC).

Injects *logging only* into the Cocos client script (SystemJS bundle):
  - MySocket.connect  -> log the gateway URL
  - MySocket.onMessage-> dump every S2C frame as hex chunks
  - MySocket.send     -> dump every C2S frame as hex chunks

No gameplay logic, no packet mutation, no address rewrite: every hook is
wrapped in try/catch and returns exactly what the original code returned.
Dumped lines are consumed by tools/realdevice/rec-official.mjs.

Usage:
  rec-patch.py <in.js> <out.js>
  rec-patch.py --manifest <project.manifest> --md5 <md5> [--path assets/script/index.js]
  rec-patch.py --check <js>
"""
import hashlib
import json
import sys

CTOR_ANCHOR = b"constructor(){this._socket=null,this._url=\"\",this._callBack=null,this.onMsgCallBack=null}"

CONN_ANCHOR = b"connect(t,e){if(this._socket){"
CONN_REPL = (
    b"connect(t,e){try{console.log('[REC]CONN '+t+' '+Date.now())}catch(_r){}"
    b"if(this._socket){"
)

ONMSG_ANCHOR = b"onMessage(t){this.onMsgCallBack&&this.onMsgCallBack(t.data)}"
ONMSG_REPL = (
    b"onMessage(t){try{globalThis.__REC&&globalThis.__REC('S2C',t.data)}catch(_r){}"
    b"this.onMsgCallBack&&this.onMsgCallBack(t.data)}"
)

SEND_ANCHOR = b"send(t){this.isConnect()&&this._socket.send(t)}"
SEND_REPL = (
    b"send(t){try{globalThis.__REC&&globalThis.__REC('C2S',t)}catch(_r){}"
    b"this.isConnect()&&this._socket.send(t)}"
)

# 第 276 轮：大帧改走文件落地。原因：官服登录瞬间下发 1,279,834 B 的帧，按 600B/行 logcat
# 需要 2134 行且会被高频重发，logcat 直接丢行（实测同一 seq 只留 2/2134 chunk），大帧永远拼不全。
# 第 276 轮：大帧双通道落地。①先用 fileUtils.writeStringToFile 写 <writablePath>/rec/<dir>_<seq>.hex
# （实测 jsb.fileUtils 存在但 writeStringToFile 返回 false，保留为 best-effort）；②写文件失败则改为
# 「去重 + 队列节流」打 logcat：同一帧（长度+首 48 hex 相同）只排一次队，每 100ms 最多吐 80 行，
# 避免 logcat 因瞬时写入过快而丢行（原症状：2134 行的登录帧只剩 2 行）。
HELPER = (
    b";globalThis.__REC||(globalThis.__REC=function(dir,buf){try{"
    b"var u,i,j,c,seq,n,total,CH=1200,parts,hex,fu,p,ok,sig,q;"
    b"if(typeof buf==='string'){u=new TextEncoder().encode(buf)}"
    b"else{u=new Uint8Array(buf&&buf.buffer?buf.buffer:buf)}"
    b"n=u.length;total=Math.max(1,Math.ceil(n/CH));"
    b"seq=(globalThis.__RECSEQ=(globalThis.__RECSEQ||0)+1);"
    b"parts=[];for(c=0;c<total;c++){hex='';"
    b"for(i=c*CH;i<Math.min(n,(c+1)*CH);i++){j=u[i].toString(16);hex+=j.length<2?'0'+j:j}"
    b"parts.push(hex)}"
    b"if(n>1024){"
    b"try{fu=(globalThis.native&&globalThis.native.fileUtils)||(globalThis.jsb&&globalThis.jsb.fileUtils);"
    b"if(fu&&fu.writeStringToFile&&fu.getWritablePath){p=fu.getWritablePath()+'rec/';"
    b"try{fu.createDirectory&&fu.createDirectory(p)}catch(_c){}"
    b"ok=fu.writeStringToFile(p+dir+'_'+seq+'.hex',(''+n)+' '+dir+' '+seq+'\\n'+parts.join(''));"
    b"if(ok){console.log('[RECF]'+dir+' '+seq+' '+n+' '+p+dir+'_'+seq+'.hex');return}"
    b"}}catch(_f){}"
    b"sig=''+n+':'+parts[0].slice(0,48);"
    b"globalThis.__RECSEEN=globalThis.__RECSEEN||{};"
    b"if(globalThis.__RECSEEN[sig]){return}"
    b"globalThis.__RECSEEN[sig]=1;"
    b"globalThis.__RECQ=globalThis.__RECQ||[];"
    b"for(c=0;c<total;c++){globalThis.__RECQ.push([dir,seq,n,c+1,total,parts[c]])}"
    b"console.log('[RECQ]'+dir+' '+seq+' '+n+' '+total);"
    b"if(!globalThis.__RECT){globalThis.__RECT=setInterval(function(){"
    b"var k=0;globalThis.__RECQ=globalThis.__RECQ||[];"
    b"while(globalThis.__RECQ.length&&k<80){q=globalThis.__RECQ.shift();"
    b"console.log('[REC]'+q[0]+' '+q[1]+' '+Date.now()+' '+q[2]+' '+q[3]+'/'+q[4]+' '+q[5]);k++}"
    b"if(!globalThis.__RECQ.length){clearInterval(globalThis.__RECT);globalThis.__RECT=null}},100)}"
    b"return}"
    b"for(c=0;c<total;c++){console.log('[REC]'+dir+' '+seq+' '+Date.now()+' '+n+' '+(c+1)+'/'+total+' '+parts[c])}"
    b"}catch(e){}});"
)


def patch_js(data: bytes) -> bytes:
    if b"globalThis.__REC||(globalThis.__REC=function" in data:
        raise SystemExit("already patched: helper present")
    for anchor, name in ((CTOR_ANCHOR, "constructor"), (CONN_ANCHOR, "connect"),
                         (ONMSG_ANCHOR, "onMessage"), (SEND_ANCHOR, "send")):
        n = data.count(anchor)
        if n != 1:
            raise SystemExit("%s anchor count = %d (expected 1)" % (name, n))
    out = data.replace(CTOR_ANCHOR, CTOR_ANCHOR[:-1] + HELPER + b"}", 1)
    out = out.replace(CONN_ANCHOR, CONN_REPL, 1)
    out = out.replace(ONMSG_ANCHOR, ONMSG_REPL, 1)
    out = out.replace(SEND_ANCHOR, SEND_REPL, 1)
    return out


def md5_of(path: str) -> str:
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def patch_manifest(path: str, md5: str, asset_path: str, size=None) -> None:
    with open(path, "r", encoding="utf-8") as f:
        man = json.load(f)
    assets = man.get("assets") or {}
    if asset_path not in assets:
        raise SystemExit("manifest has no asset %r (assets=%d)" % (asset_path, len(assets)))
    old = assets[asset_path].get("md5")
    assets[asset_path]["md5"] = md5
    if size is not None:
        assets[asset_path]["size"] = int(size)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(man, f, separators=(",", ":"), ensure_ascii=False)
    print("[rec] manifest %s md5 %s -> %s (version=%s)" % (asset_path, old, md5, man.get("version")))


def main() -> None:
    a = sys.argv[1:]
    if not a:
        raise SystemExit(__doc__)
    if a[0] == "--manifest":
        patch_manifest(a[1], a[a.index("--md5") + 1],
                       a[a.index("--path") + 1] if "--path" in a else "assets/script/index.js",
                       a[a.index("--size") + 1] if "--size" in a else None)
        return
    if a[0] == "--check":
        data = open(a[1], "rb").read()
        print("[rec] size=%d patched=%s" % (len(data), b"globalThis.__REC||(globalThis.__REC=function" in data))
        return
    src, dst = a[0], a[1]
    data = open(src, "rb").read()
    out = patch_js(data)
    with open(dst, "wb") as f:
        f.write(out)
    print("[rec] %s %d -> %d bytes (+%d) md5=%s" % (dst, len(data), len(out), len(out) - len(data), md5_of(dst)))


if __name__ == "__main__":
    main()
