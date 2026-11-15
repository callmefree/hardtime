import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const DIR = 'proto/hot/';
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json','utf8'));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const rows = readFileSync('captures/traffic-guild-sync-m4.jsonl','utf8').trim().split(chr(10)).filter(Boolean).map(JSON.parse);
function chr(n){return String.fromCharCode(n);}
let ok=0, fail=0;
for (const r of rows){
  const tname = msgmap.resp[String(r.msgId)];
  if(!tname){ console.log('  NO_RESP_TYPE mid='+r.msgId); fail++; continue; }
  const t = root.lookupType(tname);
  const buf = Buffer.from(r.hex,'hex');
  let dec;
  try { dec = t.decode(buf); } catch(e){ console.log('  DECODE_ERR mid='+r.msgId+' '+e.message); fail++; continue; }
  const obj = t.toObject(dec,{longs:Number,defaults:false});
  const re = Buffer.from(t.encode(t.create(obj)).finish()).toString('hex');
  const roundtrip = re === r.hex;
  const d = r.data || {};
  let keyOk = true;
  if(r.msgId===233) keyOk = (obj.guildId||'')===(d.guildId||'') && Number(obj.count||0)===Number(d.count||0);
  if(r.msgId===240||r.msgId===250||r.msgId===253){
    const idsA=(obj.list||[]).map(x=>x.id), idsB=(d.list||[]).map(x=>x.id);
    keyOk = JSON.stringify(idsA)===JSON.stringify(idsB);
  }
  if(roundtrip && keyOk) ok++; else { console.log('  MISMATCH mid='+r.msgId+' roundtrip='+roundtrip+' keyOk='+keyOk+' re='+re.slice(0,40)); fail++; }
}
console.log('DECODE_MATCH '+ok+'/'+rows.length+' (roundtrip + key-field equality)');
process.exit(fail?1:0);