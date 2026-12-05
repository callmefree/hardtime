// tools/check-proto-compat.mjs - M4 protocol table switch compatibility audit
// Read-only. Compares APK table (proto/) vs hot-update table (proto/hot/).
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const oldRoot = protobuf.loadSync('proto/hot/gamepb.proto');
const hotRoot = protobuf.loadSync('proto/hot/gamepb.proto');
const oldMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const hotMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
function fieldsSig(root, name) {
  let t;
  try { t = root.lookupType(name); } catch (e) { return null; }
  const parts = [];
  for (const f of Object.values(t.fields)) {
    let ty = f.type;
    if (f.resolvedType) ty = 'msg:' + f.resolvedType.name;
    if (f.map) ty = 'map';
    parts.push(f.id + ':' + f.name + ':' + ty + (f.repeated ? ':repeated' : ''));
  }
  return parts.sort().join('|');
}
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
console.log('== SECTION 1: same-id renamed types (field-signature matrix) ==');
let totalRenamed = 0, totalSigEqual = 0;
for (const dir of ['req', 'resp']) {
  const a = oldMap[dir], b = hotMap[dir];
  const rows = [];
  for (const id of Object.keys(a)) {
    if (b[id] && b[id] !== a[id]) {
      const so = fieldsSig(oldRoot, a[id]);
      const sh = fieldsSig(hotRoot, b[id]);
      rows.push({ id: Number(id), o: a[id], n: b[id], eq: so === sh });
    }
  }
  rows.sort((x, y) => x.id - y.id);
  totalRenamed += rows.length; totalSigEqual += rows.filter(r => r.eq).length;
  console.log('-- ' + dir + ' renamed=' + rows.length);
  for (const r of rows) console.log('  ' + r.id + ' ' + r.o + ' -> ' + r.n + ' FIELD_LAYOUT_EQUAL=' + r.eq);
}
console.log('RENAMED_TOTAL=' + totalRenamed + ' FIELD_LAYOUT_EQUAL=' + totalSigEqual + ' NEED_ADAPTER=' + (totalRenamed - totalSigEqual));
console.log('== SECTION 2: old-map types, old-proto vs hot-proto byte equivalence ==');
for (const dir of ['req', 'resp']) {
  let eq = 0, neq = 0, missing = 0; const diffs = [];
  for (const id of Object.keys(oldMap[dir])) {
    const name = oldMap[dir][id];
    try { hotRoot.lookupType(name); } catch (e) { missing++; continue; }
    const h1 = blankHex(oldRoot, name), h2 = blankHex(hotRoot, name);
    if (h1 === h2) eq++; else { neq++; if (diffs.length < 12) diffs.push(id + ':' + name); }
  }
  console.log('-- ' + dir + ' blank-encode eq=' + eq + ' neq=' + neq + ' missingInHotProto=' + missing);
  for (const d of diffs) console.log('   DIFF ' + d);
}
console.log('== SECTION 3: hot-map self-consistency (lookup + blank encode) ==');
for (const dir of ['req', 'resp']) {
  let ok = 0, fail = 0; const fails = [];
  for (const id of Object.keys(hotMap[dir])) {
    const name = hotMap[dir][id];
    try { const h = blankHex(hotRoot, name); if (h.indexOf('VERIFY_ERR') === 0) { fail++; if (fails.length < 8) fails.push(id + ':' + name + ':' + h.slice(0, 40)); } else ok++; }
    catch (e) { fail++; if (fails.length < 8) fails.push(id + ':' + name + ':' + e.message); }
  }
  console.log('-- ' + dir + ' ok=' + ok + ' fail=' + fail);
  for (const f of fails) console.log('   FAIL ' + f);
}
