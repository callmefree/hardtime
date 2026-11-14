import { WebSocketServer } from 'ws';
const wss = new WebSocketServer({ port: 9100, host: '0.0.0.0' });
const ts = () => new Date().toISOString().slice(11, 23);
wss.on('connection', (ws, req) => {
  console.log(ts(), 'CONNECT', req.url, req.socket.remoteAddress);
  ws.on('message', (d) => {
    const b = Buffer.from(d);
    const len = b.readInt16LE(0), type = b.readInt16LE(2), msg = b.readInt16LE(4), uuid = b.readInt16LE(6);
    console.log(ts(), `FRAME len=${len} type=${type} msg=${msg} uuid=${uuid} bytes=${b.length} head=${b.subarray(0, 16).toString('hex')}`);
  });
  ws.on('close', () => console.log(ts(), 'CLOSE'));
  ws.on('error', (e) => console.log(ts(), 'ERR', e.message));
});
console.log('probe ws listening 9100');
