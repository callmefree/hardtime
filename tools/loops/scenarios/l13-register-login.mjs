// L13 注册→登录→建角→进 m1001（Batch 16A 通用登录入口的端到端主循环）。
//
// 客户端依据：
//  - 登录界面（loginTest 场景 + Patch L）点「登录」→ __htLogin → POST /api/account/login，
//    通过后才走原 onEnterGame（写 PlatformManager.accountId → enterScene(main)）；
//  - main 场景的 LoadingUI.onLoad 连 WS 并 loginPreCheck()（NetClient.loginCheckReq → C2S_1），
//    回 S2C_1 后 LoginManager.enterRoleDlg 按 selectedRoleList 长度决定 HomeEnterDlg/CreateRolesDlg
//    （client-hot/LoginManager.ts:102-106，Patch L 已去掉 Patch K 的自动选角）。
//
// 本循环断言的是「通用包一个包、各自注册」这条链路：注册新号 → 用该号登录 → 建第一个角色 → 进 m1001。
import { MpClient, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitWorld } from '../lib.mjs';

export const meta = {
  id: 'L13',
  title: '注册→登录→建角→进 m1001（通用包入口）',
  fixtures: ['world 副本（run.mjs）'],
};

// 注意：注册账号只允许 3-16 位字母数字（server/src/core/accounts.ts 的 ACC_ID_RE），
// 下划线不行 —— 这是本批故意收紧的规则，写死在这里防止以后有人拿测试号名去测真实格式。
const ACC = 'loopsl13';
const PW = 'loopspw16a';
const MAP = 'm1001';

// 红线：票据不得进日志/报告。这里只把响应体里的 ticket 值打码，仍保留 ok/code/accId 便于排查。
const redactTicketText = (s) => String(s ?? '').replace(/"ticket"\s*:\s*"[0-9a-f]{64}"/g, '"ticket":"<redacted>"');

async function apiPost(port, path, body) {
  const r = await fetch(`http://127.0.0.1:${port}/api/account/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json, text };
}

export async function run(env) {
  const tr = tracker();

  // ① 注册（新账号，与真机点「注册」按钮同一条接口）
  const reg = await apiPost(env.port, 'register', { accId: ACC, pw: PW, pw2: PW });
  tr.step('POST /api/account/register 新账号注册成功',
    reg.status === 200 && reg.json?.ok === true && reg.json.code === 'OK',
    'status=' + reg.status + ' body=' + redactTicketText(reg.text).slice(0, 160));
  if (!tr.ok) return tr;

  // ② 重复注册必须被拒（否则「每人一个号」会互相串）
  const dup = await apiPost(env.port, 'register', { accId: ACC, pw: PW, pw2: PW });
  tr.step('重复注册被拒（账号已存在）',
    dup.json?.ok === false && dup.json.code === 'ACC_EXISTS',
    'code=' + dup.json?.code + ' msg=' + dup.json?.msg);

  // ③ 错密码必须被拒（不能放过）
  const wrong = await apiPost(env.port, 'login', { accId: ACC, pw: 'wrong_pw_16a' });
  tr.step('错密码登录被拒（密码错误）',
    wrong.json?.ok === false && wrong.json.code === 'WRONG_PW',
    'code=' + wrong.json?.code);

  // ④ 正确密码登录通过
  const login = await apiPost(env.port, 'login', { accId: ACC, pw: PW });
  tr.step('POST /api/account/login 正确密码通过',
    login.json?.ok === true, 'body=' + redactTicketText(login.text).slice(0, 160));
  if (!tr.ok) return tr;

  // ⑤ 客户端拿通过后的账号走原链路：WS 建连 → C2S_1（新号角色列表为空）。
  // Batch 16B：C2S_1 必须带 HTTP 登录拿到的票据（LoginAuthReq.token，客户端 Patch L 写回隐藏 txtPar）。
  const ticket = String(login.json?.ticket ?? '');
  tr.step('登录响应带回登录票据（32 字节 hex）',
    /^[0-9a-f]{64}$/.test(ticket), 'len=' + ticket.length);

  // ⑤a 已设密的账号不带票必须被拒（服务端回 -4 并关连接）
  const noTicket = new MpClient({ port: env.port, codec: env.codec, tag: 'l13-noticket' });
  await noTicket.open();
  const fb = await noTicket.sendWait(1, { accId: ACC }, () => true, 6000);
  tr.step('C2S_1 不带票据被拒（code=-4）', fb && fb.code === -4, fmtFrame(fb));
  noTicket.close();

  const c = new MpClient({ port: env.port, codec: env.codec, tag: 'l13' });
  await c.open();
  const f1 = await c.sendWait(1, { accId: ACC, ['token']: ticket }, (f) => f.code === 0, 6000);
  const players = f1?.body?.players ?? [];
  tr.step('C2S_1 登录 code=0 且新号角色列表为空',
    f1 && f1.code === 0 && players.length === 0,
    fmtFrame(f1) + ' players=' + players.length);

  // ⑥ 建角（HomeEnterDlg/CreateRolesDlg 之后客户端发 C2S_2）
  const f2 = await c.sendWait(2, { name: '通用包新兵', race: 1, vocation: 1, sex: 1 }, (f) => f.code === 0, 8000);
  const role = (f2?.body?.players ?? [])[0] ?? null;
  tr.step('C2S_2 建角成功并回角色列表',
    !!role && String(role.name ?? '') === '通用包新兵',
    'players=' + (f2?.body?.players ?? []).length + ' id=' + role?.id + ' name=' + role?.name);
  if (!role) { c.close(); return tr; }

  // ⑦ 进角：C2S_3 → S2C_3 落在 m1001
  const f3 = await c.sendWait(3, { str: String(role.id) }, (f) => f.code === 0, 10000);
  tr.step('C2S_3 进入角色 code=0 且落在 m1001',
    f3 && f3.code === 0 && String(f3.body?.mapId ?? '') === MAP,
    fmtFrame(f3) + ' map=' + f3?.body?.mapId + ' lv=' + f3?.body?.lv);

  // ⑧ 登录扩展包 S2C_4 到达（客户端主界面靠它初始化）
  const f4 = await c.waitFor(4, (f) => Array.isArray(f.body?.canAcceptTasks), 8000);
  tr.step('S2C_4 登录扩展包到达', !!f4, fmtFrame(f4));

  // ⑨ 进图确认：S2C_17 刷出怪（能看见世界 = 真的进来了）
  let mobs = 0;
  for (let i = 0; i < 60; i += 1) {
    for (const f of c.frames) if (f.id === 17 && f.body) mobs += (f.body.monsterMsgList ?? []).length;
    if (mobs > 0) break;
    await sleep(120);
  }
  tr.step('进图后 S2C_17 刷出怪（世界可见）', mobs > 0, 'monsterMsg 条数=' + mobs);

  // ⑩ 存档对账：该号名下确实有这个角色（重登不丢）
  const w = await waitWorld(env.worldPath, (d) => (d.players ?? []).some((p) => String(p.accountId) === ACC));
  const saved = (w?.players ?? []).filter((p) => String(p.accountId) === ACC);
  tr.step('world.json 里该账号名下有 1 个角色',
    saved.length === 1 && String(saved[0].id) === String(role.id),
    'saved=' + saved.length + ' id=' + saved[0]?.id);

  // ⑪ 密码只以哈希形式落盘（红线）
  const acc = w?.accounts?.[ACC] ?? null;
  tr.step('world.json 里账号记录只有 scrypt 哈希（无明文密码）',
    !!acc && acc.algo === 'scrypt' && !JSON.stringify(w).includes(PW),
    'algo=' + acc?.algo + ' hasPlain=' + JSON.stringify(w ?? {}).includes(PW));

  c.close();
  return tr;
}
