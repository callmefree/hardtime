// C2S_62 / 402 / 498 / 500 / 642 / 748 回显回归探针（EventCenter.emit 回退层消费者）。
// 1.0.482 热更客户端：这 6 个号不在 netFun 注册表，UI 经 EventProxy.addEvent(S2C_N, cb) 订阅。
// req/resp 四表同名：62 = Id2Msg{str1,str2}、402/498/748 = IntMsg{it}、500/642 = IdMsg{str}。
// 改前无 handler → GENERIC_RESP 兜底回全零包（合法请求值被吞）。
// 新 handler：合法请求值原样回显；缺值路径回「零值非空帧」（不是空 ack）——
//   addEvent 层回调直接解引用 body 且无守卫，空 ack 会让 body=null 触发 TypeError。
// 第 218 轮起 62 不再是纯回显：两件装备的真互换 + 扣 ConstantData.InheritanceCostBM，非法 uuid 回 code=-1 + 零值帧。
// 第 219 轮起 402 只回 1/0：1 = 确认取消托管（服务端没有托管会话，见 docs/echo-facade-audit.md），其它值归一成 0。
// PORT 默认 9100（tools/regress.sh 原样跑）；设 PORT=19100 指向隔离服务。
// TALENT_STRICT=1（regress.sh 共用）或 S2C_ADDEVENT_STRICT=1 时强制断言新行为。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = Number(process.env.PORT ?? 9100);
const STRICT = process.env.TALENT_STRICT === '1' || process.env.S2C_ADDEVENT_STRICT === '1';
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const t = root.lookupType(msgmap.resp[String(id)]);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};

const ws = new WebSocket('ws://127.0.0.1:' + PORT);
const frames = [];
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  frames.push({ id: b.readUInt16LE(6), len: b.readInt32LE(0), code: b.readInt32LE(10), payload: b.subarray(14) });
});
let seq = 900;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); return wait(300); };
const take = (id) => frames.find((f) => f.id === id) ?? null;
const results = [];

async function checkEcho(label, id, body, expected, expectCode = 0) {
  frames.length = 0;
  await send(id, body);
  await wait(250);
  const f = take(id);
  if (!f) { results.push([label, false, 'no S2C_' + id + ' frame']); return; }
  if (f.len === 0) { results.push([label, false, 'empty ack, expected payload']); return; }
  let got;
  try { got = dec(id, f.payload); } catch (e) { results.push([label, false, 'decode: ' + e.message]); return; }
  if (STRICT) {
    const fieldsOk = Object.entries(expected).every(([k, v]) => got[k] === v);
    const ok = fieldsOk && f.code === expectCode;
    results.push([label, ok, 'code=' + f.code + ' ' + JSON.stringify(got) + (ok ? '' : ' expected code=' + expectCode + ' ' + JSON.stringify(expected))]);
  } else {
    results.push([label, true, 'compat ' + JSON.stringify(got)]);
  }
}

// 缺值路径必须回「零值非空帧」：len>0 且解码后字段为类型零值。
// 若误用 ctx.ack（空 ack，len=0）则 STRICT 下失败 —— 这正是防呆点。
async function checkZero(label, id, body, zero) {
  frames.length = 0;
  await send(id, body);
  await wait(250);
  const f = take(id);
  if (!f) { results.push([label, false, 'no frame']); return; }
  if (f.len === 0) { results.push([label, false, 'empty ack (body=null 会崩回调), expect zero non-empty frame']); return; }
  let got;
  try { got = dec(id, f.payload); } catch (e) { results.push([label, false, 'decode: ' + e.message]); return; }
  if (STRICT) {
    const ok = Object.entries(zero).every(([k, v]) => got[k] === v);
    results.push([label, ok, 'len=' + f.len + ' ' + JSON.stringify(got) + (ok ? '' : ' expected ' + JSON.stringify(zero))]);
  } else {
    results.push([label, true, 'compat len=' + f.len]);
  }
}

/** 拒绝路径：取 expectFrameId 帧，断言 code=expectCode 且（500 这类无 resp 的号）body 为空。 */
async function checkReject(label, id, body, expectFrameId, expectCode = -1) {
  frames.length = 0;
  await send(id, body);
  await wait(250);
  const f = take(expectFrameId);
  if (!f) { results.push([label, false, 'no S2C_' + expectFrameId + ' frame']); return; }
  const ok = f.code === expectCode;
  results.push([label, ok, 'frame=' + expectFrameId + ' code=' + f.code + (ok ? '' : ' expected ' + expectCode)]);
}

await new Promise((r) => ws.on('open', r));
await send(1, { accId: 'test1' });
await send(3, { str: 'pmwfpcy8646b' });
await wait(700);

// —— 合法请求值原样回显（改前 generic 全零包会吞掉原值，这是核心区分点）——
// 62 自第 218 轮起是真互换：不存在的 uuid 必须回 code=-1 + 零值非空帧（不能回显请求值，否则客户端会本地互换）
await checkEcho('62 bogus uuids -> -1 zero frame', 62, { str1: 'abc', str2: 'def' }, { str1: '', str2: '' }, -1);
// 402 自第 219 轮起只回 1/0：1 = 确认取消托管，0 = 设置已保存（不取消），其它值归一成 0
await checkEcho('402 it=1 (取消托管确认)', 402, { it: 1 }, { it: 1 });
await checkEcho('402 it=0 (设置已保存, 不取消)', 402, { it: 0 }, { it: 0 });
await checkEcho('402 foreign it=7 -> 0', 402, { it: 7 }, { it: 0 });
// 第 20Q 轮起 498/500 从「纯回显」升级为「真领取」（尊享每日/每周、礼包免费档）：
// 未知档位/未激活/重复领取必须拒绝 —— 498 走 ErrorMsg(20) code=-1（客户端 getPanelReward 判 code 后 return），
// 500 走 code=-1 空体（getReward1 里 0!=t 直接 return，不会解引用 body）。
await checkReject('498 未激活/未知档 -> ErrorMsg -1', 498, { it: 10004 }, 20);
// 748 自第228轮起是真捐献：回帧 it = 当前真实捐献百分比（不是回显），故先读 746 的 donate 基线再比对。
{
  frames.length = 0;
  await send(746, null);
  await wait(250);
  const f746 = take(746);
  let donate0 = 0;
  try { donate0 = Number((f746 && dec(746, f746.payload) || {}).donate ?? 0) || 0; } catch { donate0 = 0; }
  frames.length = 0;
  await send(748, { it: 1 });
  await wait(300);
  const f748 = take(748);
  let got = -1;
  try { got = Number((f748 && dec(748, f748.payload) || {}).it ?? -1); } catch { got = -1; }
  const ok = !!f748 && f748.code === 0 && (got === donate0 || got === donate0 + 1) && got >= 0 && got <= 100;
  results.push(['748 回真实捐献进度（基线 ' + donate0 + '）', ok, 'code=' + (f748 && f748.code) + ' it=' + got]);
}
await checkReject('500 未知/非免费礼包 -> code -1 空体', 500, { str: '1001' }, 500);
// 642 自第228轮起诚实拒绝（无战斗日志生产方）：code=-1 + 空串，绝不回显请求 id。
await checkEcho('642 rid9 -> -1 无回放', 642, { str: 'rid9' }, { str: '' }, -1);

// —— 缺值 / 错字段：回零值非空帧，保护 addEvent 层无守卫回调不因 body=null 崩 ——
await checkZero('62 null', 62, null, { str1: '', str2: '' });
await checkZero('402 null', 402, null, { it: 0 });
await checkZero('498 foreign key', 498, { intValue: 7 }, { it: 0 });
await checkZero('748 null', 748, null, { it: 0 });
await checkReject('500 null -> code -1 空体', 500, null, 500);
await checkEcho('642 foreign key -> -1', 642, { it: 3 }, { str: '' }, -1);

const ok = results.every((r) => r[1]);
for (const [l, s, d] of results) console.log((s ? 'ok   ' : 'FAIL ') + l + ' :: ' + d);
console.log(ok ? 'PASS s2c-addevent' : 'FAIL s2c-addevent');
ws.close();
process.exit(ok ? 0 : 1);
