// tools/check-hot-login-extend.mjs
// 第 75 轮：S2C_49 VersionInfo 通道的双表端到端探针（只读、可复跑；check- 前缀，不被 regress.sh 收录）。
// 左侧走 OLD 表（proto/ + proto/msgmap.json）连旧表服务，右侧走 HOT 表（proto/hot/）连热更表服务：
//   1) HOT 侧必须收到可解码的 S2C_49，且版本数据里强化 7 维度 x 16 部位、套装 7 条、藏品卡片都在；
//   2) HOT 侧 S2C_49 必须出现在 S2C_4 之后（客户端靠它尾部 emit ENTER_GAME 关加载界面）；
//   3) HOT 侧全部 S2C 帧都能用热更表解码（decodeERR=0）；
//   4) OLD 侧行为完全不变：S2C_4 仍带 zbStrengLvs/zbStrengSuits/cards/cardsj，且**不出现** S2C_49。
// 用法：node tools/check-hot-login-extend.mjs
//   HOT_PORT=9100 HOT_HOST=192.168.1.36 可让热更会话走宿主 relay；OLD_PORT=19100 是旧表对照服。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const OLD_PORT = Number(process.env.OLD_PORT ?? 19100);
const OLD_HOST = process.env.OLD_HOST ?? '127.0.0.1';
const HOT_PORT = Number(process.env.HOT_PORT ?? 9100);
const HOT_HOST = process.env.HOT_HOST ?? '127.0.0.1';
const ROLE_ID = process.env.ROLE_ID ?? 'pmwfpcy8646b';
const STREN_WEIDUS = 7;
const STREN_PARTS = 16;

const oldRoot = protobuf.loadSync('proto/hot/gamepb.proto');
const oldMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const hotRoot = protobuf.loadSync('proto/hot/gamepb.proto');
const hotMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function c2sFrame(id, uuid, body) {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8);
  return b;
}

function table(root, map) {
  return {
    encReq(id, o) {
      const n = map.req[String(id)];
      if (!n || o === null) return Buffer.alloc(0);
      const t = root.lookupType(n);
      return Buffer.from(t.encode(t.fromObject(o)).finish());
    },
    dec(id, buf) {
      const n = map.resp[String(id)];
      if (!n) return { ok: false, err: 'NO_RESP_NAME id=' + id };
      let t;
      try { t = root.lookupType(n); } catch (e) { return { ok: false, err: 'NO_TYPE ' + n }; }
      try { return { ok: true, name: n, o: t.toObject(t.decode(buf), { longs: Number, defaults: false }) }; }
      catch (e) { return { ok: false, err: e.message }; }
    },
  };
}

// 登录序列与 tools/check-hot-client.mjs 一致：C2S_1{accId} 300ms → C2S_3{str:角色id} → 等 4s 收推送
async function session(host, port, tb, label, opts = {}) {
  return new Promise((resolve) => {
    const ws = new WebSocket('ws://' + host + ':' + port);
    const frames = [];
    let seq = 700;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try { ws.close(); } catch (e) {}
      resolve({ label, frames, connectErr: null });
    };
    ws.on('message', (raw) => {
      const b = Buffer.from(raw);
      frames.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), len: b.readInt32LE(0), payload: b.subarray(14) });
    });
    ws.on('error', (e) => { frames.push({ _err: e.message }); finish(); });
    ws.on('open', async () => {
      ws.send(c2sFrame(1, seq++, tb.encReq(1, { accId: 'test1' })));
      await wait(300);
      ws.send(c2sFrame(3, seq++, tb.encReq(3, { str: ROLE_ID })));
      await wait(300);
      // r314 Stage 1：S2C_49 改为冷启动门控（客户端单例 _init 才发 C2S_1344 ⇒ 才推 49）。
      // 探针模拟冷启动标记后等 49；重连语义反证见底部 hotReconnSess（不发 1344 ⇒ 0 帧 49）。
      const isHotTable = opts.hot === true;
      if (isHotTable && !opts.reconn) {
        ws.send(c2sFrame(1344, seq++, tb.encReq(1344, null)));
      }
      await wait(4200);
      finish();
    });
    setTimeout(finish, 6000);
  });
}

function report(sess, tb) {
  const bad = [];
  const rows = [];
  for (const f of sess.frames) {
    if (f._err) { bad.push('ws-error ' + f._err); continue; }
    const r = tb.dec(f.id, f.payload);
    if (!r.ok) bad.push('S2C_' + f.id + ' ' + r.err);
    rows.push('  S2C_' + f.id + ' uuid=' + f.uuid + ' bytes=' + f.payload.length + ' ' + (r.ok ? r.name + ' fields=' + Object.keys(r.o).length + ' OK' : 'DECODE_ERR'));
  }
  return { bad, rows };
}

const oldSess = await session(OLD_HOST, OLD_PORT, table(oldRoot, oldMap), 'old-svc@' + OLD_PORT);
const hotSess = await session(HOT_HOST, HOT_PORT, table(hotRoot, hotMap), 'hot-svc@' + HOT_PORT, { hot: true });
// r314 Stage 1 反证会话：重连语义（登录但不发 C2S_1344）⇒ 官服口径一个 S2C_49 都不发。
const hotReconnSess = await session(HOT_HOST, HOT_PORT, table(hotRoot, hotMap), 'hot-reconn@' + HOT_PORT, { hot: true, reconn: true });
const oldTb = table(oldRoot, oldMap);
const hotTb = table(hotRoot, hotMap);
const oldRep = report(oldSess, oldTb);
const hotRep = report(hotSess, hotTb);

console.log('== OLD 表会话 ' + oldSess.label + ' ==');
console.log(oldRep.rows.join('\n'));
console.log('');
console.log('== HOT 表会话 ' + hotSess.label + ' ==');
console.log(hotRep.rows.join('\n'));
console.log('');

const out = [];
function chk(name, cond, detail) {
  out.push((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : ''));
  return cond;
}

// ---- HOT 侧 ----
const hotIds = hotSess.frames.filter((f) => !f._err).map((f) => f.id);
const hotIdx4 = hotIds.indexOf(4);
const hotIdx49 = hotIds.indexOf(49);
const f49 = hotSess.frames.find((f) => f.id === 49);
const d49 = f49 ? hotTb.dec(49, f49.payload) : null;
const vdl = d49 && d49.ok ? d49.o.versionDataList : null;
const vd = vdl && vdl.length ? vdl[0] : null;
const vdi = vd ? vd.verDataInfo : null;
const lvs = vdi && vdi.zbStrengLvs ? vdi.zbStrengLvs : [];
let chkHot = true;
chkHot = chk('HOT_S2C_4_PRESENT', hotIdx4 >= 0, 'idx=' + hotIdx4) && chkHot;
chkHot = chk('HOT_S2C_49_PRESENT', hotIdx49 >= 0, 'idx=' + hotIdx49) && chkHot;
chkHot = chk('HOT_S2C_49_AFTER_S2C_4', hotIdx49 > hotIdx4, 'idx4=' + hotIdx4 + ' idx49=' + hotIdx49) && chkHot;
chkHot = chk('HOT_S2C_49_ONCE', hotIds.filter((i) => i === 49).length === 1, 'count=' + hotIds.filter((i) => i === 49).length) && chkHot;
chkHot = chk('HOT_S2C_49_DECODE', !!(d49 && d49.ok), d49 ? (d49.ok ? d49.name : d49.err) : 'absent') && chkHot;
// 第 146 轮：versionDataList 从 1 条扩为 2 条（verNum 0 经典真实数据 + verNum 1 TBC 占位壳，
// 两者都携带 xunLianYingInfo / cards / 强化 / 篝火，避免客户端逐条目初始化时解引用 undefined）。
chkHot = chk('HOT_VERSIONDATALIST_2', !!vdl && vdl.length === 2, 'len=' + (vdl ? vdl.length : 'null')) && chkHot;
const vd1 = vdl && vdl[1];
const vdi1 = vd1 ? vd1.verDataInfo : null;
chkHot = chk('HOT_VERSIONDATALIST_VER1', !!vd && Number(vd.verNum) === 0 && !!vd1 && Number(vd1.verNum) === 1, 'ver=' + (vd ? vd.verNum : 'null') + ',' + (vd1 ? vd1.verNum : 'null')) && chkHot;
chkHot = chk('HOT_VER1_SHELL_SAFE', !!vdi1 && Array.isArray(vdi1.cards) && vdi1.cards.length > 0 && Array.isArray(vdi1.cardsj) && vdi1.cardsj.length > 0 && (vdi1.zbStrengLvs || []).length === STREN_WEIDUS && (vdi1.gouHuoInfo?.gouhuoSkill || []).length >= 1 && vdi1.xunLianYingInfo !== undefined, 'cards=' + (vdi1?.cards?.length) + ' lvs=' + (vdi1?.zbStrengLvs?.length) + ' gouhuo=' + (vdi1?.gouHuoInfo?.gouhuoSkill?.length)) && chkHot;
chkHot = chk('HOT_VERNUM_ZERO', !!vd && Number(vd.verNum) === 0, 'verNum=' + (vd ? vd.verNum : 'null')) && chkHot;
chkHot = chk('HOT_ZBSTRENGLVS_7x16', lvs.length === STREN_WEIDUS && lvs.every((x) => (x.lvs || []).length === STREN_PARTS),
  'outer=' + lvs.length + ' inner=' + lvs.map((x) => (x.lvs || []).length).join(',') + ' weidu=' + lvs.map((x) => x.weidu).join(',')) && chkHot;
chkHot = chk('HOT_ZBSTRENGSUITS_7', !!vdi && (vdi.zbStrengSuits || []).length === STREN_WEIDUS,
  'len=' + (vdi ? (vdi.zbStrengSuits || []).length : 'null')) && chkHot;
chkHot = chk('HOT_CARDS_ARRAY', !!vdi && Array.isArray(vdi.cards), 'type=' + (vdi ? typeof vdi.cards : 'null')) && chkHot;
chkHot = chk('HOT_CARDSJ_PRESENT', !!vdi && vdi.cardsj !== undefined, 'entries=' + (vdi && vdi.cardsj ? Object.keys(vdi.cardsj).length : 'null')) && chkHot;
chkHot = chk('HOT_DECODE_ERR_ZERO', hotRep.bad.length === 0, hotRep.bad.join(';')) && chkHot;
// r314 Stage 1 反证：不发 1344 的连接（重连语义）必须收不到 49 —— 这是本轮修的行为本体。
const reconnIds = hotReconnSess.frames.filter((f) => !f._err).map((f) => f.id);
chkHot = chk('HOT_RECONN_NO_S2C_49', reconnIds.indexOf(49) < 0, 'count=' + reconnIds.filter((i) => i === 49).length) && chkHot;
chkHot = chk('HOT_RECONN_S2C_4_PRESENT', reconnIds.indexOf(4) >= 0, 'idx=' + reconnIds.indexOf(4)) && chkHot;

// ---- OLD 侧：行为必须与切表前一致 ----
const f4o = oldSess.frames.find((f) => f.id === 4);
const d4o = f4o ? oldTb.dec(4, f4o.payload) : null;
const o4 = d4o && d4o.ok ? d4o.o : {};
const oldIds = oldSess.frames.filter((f) => !f._err).map((f) => f.id);
let chkOld = true;
chkOld = chk('OLD_S2C_4_PRESENT', !!(d4o && d4o.ok), d4o ? (d4o.ok ? d4o.name : d4o.err) : 'absent') && chkOld;
chkOld = chk('OLD_S2C_4_ZBSTRENGLVS_7x16', Array.isArray(o4.zbStrengLvs) && o4.zbStrengLvs.length === STREN_WEIDUS && o4.zbStrengLvs.every((x) => (x.lvs || []).length === STREN_PARTS),
  'outer=' + (Array.isArray(o4.zbStrengLvs) ? o4.zbStrengLvs.length : 'null')) && chkOld;
chkOld = chk('OLD_S2C_4_ZBSTRENGSUITS_7', Array.isArray(o4.zbStrengSuits) && o4.zbStrengSuits.length === STREN_WEIDUS,
  'len=' + (Array.isArray(o4.zbStrengSuits) ? o4.zbStrengSuits.length : 'null')) && chkOld;
chkOld = chk('OLD_S2C_4_CARDS', Array.isArray(o4.cards) && Array.isArray(o4.cardsj), 'cards=' + (Array.isArray(o4.cards) ? o4.cards.length : 'null')) && chkOld;
chkOld = chk('OLD_NO_S2C_49', oldIds.indexOf(49) < 0, 'ids=' + oldIds.join(',')) && chkOld;

console.log(out.join('\n'));
const ok = chkHot && chkOld;
console.log('');
console.log('hot decodeERR=' + hotRep.bad.length + ' old decodeERR=' + oldRep.bad.length + ' hot frames=' + hotIds.length + ' old frames=' + oldIds.length);
console.log('VERDICT=' + (ok ? 'HOT_VERSIONINFO_CHANNEL_OK' : 'HOT_VERSIONINFO_CHANNEL_BLOCKED'));
process.exit(ok ? 0 : 1);
