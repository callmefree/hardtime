import hashlib, json
# 第 3 项热更补丁重建（幂等）：仅从官方 backup 重建两个补丁产物，
# 并校验一键验证脚本的常量与本补丁一致；不改写已定稿的 verify.sh。
ROOT = '/workspace/.tmp/hotpatch-20261114'
VERIFY_FILES = [
    ROOT + '/verify.sh',
    '/workspace/hardtime/tools/hotpatch-verify.sh',
]
BASE_MD5 = '6ade9a4b07f993932999ed00fe6f1d85'

base = open(ROOT + '/backup/index.js', 'rb').read()
assert len(base) == 9827756, 'BASE_SIZE_MISMATCH ' + str(len(base))
assert hashlib.md5(base).hexdigest() == BASE_MD5, 'BASE_MD5_MISMATCH'

# 双标记尾部（追加在官方 bundle 最末尾，顶层立即执行）：
#  通道1 console.log —— Cocos jswrapper 可能把 console 路由到 logcat
#  通道2 jsb.reflection -> android.util.Log.i(tag=HOTPATCH-20261114) —— 必进 logcat
#  共有子串 "patched index.js loaded OK" 供 verify.sh 的 grep -F 同时命中
#  REFLECT 自带 try/catch，签名不匹配/类未加载都吞掉，不中断后续 console.log
CONSOLE = b'console.log("[HOTPATCH-20261114] patched index.js loaded OK");'
REFLECT = (b'try{if(typeof jsb!=="undefined"&&jsb.reflection){'
           b'jsb.reflection.callStaticMethod("android/util/Log","i",'
           b'"(Ljava/lang/String;Ljava/lang/String;)I","HOTPATCH-20261114",'
           b'"patched index.js loaded OK");}}catch(e){}')
TAIL = b';' + REFLECT + b';' + CONSOLE + bytes([10])

new = base + TAIL
open(ROOT + '/patch/index.js', 'wb').write(new)
new_md5 = hashlib.md5(new).hexdigest()
new_size = len(new)

# manifest: 只在 index.js 条目窗口内替换 md5 / size，避免误伤其它同尺寸资源
man = open(ROOT + '/backup/project.manifest', 'rb').read()
key = b'"assets/script/index.js"'
pos = man.find(key); assert pos >= 0, 'MANIFEST_KEY_NOT_FOUND'
end = man.find(b'}', pos); assert end > pos
seg = man[pos:end+1]
assert BASE_MD5.encode() in seg and b'9827756' in seg, 'MANIFEST_SEG_MISMATCH'
seg2 = seg.replace(BASE_MD5.encode(), new_md5.encode()).replace(b'9827756', str(new_size).encode())
man2 = man[:pos] + seg2 + man[end+1:]
open(ROOT + '/patch/project.manifest', 'wb').write(man2)

# 产物自校验（字节级）
assert open(ROOT + '/patch/index.js', 'rb').read()[:len(base)] == base, 'BODY_CHANGED'
j = json.loads(man2)
assert j['version'] == '1.0.482', 'VERSION_CHANGED'
assert j['assets']['assets/script/index.js'] == {
    'md5': new_md5, 'size': new_size, 'downloadState': 2
}, 'MANIFEST_ENTRY_MISMATCH'
assert man2.replace(seg2, b'X') == man.replace(seg, b'X'), 'MANIFEST_EXTRA_CHANGE'

# 校验一键脚本常量（不改写）——两份副本都必须与新补丁一致
needles = [
    'PATCH_MD5=' + new_md5,
    'PATCH_SIZE=' + str(new_size),
    "MARK='patched index.js loaded OK'",
    'verdict=$V',
    'seq 1 20',
]
for f in VERIFY_FILES:
    s = open(f, 'r', encoding='utf-8').read()
    for n in needles:
        assert n in s, 'VERIFY_CONST_MISMATCH ' + f + ' missing ' + n

print('PATCH_MD5=' + new_md5)
print('PATCH_SIZE=' + str(new_size))
print('BODY_EQUALS_OFFICIAL=True')
print('MANIFEST_MD5=' + hashlib.md5(man2).hexdigest())
print('VERIFY_FILES_CHECKED=' + str(len(VERIFY_FILES)))
print('IDEMPOTENT_REBUILD_OK=True')