// tools/check-proto-compat.mjs - 协议表自洽审计（r348 Batch 11B 改单表口径）。
// 历史：曾对比 APK 表（proto/）与热更表（proto/hot/）的同号改名矩阵/字节等价；OLD 表已摘除，
// 保留 SECTION 3「热更表自洽性」：每个 msgmap 条目都能 lookup + blank-encode（服务端编解码的地基）。
// 更全面的表级/字段级审计在 tools/check-proto-compat-full.mjs（同样已收敛为 HOT 单表 + 源码守卫）。
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const hotRoot = protobuf.loadSync('proto/hot/gamepb.proto');
const hotMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
function blankHex(root, name) {
  const t = root.lookupType(name);
  const o = {};
  for (const f of Object.values(t.fields)) {
    if (f.map) o[f.name] = {};
    else if (f.repeated) o[f.name] = [];
    else if (f.resolvedType) o[f.name] = null;
    else if (f.type === 'string') o[f.name] = '';
    else if (f.type === 'bool') o[f.name] = false;
    else if (f.type === 'bytes') o[f.name] = Buffer.alloc(0);
    else o[f.name] = 0;
  }
  const err = t.verify(o);
  if (err) return 'VERIFY_ERR:' + err;
  return Buffer.from(t.encode(t.create(o)).finish()).toString('hex');
}
console.log('== SECTION 3: hot-map self-consistency (lookup + blank encode) ==');
let bad = 0; const fails = [];
for (const dir of ['req', 'resp']) {
  let ok = 0, fail = 0;
  for (const id of Object.keys(hotMap[dir])) {
    const name = hotMap[dir][id];
    try { const h = blankHex(hotRoot, name); if (h.indexOf('VERIFY_ERR') === 0) { fail++; bad++; if (fails.length < 8) fails.push(dir + ' ' + id + ':' + name + ':' + h.slice(0, 40)); } else ok++; }
    catch (e) { fail++; bad++; if (fails.length < 8) fails.push(dir + ' ' + id + ':' + name + ':' + e.message); }
  }
  console.log('-- ' + dir + ' ok=' + ok + ' fail=' + fail);
}
for (const f of fails) console.log('   FAIL ' + f);
console.log('VERDICT=' + (bad === 0 ? 'PROTO_COMPAT_OK' : 'PROTO_COMPAT_BLOCKED fail=' + bad));
process.exit(bad === 0 ? 0 : 1);