import { loadGamePb } from './pb.mjs';
const ns = loadGamePb();
const names = Object.keys(ns);
console.log('types:', names.length);
console.log('sample:', names.slice(0, 10).join(', '));
const T = ns.LoginAuthReq;
const msg = T.create({ accId: 'acc-1', token: 'tok', svrId: '1', pid: '1001', ver: '115',
  via: 'tap', os: 'android', deviceID: 'dev-abc', verFlg: '1', devicetype: '2' });
const buf = T.encode(msg).finish();
console.log('bytes:', buf.length, Buffer.from(buf).toString('hex'));
console.log('roundtrip:', JSON.stringify(T.toObject(T.decode(buf), { defaults: false })));
console.log('field meta?', Object.keys(T).slice(0, 10));
