// L5 竞技场：报名 633 → 挑战 635 → 结算 638 → 排行/战报 631/636/643（双端）。
//
// 客户端依据：ArenaSignUpDlg 报名走 C2S_633；ArenaRankView 挑战走 C2S_635{str1:目标 id}；
// 战斗界面结束发 C2S_638{str:duelId|'huifang'} 取 FightResult；631/640/643 是服务端主动推送（uuid=0）。
// 只断言客户端可见回包与推送，不断言内部计分实现。
import { MpClient, item, sleep, fmtFrame } from '../../mp5/lib.mjs';
import { tracker, waitNewFrame } from '../lib.mjs';

export const meta = {
  id: 'L5',
  title: '竞技场：报名→挑战→结算→排行/战报',
  // 夹具（非被测动作）：world 副本 + seedFive（A=test1 主号 / B=test2 克隆号，同 lv149 ⇒ 同 fitScore=3980）。
  // 被测动作：C2S_631 榜单、633 报名、635 挑战、638 结算、636 战报。
  // 注意：PvP 台账是进程内内存（P7 ④⑤⑨ 已登记），所以「重启后仍在」不属本循环的断言范围。
  fixtures: ['world 副本 + seedFive（同 lv 两号）'],
};

export async function run(env) {
  const tr = tracker();
  const roles = env.roles.slice(0, 2);
  const A = new MpClient({ port: env.port, codec: env.codec, tag: 'a' });
  const B = new MpClient({ port: env.port, codec: env.codec, tag: 'b' });
  await Promise.all([A.open(), B.open()]);
  const la = await A.login(roles[0].acc, roles[0].id);
  const lb = await B.login(roles[1].acc, roles[1].id);
  tr.step('两名玩家登录（挑战方/被挑战方）', la.ok && lb.ok, 'A=' + la.ok + ' B=' + lb.ok);
  if (!(la.ok && lb.ok)) { A.close(); B.close(); return tr; }
  await sleep(500);
  A.clear(); B.clear();

  // ① 631 榜单 → 服务端主动推 640（报名态）/643（生涯）
  const u631 = await A.send(631, {}, { wait: 0 });
  const f631 = await A.waitCode(631, u631, 8000);
  const rows = (f631?.body?.arenaRankPlayer ?? []).length;
  tr.step('C2S_631 榜单回 ArenaRankInfo（>=3 行）', f631?.code === 0 && rows >= 3, fmtFrame(f631) + ' rows=' + rows);
  const f640 = await A.waitFor(640, () => true, 5000);
  const f643 = await A.waitFor(643, () => true, 5000);
  // 主动推必须是 uuid=0（若误吃 631 的回调 uuid，客户端回调链会断）——旧版只判「帧存在」。
  tr.step('631 后服务端主动推 640/643（uuid=0）',
    !!f640 && !!f643 && f640.uuid === 0 && f643.uuid === 0,
    '640 uuid=' + f640?.uuid + ' isBaoMing=' + f640?.body?.isBaoMing + '; 643 uuid=' + f643?.uuid + ' shengya=' + ((f643?.body?.shengyaList ?? []).length));

  // ② 报名 633 → 640.isBaoMing=1
  A.clear();
  await A.send(633, {}, { wait: 0 });
  const f640b = await A.waitFor(640, (f) => Number(f.body?.isBaoMing) === 1, 6000);
  tr.step('C2S_633 报名后 640.isBaoMing=1 / baomingCount=1',
    !!f640b && Number(f640b.body?.baomingCount) === 1,
    'isBaoMing=' + f640b?.body?.isBaoMing + ' baomingCount=' + f640b?.body?.baomingCount);

  // ③ 635 挑战 → 回 ArenaRankInfo；被挑战方此时不应收到 638
  A.clear(); B.clear();
  const u635 = await A.send(635, { str1: roles[1].id }, { wait: 0 });
  const f635 = await A.waitCode(635, u635, 8000);
  // 断言口径（Batch 13E）：635 的榜里必须**真含被挑战方 id**，否则「挑战目标」这一步没被证明（旧版只看行数）。
  const tgt = (f635?.body?.arenaRankPlayer ?? []).find((r) => String(r.id) === String(roles[1].id));
  tr.step('C2S_635 挑战回 ArenaRankInfo 且含被挑战方 ' + roles[1].id,
    f635?.code === 0 && (f635.body?.arenaRankPlayer ?? []).length >= 3 && !!tgt,
    fmtFrame(f635) + ' rows=' + ((f635?.body?.arenaRankPlayer ?? []).length) + ' target=' + (tgt ? tgt.name + '/rank=' + tgt.rank : '缺失'));
  tr.step('635 阶段被挑战方未收到 638（结算尚未发生）', B.of(638).length === 0, 'B 638 帧=' + B.of(638).length);

  // ④ 638 结算 → 双视角 FightResult + 640/643/631 推送
  A.clear(); B.clear();
  const u638 = await A.send(638, { str: 'huifang' }, { wait: 0 });
  const a638 = await A.waitCode(638, u638, 10000);
  const b638 = await B.waitFor(638, (f) => f.code === 0, 8000);
  const duelId = String(a638?.body?.id ?? '');
  tr.step('C2S_638 结算：攻方 isattack=1、被挑战方 isattack=0、同一 duelId',
    !!a638 && Number(a638.body?.isattack) === 1 && !!b638 && Number(b638.body?.isattack) === 0 && duelId.length > 0 && String(b638.body?.id) === duelId,
    'A ' + fmtFrame(a638) + ' / B ' + fmtFrame(b638));
  // 631 是异步广播（先 638/640/643，再 631），必须轮询等；固定帧数会假红（首轮 10/11 就栽在这里）。
  const a631 = A.of(631).length ? true : !!await A.waitFor(631, () => true, 6000);
  const b631 = B.of(631).length ? true : !!await B.waitFor(631, () => true, 6000);
  tr.step('结算后双方各自收到 640/643/631 刷新',
    A.of(640).length >= 1 && A.of(643).length >= 1 && a631 && B.of(640).length >= 1 && B.of(643).length >= 1 && b631,
    'A 640/643/631=' + A.of(640).length + '/' + A.of(643).length + '/' + a631 + '; B=' + B.of(640).length + '/' + B.of(643).length + '/' + b631);

  // ⑤ 战报 636 共享 duelId
  A.clear();
  const u636 = await A.send(636, {}, { wait: 0 });
  const f636 = await A.waitCode(636, u636, 8000);
  const hasDuel = (f636?.body?.singleLog ?? []).some((x) => String(x.id) === duelId);
  tr.step('C2S_636 战报含本场 duelId', hasDuel, fmtFrame(f636) + ' duel=' + duelId);
  A.close(); B.close();
  return tr;
}