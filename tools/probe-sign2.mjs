import { WebSocket } from 'ws';
import { readFileSync } from 'node:fs';
import { decodeResp, encodeAs, reqName } from '../server/src/core/proto.ts';
const frame=(id,uuid,obj)=>{const b0=obj===null?Buffer.alloc(0):Buffer.from(encodeAs(reqName(id)??'',obj));const b=Buffer.alloc(8+b0.length);b.writeInt16LE(b0.length+6,0);b.writeInt16LE(3,2);b.writeInt16LE(id,4);b.writeInt16LE(uuid,6);b0.copy(b,8);return b};
const ws=new WebSocket('ws://127.0.0.1:9100');
ws.on('message',(raw)=>{const b=Buffer.from(raw);const s=b.readInt32LE(0),id=b.readUInt16LE(6),code=b.readInt32LE(10);const pl=s>0?b.subarray(14):Buffer.alloc(0);let d=null;try{d=decodeResp(id,pl)}catch{}
 if(id===731)console.log('731',JSON.stringify({days:d?.loginDays,dif:d?.difday,canDaily:d?.awards?.filter(a=>a.state===2).length,canTotal:d?.leiJiAwards?.filter(a=>a.state===2).length}));
 if(id===732)console.log('732',JSON.stringify(d));
 if(id===20)console.log('ERR',JSON.stringify(d));});
const st=(ms)=>new Promise(r=>setTimeout(r,ms));
ws.on('open',async()=>{
 ws.send(frame(1,1,{accId:'test1',token:'',svrId:'',pid:'xgame',ver:'',via:'',os:'Android',deviceID:'',devicetype:''}));
 await st(300);
 const role=JSON.parse(readFileSync('/workspace/hardtime/server/data/world.json','utf8')).players[0];
 ws.send(frame(3,2,{str:role.id})); await st(500);
 ws.send(frame(731,3,null)); await st(300);
 ws.send(frame(732,4,{strValue:'1',intValue:1})); await st(500);  // 累计第 3 天
 ws.send(frame(732,5,{strValue:'2',intValue:0})); await st(500);  // 每日第 2 天
 ws.send(frame(731,6,null)); await st(300);
 const r2=JSON.parse(readFileSync('/workspace/hardtime/server/data/world.json','utf8')).players[0];
 console.log('saved',r2.loginDays,r2.signClaimed,r2.signTotalClaimed);
 ws.close();process.exit(0);});
setTimeout(()=>{console.log('timeout');process.exit(1)},9000);
