// Wire framing for the Hardtime game protocol.
//
// C2S (8-byte header, little endian):
//   0 int16  payloadLen + 6
//   2 int16  type (3 = protobuf, 5 = raw)
//   4 int16  msgId
//   6 int16  uuid (0 when no callback expected)
//   8        payload
//
// S2C (14-byte header, little endian) — verified against client
// SocketManager.onMessage: len>0 marks a payload, then buf.slice(14):
//   0  int32 len (payload present flag)
//   4  uint16 type (3 = pb)
//   6  uint16 msgId
//   8  uint16 uuid (echoed back for request/response correlation)
//   10 int32 code (>=0 success, <0 error)
//   14 payload

export interface C2SFrame {
  type: number;
  msgId: number;
  uuid: number;
  payload: Buffer;
}

export function parseC2S(buf: Buffer): C2SFrame {
  if (buf.length < 8) throw new Error(`short C2S frame (${buf.length} bytes)`);
  return {
    type: buf.readInt16LE(2),
    msgId: buf.readInt16LE(4),
    uuid: buf.readInt16LE(6),
    payload: buf.subarray(8),
  };
}

export function buildS2C(msgId: number, uuid: number, code: number, payload: Buffer): Buffer {
  const head = Buffer.alloc(14);
  head.writeInt32LE(payload.length === 0 ? 0 : payload.length + 12, 0);
  head.writeUInt16LE(3, 4);
  head.writeUInt16LE(msgId, 6);
  head.writeUInt16LE(uuid, 8);
  head.writeInt32LE(code, 10);
  return Buffer.concat([head, payload]);
}

export function describeC2S(f: C2SFrame): string {
  return `msg=${f.msgId} uuid=${f.uuid} type=${f.type} bytes=${f.payload.length} head=${f.payload.subarray(0, 24).toString('hex')}`;
}
