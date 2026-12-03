import { readServerSource } from './lib/server-src.mjs';
// tools/check-empty-payload.mjs — 第 222 轮：code=0 且载荷 0 字节（客户端 body=null）的审计与回归守门。
// 用法：
//   node tools/check-empty-payload.mjs                              # 静态守门，无需起服
//   TABLE=hot PORT=9100 node tools/check-empty-payload.mjs --e2e    # 425 无可领档位不再发 0 字节帧
// 背景：proto3 下「整体取默认值」（全空 repeated / 空串 / 0）编码为 0 字节，frame 的 len 写 0，
// 客户端 SocketManager 见 len=0 把 body 置 null；若 code 又是 0，客户端会按成功去解引用 body 而崩。
// 425（无可领档位）就是这么把 MeiRiRenWuDlg.getPanelReward 打成 TypeError 的，第 222 轮已改成拒绝帧，
// 并在 ctx.send / ctx.push 里加了 EMPTY0 审计（EMPTY0_GUARD=1 时才把 code 降级成 -1）。
// 同轮由 EMPTY0 审计在验收流量里抓出并修掉的同类点：983（符文列表空）、1911（烤肉随从队伍恒空）、
// 1920（无可领收益）、1922（当日买体力 0 次时 IntMsg{it:0} 也是 0 字节）。
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const SRC = readServerSource();
const LINES = SRC.split('\n');

/* ---------- ① 静态守门：字面量「全空 repeated + code=0」只允许两类豁免 ---------- */
// 第一类「未登录兜底帧」（第 222 轮教训）：handler 开头 if (!p) 分支，只有 ctx.player 为 null 才可达。
// 真实客户端登录后才发这些请求，故现网不可达；但 check-mota / check-bfscene / check-hjzc 等探针
// 专门构造未登录连接，断言「结构合法兜底：code=0 且 d 可解码」。第 222 轮曾把这 14 处改成
// S2C_20 code=-1，直接打红 mota/bfscene/hjzc 等 7 项验收，故回退——改这里之前先 grep 探针的「未登录」断言。
const UNLOGGED = new Map([
  ['1420', '运镖/魔塔广播：if (!p || !st) 兜底'], ['1164', '魔塔击杀榜：if (!p) 兜底'],
  ['1837', '世界 Boss 助战队伍：if (!p) 兜底'], ['1838', '世界 Boss 助战候选：if (!p) 兜底'],
  ['1832', '世界 Boss 挑战日志：if (!p) 兜底'], ['1793', '世界 Boss 商店：if (!p) 兜底'],
  ['1141', '战场任务：if (!p) 兜底'], ['1148', '战场搭子：if (!p) 兜底'],
  ['1149', '战场队伍：if (!p) 兜底'], ['1152', '战场战报：if (!p) 兜底'],
  ['1155', '战场信息：if (!p) 兜底'], ['1159', '战场位置：if (!p) 兜底'],
  ['2091', '幻境主城任务：if (!p) 兜底'], ['552', '银行页列表：if (!p) 兜底'],
]);
// 第二类「无人解引用」：客户端先判 e 或根本没有 S2C 消费点。
const ALLOW = new Map([
  ['169', 'RecordsList 空记录：AuctionManager 的 addEvent 先判 e 再解引用，null 安全'],
  ['55', 'PickMsg 空 uuid：客户端没有 S2C_55 消费点，只在 MessageProto 枚举里'],
]);
const hits = [];
const re = /ctx\.send\((\d+),\s*\{([^{}]*)\},\s*0,\s*uuid\)/g;
for (let i = 0; i < LINES.length; i++) {
  re.lastIndex = 0;
  const m = re.exec(LINES[i]);
  if (!m) continue;
  const fields = m[2].split(',').map((s) => s.trim()).filter(Boolean);
  if (!fields.length) continue;
  if (!fields.every((f) => /^[A-Za-z_$][\w$]*:\s*\[\]$/.test(f))) continue;
  const guard = LINES.slice(Math.max(0, i - 3), i + 1).join(' ');
  hits.push({ line: i + 1, id: m[1], body: m[2].replace(/\s+/g, ' ').trim(), unlogged: /!p\b/.test(guard) });
}
const unexpected = hits.filter((h) => !ALLOW.has(h.id) && !UNLOGGED.has(h.id));
t('全空 repeated + code=0 字面量发送点只剩 169/55 + 14 处未登录兜底', unexpected.length === 0, unexpected.map((h) => h.id + '@' + h.line).join(' '));
for (const h of hits) console.log('  allow ' + h.id + ' @' + h.line + ' {' + h.body + '}' + (h.unlogged ? ' [unlogged]' : ''));
t('豁免清单 16 处全部在位（169/55 + 14 处未登录兜底）', hits.length === ALLOW.size + UNLOGGED.size, 'hits=' + hits.map((h) => h.id).join(','));
const strayUnlogged = hits.filter((h) => UNLOGGED.has(h.id) && !h.unlogged);
t('14 处未登录兜底必须真的在 if (!p) 分支里', strayUnlogged.length === 0, strayUnlogged.map((h) => h.id + '@' + h.line).join(' '));
const realUnlogged = hits.filter((h) => UNLOGGED.has(h.id)).map((h) => h.id).sort().join(',');
t('未登录兜底号清单未漂移', realUnlogged === [...UNLOGGED.keys()].sort().join(','), realUnlogged);
t('425 不在豁免清单里（它必须回拒绝帧）', !hits.some((h) => h.id === '425'));

/* ---------- ② 425 回归断言 ---------- */
t('425 不再发 {strs: []} code=0', !/ctx\.send\(425,\s*\{\s*strs:\s*\[\]\s*\},\s*0,/.test(SRC));
t('425 无可领档位走拒绝帧', /r\.granted\.length === 0/.test(SRC) && /nothing-claimable/.test(SRC));
t('425 成功分支仍发真实档位', /ctx\.send\(425, \{ strs: r\.granted \}, 0, uuid\)/.test(SRC));

/* ---------- ②b 同族空载荷：983 / 1911 / 1920 / 1922（客户端都会解引用 body） ---------- */
t('983 符文列表为空时回 -1', /if \(body\.list\.length === 0\) \{[\s\S]{0,160}ctx\.send\(983, \{ list: \[\] \}, -1, uuid\)/.test(SRC));
t('1911 随从队伍恒空时回 -1', /const has = Array\.isArray\(body\.SuiCongTeamInfo\) && body\.SuiCongTeamInfo\.length > 0;[\s\S]{0,80}ctx\.send\(1911, body, has \? 0 : -1, uuid\)/.test(SRC));
t('1920 无可领收益时回 -1', /const ids = krHarvestIds\(p\);\s*ctx\.send\(1920, \{ strs: ids \}, ids\.length > 0 \? 0 : -1, uuid\)/.test(SRC));
t('1916 推 1920 也按空列表降级', /ctx\.push\(1920, \{ strs: hids \}, hids\.length > 0 \? 0 : -1\)/.test(SRC));
t('1922 买体力 0 次时回 -1（handler）', /const buy = krBuyInfo\(p\);\s*ctx\.send\(1922, buy, buy\.it > 0 \? 0 : -1, uuid\)/.test(SRC));
t('1922 买体力推送同样降级', /const buy = krBuyInfo\(p\);\s*ctx\.push\(1922, buy, buy\.it > 0 \? 0 : -1\)/.test(SRC));
/* ---------- ②c 幻境队伍空名单：944 / 947（第 222 轮，由 EMPTY0 审计在验收流量里抓出） ---------- */
// HuanJingTiaoZhanDlg.updateTeamData(t,e) 里是 "0==t && (this.teamDatas = e.players)"，空队伍时
// pkTeamPayload 的四个 repeated 全空 ⇒ 0 字节 ⇒ body=null ⇒ 0==t 成立时解引用 null 崩。
t('944 空队伍回 -1', /const body944 = pkTeamPayload\(p, pkHjKey\(type\)\);\s*ctx\.send\(944, body944, body944\.players\.length > 0 \? 0 : -1, uuid\)/.test(SRC));
t('947 移出最后一人回 -1', /const body947 = pkTeamPayload\(p, pkHjKey\(type\)\);\s*ctx\.send\(947, body947, ok && body947\.players\.length > 0 \? 0 : -1, uuid\)/.test(SRC));

/* ---------- ③ EMPTY0 审计挂载点 ---------- */
t('ctx.send 挂 EMPTY0 审计', /code === 0 && payload\.length === 0\) code = noteEmpty0\(msgId, 'send'/.test(SRC));
t('ctx.push 挂 EMPTY0 审计', /code === 0 && payload\.length === 0\) code = noteEmpty0\(msgId, 'push'/.test(SRC));
t('ctx.ack 不受影响（成功即空帧是既有语义）', /ack\(msgId: number, uuid = 0\) \{[\s\S]{0,260}?buildS2C\(msgId, uuid, 0, Buffer\.alloc\(0\)\)/.test(SRC));
t('EMPTY0 默认不降级（只在 EMPTY0_GUARD=1 时）', /process\.env\.EMPTY0_GUARD === '1'/.test(SRC));

/* ---------- ④ e2e：425 无可领档位不得发 0 字节帧 ---------- */
if (process.argv.includes('--e2e')) {
  const { default: WebSocket } = await import('ws');
  const { default: protobuf } = await import('protobufjs');
  const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
  const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
  const PORT = Number(process.env.PORT ?? 9100);
  const HOST = process.env.HOST ?? '127.0.0.1';
  const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const root = protobuf.loadSync(DIR + 'gamepb.proto');
  const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
  const ME = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.accountId === 'test1');
  if (!ME) { console.log('FAIL empty-payload-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }
  const frame = (id, uuid, body) => {
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
    Buffer.from(body).copy(b, 8); return b;
  };
  const enc = (id, o) => {
    const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0);
    const ty = root.lookupType(n); try { return Buffer.from(ty.encode(ty.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
  };
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const got = [];
  const opened = await new Promise((res) => { ws.on('open', () => res(true)); ws.on('error', () => res(false)); });
  if (!opened) { console.log('FAIL empty-payload-e2e (cannot connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    got.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), payload: b.length - 14 });
  });
  let seq = 9700;
  const send = async (id, o, wait = 0) => { ws.send(frame(id, seq++, enc(id, o))); if (wait) await sleep(wait); };
  await send(1, { accId: 'test1' }, 50); await send(3, { str: ME.id }, 0);
  for (let b = 1; b <= 8; b++) await send(8, { it: b }, 0);
  const t0 = Date.now();
  while (Date.now() - t0 < 4000 && !got.some((f) => f.id === 4)) await sleep(40);
  t('登录成功 S2C_4 code=0', got.some((f) => f.id === 4 && f.code === 0), 'frames=' + got.length);
  got.length = 0;
  await send(425, { it: 1 }, 120);    // 可能一次领完当日全部达标档
  await send(425, { it: 1 }, 120);    // 再领：应无可领
  await send(425, { it: 2 }, 120);
  await send(425, { it: 2 }, 120);
  await send(425, { it: 3 }, 120);    // 非法档位类型
  await sleep(300);
  const f425 = got.filter((f) => f.id === 425);
  const f20 = got.filter((f) => f.id === 20);
  const bad425 = f425.filter((f) => f.payload === 0 && f.code === 0);
  t('无 code=0 且 0 字节的 S2C_425', bad425.length === 0, 'bad=' + bad425.length + ' of ' + f425.length);
  t('425 成功帧都带 payload', f425.filter((f) => f.code === 0).every((f) => f.payload > 0), JSON.stringify(f425));
  t('无可领/非法档位回拒绝帧 code=-1', f20.some((f) => f.code === -1), 'n20=' + f20.length + ' ' + JSON.stringify(f20));
  got.length = 0;
  await send(424, null, 200);
  t('拒绝后连接仍可用（424 面板可拉）', got.some((f) => f.id === 424 && f.code === 0 && f.payload > 0), JSON.stringify(got.slice(0, 4)));
  got.length = 0;
  await send(169, null, 200);
  const f169 = got.filter((f) => f.id === 169);
  t('169 仍是 code=0 空载荷（白名单口径未漂移）', f169.some((f) => f.code === 0 && f.payload === 0), JSON.stringify(f169));
  // 同族空载荷：983/1911/1920/1922 里任何一个都不许出现「code=0 且 0 字节」
  got.length = 0;
  await send(983, { str: '99999' }, 120);   // 不存在的技能 id -> fwRowsOfSkill 为空
  await send(1911, null, 120);              // 随从队伍本轮恒空
  await send(1920, null, 120);              // 无烤位/无可领时 strs 为空
  await send(1922, null, 120);              // 当日买体力 0 次时 it=0
  await sleep(300);
  const fam = [983, 1911, 1920, 1922];
  const fFam = got.filter((f) => fam.includes(f.id));
  t('983/1911/1920/1922 都有回帧', fam.every((id) => fFam.some((f) => f.id === id)), JSON.stringify(fFam));
  t('983/1911/1920/1922 无 code=0 且 0 字节帧', fFam.every((f) => !(f.code === 0 && f.payload === 0)), JSON.stringify(fFam));
  ws.close();
}

console.log('EMPTY_PAYLOAD ' + (fail ? 'FAIL' : 'OK') + ' pass=' + pass + ' fail=' + fail + (process.argv.includes('--e2e') ? ' mode=e2e' : ' mode=static'));
process.exit(fail ? 1 : 0);