import hashlib, os, shutil
# M4 deploy 准备：实时算常量 + 平铺 deploy ROOT + 从定稿模板派生 M4 版 verify。
# 不改动已提交的第 3 项取证工具链（hotpatch-verify.sh / dryrun / rebuild）。
BASE = '/workspace/hardtime'
BUILD = '/workspace/.tmp/hotpatch-m4/patch'
OFFICIAL = '/workspace/.tmp/hotpatch-m4/backup'
DEPLOY = '/workspace/.tmp/hotpatch-m4-deploy'
TOOLS_M4 = '/workspace/.tmp/hotpatch-m4-tools'
TEMPLATE = BASE + '/tools/hotpatch-verify.sh'
CONSTANTS = '/workspace/.tmp/hotpatch-m4/constants.txt'
BASE_JS_MD5 = '6ade9a4b07f993932999ed00fe6f1d85'
BASE_MAN_MD5 = '3c6fa5c0157ad8087b32d30f48538a6b'
MARK = 'patched index.js loaded OK'
def md5(p):
    return hashlib.md5(open(p, 'rb').read()).hexdigest()
def read_constants():
    d = {}
    for line in open(CONSTANTS):
        line = line.strip()
        if '=' in line:
            k, v = line.split('=', 1)
            d[k] = v
    return d
C = read_constants()
build_js = BUILD + '/assets/script/index.js'
build_man = BUILD + '/project.manifest'
pmd5 = md5(build_js)
psize = os.path.getsize(build_js)
pman = md5(build_man)
assert pmd5 == C['PATCH_MD5'], 'PATCH_MD5_MISMATCH'
assert str(psize) == C['PATCH_SIZE'], 'PATCH_SIZE_MISMATCH'
assert pman == C['PATCH_MAN_MD5'], 'PATCH_MAN_MD5_MISMATCH'
assert C['MARK'] == MARK, 'MARK_MISMATCH'
off_js = OFFICIAL + '/index.js'
off_man = OFFICIAL + '/project.manifest'
assert md5(off_js) == BASE_JS_MD5, 'BACKUP_JS_MD5_MISMATCH'
assert md5(off_man) == BASE_MAN_MD5, 'BACKUP_MAN_MD5_MISMATCH'
assert os.path.getsize(off_js) == 9827756, 'BACKUP_JS_SIZE_MISMATCH'
for sub in ['patch', 'backup']:
    os.makedirs(DEPLOY + '/' + sub, exist_ok=True)
os.makedirs(TOOLS_M4, exist_ok=True)
shutil.copyfile(build_js, DEPLOY + '/patch/index.js')
shutil.copyfile(build_man, DEPLOY + '/patch/project.manifest')
for name in ['index.js', 'project.manifest', 'jsb.sqlite', 'device-state.txt']:
    shutil.copyfile(OFFICIAL + '/' + name, DEPLOY + '/backup/' + name)
assert md5(DEPLOY + '/patch/index.js') == pmd5, 'FLAT_PATCH_JS_MISMATCH'
assert md5(DEPLOY + '/patch/project.manifest') == pman, 'FLAT_PATCH_MAN_MISMATCH'
assert md5(DEPLOY + '/backup/index.js') == BASE_JS_MD5, 'FLAT_BACKUP_JS_MISMATCH'
assert md5(DEPLOY + '/backup/project.manifest') == BASE_MAN_MD5, 'FLAT_BACKUP_MAN_MISMATCH'
orig = open(TEMPLATE, encoding='utf-8').read()
lines = orig.split(chr(10))
out = []
seen = {'PATCH_MD5=': 0, 'PATCH_SIZE=': 0, 'ROOT=': 0}
for ln in lines:
    if ln.startswith('PATCH_MD5='):
        out.append('PATCH_MD5=' + pmd5); seen['PATCH_MD5='] += 1
    elif ln.startswith('PATCH_SIZE='):
        out.append('PATCH_SIZE=' + str(psize)); seen['PATCH_SIZE='] += 1
    elif ln.startswith('ROOT='):
        out.append('ROOT=' + DEPLOY); seen['ROOT='] += 1
    else:
        out.append(ln)
assert all(v == 1 for v in seen.values()), 'TEMPLATE_ANCHOR_MISMATCH ' + repr(seen)
assert len(out) == len(lines), 'LINE_COUNT_CHANGED'
diff = [i for i in range(len(lines)) if out[i] != lines[i]]
assert len(diff) == 3, 'UNEXPECTED_LINE_DIFF ' + repr(diff)
text = chr(10).join(out)
MARK_LINE = 'MARK=' + chr(39) + MARK + chr(39)
for needle in ['verdict=$V', 'seq 1 20', MARK_LINE, 'BASE_JS_MD5=' + BASE_JS_MD5, 'BASE_MAN_MD5=' + BASE_MAN_MD5, 'DIRTY=1', 'trap on_exit EXIT']:
    assert needle in text, 'STATE_MACHINE_MISSING ' + needle
assert ('PATCH_MD5=' + pmd5) in text and ('PATCH_SIZE=' + str(psize)) in text, 'NEW_CONST_MISSING'
assert 'PATCH_MD5=8e287811c8d89310dcc81bd242fffa26' not in text, 'OLD_PATCH_MD5_LEAK'
assert 'PATCH_SIZE=9828029' not in text, 'OLD_PATCH_SIZE_LEAK'
vp = DEPLOY + '/verify-m4.sh'
open(vp, 'w', encoding='utf-8', newline='').write(text)
shutil.copyfile(vp, TOOLS_M4 + '/hotpatch-verify.sh')
print('DEPLOY_PREPARE_OK')
print('PATCH_MD5=' + pmd5)
print('PATCH_SIZE=' + str(psize))
print('PATCH_MAN_MD5=' + pman)
print('DERIVED_LINE_DIFF=' + repr(diff))
print('FLAT_ROOT=' + DEPLOY)
print('TOOLS_M4=' + TOOLS_M4)
