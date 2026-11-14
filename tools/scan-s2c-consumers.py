#!/usr/bin/env python3
# scan-s2c-consumers.py : map ALL real S2C consumer mechanisms in official 1.0.482 hot client
# read-only, re-runnable: python3 tools/scan-s2c-consumers.py [--json PATH]
#
# THREE consumer mechanisms (round-4 correction: round-3 tool only saw M1):
#   M1 netFun[ln.S2C_N]            - NetClient.ts direct dispatcher (121 registrations)
#   M2 EventProxy.addEvent(S2C_N)  - EventCenter.emit fallback layer (737 ids)
#        NetClient.onDealMessage: this.netFun[n] ? netFun.call(...) : c.instance.emit(n,e,o,l)
#   M3 RECEIVE_MSG filter           - global channel; callback filters on msgId (window-approx)
# sources: client-hot/**/*.ts, proto/msgmap.json (old 303), proto/hot/msgmap.json (new 1064),
#          captures/traffic-*.jsonl (server-sent s2c), server/src/index.ts (handler table)
import re, os, sys, json, glob
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def rd(p):
    return open(os.path.join(ROOT, p), encoding='utf-8', errors='replace').read()
old_map = json.loads(rd('proto/msgmap.json'))
new_map = json.loads(rd('proto/hot/msgmap.json'))
old = old_map['resp']; new = new_map['resp']
req_old = old_map['req']; req_new = new_map['req']
old_ids = set(map(int, old.keys()))
new_ids = set(map(int, new.keys()))
ts_files = glob.glob(os.path.join(ROOT, 'client-hot', '**', '*.ts'), recursive=True)
nc = rd('client-hot/NetClient.ts')
mp = rd('client-hot/MessageProto.ts')
# numeric enum names S2C_<digits>=<id> ; all addEvent S2C_ keys are numeric (verified 0 named)
enum = dict((m.group(1), int(m.group(2))) for m in re.finditer(r'S2C_([A-Za-z0-9_]+)=([0-9]+)', mp))
# ---- M1 : netFun registrations ----
regs = []
for seg in nc.split('netFun[')[1:]:
    m = re.match(r'ln[.]S2C_([A-Za-z0-9_]+)', seg)
    if not m:
        continue
    key = m.group(1)
    i = int(key[4:]) if key[4:].isdigit() else enum.get(key)
    if i is not None:
        regs.append((i, seg))
empty_ids = []
for i, seg in regs:
    b = seg.find('{')
    e = seg.find('}', b + 1) if b >= 0 else -1
    inner = seg[b + 1:e] if (b >= 0 and e >= 0) else 'x'
    if inner.strip(' ;') == '':
        empty_ids.append(i)
reg_ids = [i for i, _ in regs]
regset = set(reg_ids)
# ---- M2 : addEvent(S2C_N, ...) EventCenter fallback layer ----
addids = set()
pat_add = re.compile(r'addEvent[(][^,]{1,80}?[.]?S2C_([0-9]+)')
for fp in ts_files:
    t = open(fp, encoding='utf-8', errors='replace').read()
    for m in pat_add.finditer(t):
        addids.add(int(m.group(1)))
# ---- M3 : RECEIVE_MSG global filter (window-approx, callback filters on S2C_N) ----
rmids = set()
for fp in ts_files:
    t = open(fp, encoding='utf-8', errors='replace').read()
    for m in re.finditer('RECEIVE_MSG', t):
        w = t[m.start():m.start() + 160]
        for x in re.findall(r'S2C_([0-9]+)', w):
            rmids.add(int(x))
# ---- server state ----
sent = set()
for f in glob.glob(os.path.join(ROOT, 'captures', 'traffic-*.jsonl')):
    for line in open(f, encoding='utf-8', errors='replace'):
        line = line.strip()
        if not line:
            continue
        try:
            o = json.loads(line)
        except Exception:
            continue
        if o.get('kind') == 's2c':
            sent.add(int(o['msgId']))
src = rd('server/src/index.ts')
handlers = set(int(x) for x in re.findall(r'^  ([0-9]+):[ ]*[(]', src, re.M))
union = regset | addids | rmids
# ---- protocol-level clean echo : req==resp across all four tables, non-empty callback ----
def four_clean(i):
    if i in empty_ids:
        return False
    ro = req_old.get(str(i)); rn = req_new.get(str(i))
    oo = old.get(str(i));   on = new.get(str(i))
    return bool(ro and oo and ro == oo and ro == rn and oo == on)
clean_m1 = [i for i in sorted(regset & old_ids) if four_clean(i)]
clean_m2 = [i for i in sorted(addids & old_ids) if four_clean(i)]
clean_all = sorted(set(clean_m1) | set(clean_m2))
clean_done = [i for i in clean_all if i in handlers and i in sent]
clean_noev = [i for i in clean_all if i in handlers and i not in sent]
clean_todo = [i for i in clean_all if i not in handlers]
# ---- unsent old303 re-classified by the three mechanisms ----
unsent = sorted(old_ids - sent)
u_m1 = [i for i in unsent if i in regset]
u_m2 = [i for i in unsent if i in addids and i not in regset]
u_m3 = [i for i in unsent if i in rmids and i not in regset and i not in addids]
u_none = [i for i in unsent if i not in union]
print('SCAN ROOT =', ROOT)
print('=== message tables ===')
print('resp table: old=%d new=%d strict_superset=%s' % (len(old_ids), len(new_ids), old_ids <= new_ids))
print('=== M1 netFun (NetClient.ts direct dispatcher) ===')
print('netFun registrations = %d distinct=%d min=%d max=%d' % (len(reg_ids), len(regset), min(reg_ids), max(reg_ids)))
print('  reg in new(1064) = %d ; reg not in new = %s' % (len(regset & new_ids), sorted(regset - new_ids)))
print('  reg in old(303)  = %d' % len(regset & old_ids))
print('empty callbacks (netFun) = %s' % sorted(empty_ids))
print('=== M2 addEvent (EventCenter.emit fallback layer) ===')
print('addEvent(S2C_N) distinct = %d min=%d max=%d ; in old303 = %d' % (len(addids), min(addids), max(addids), len(addids & old_ids)))
print('=== M3 RECEIVE_MSG filter layer (window-approx) ===')
print('RECEIVE_MSG numeric S2C ids = %s ; in old303 = %s' % (sorted(rmids), sorted(rmids & old_ids)))
print('=== union / server state ===')
print('M1+M2+M3 union = %d ; in old303 = %d' % (len(union), len(union & old_ids)))
print('M1&M2 overlap = %s' % sorted(regset & addids))
print('handlers = %d ; captures s2c sent distinct = %d' % (len(handlers), len(sent)))
print('=== unsent old303 (%d) re-classified ===' % len(unsent))
print('  M1 netFun consumer = %d' % len(u_m1))
print('  M2 addEvent-only   = %d' % len(u_m2))
print('  M3 RECEIVE_MSG-only= %d' % len(u_m3))
print('  no consumer (all 3)= %d = %s' % (len(u_none), u_none))
print('=== protocol-level clean echo (req==resp 4 tables) ===')
print('M1 netFun layer clean  = %s' % clean_m1)
print('M2 addEvent layer clean= %s' % clean_m2)
print('  delivered (handler + s2c evidence) = %s' % clean_done)
print('  handler but no s2c evidence yet     = %s' % clean_noev)
print('  no handler yet (real todo)          = %s' % clean_todo)
assert len(reg_ids) == 121 and len(regset) == 121, 'M1 registration count drifted'
assert len(addids) == 737, 'M2 addEvent distinct count drifted'
assert old_ids <= new_ids, 'old resp table is not a subset of new'
assert clean_m2 == [62, 272, 373, 402, 498, 500, 642, 748], 'M2 clean-echo set drifted'
print('SELFCHECK OK')
if '--json' in sys.argv:
    out = sys.argv[sys.argv.index('--json') + 1]
    obj = {
        'resp_old': len(old_ids), 'resp_new': len(new_ids),
        'm1_netfun_registered': reg_ids, 'm1_empty_callbacks': sorted(empty_ids),
        'm2_addevent_ids': sorted(addids), 'm3_receive_msg_ids': sorted(rmids),
        'union_count': len(union), 'union_in_old303': len(union & old_ids),
        'm1_m2_overlap': sorted(regset & addids),
        'handlers': sorted(handlers), 'sent_s2c': sorted(sent),
        'unsent': unsent, 'unsent_m1': u_m1, 'unsent_m2': u_m2, 'unsent_m3': u_m3, 'unsent_no_consumer': u_none,
        'clean_m1': clean_m1, 'clean_m2': clean_m2, 'clean_all': clean_all,
        'clean_done': clean_done, 'clean_no_evidence': clean_noev, 'clean_todo': clean_todo,
    }
    open(out, 'w', encoding='utf-8').write(json.dumps(obj, ensure_ascii=False, indent=2))
    print('JSON ->', out)
