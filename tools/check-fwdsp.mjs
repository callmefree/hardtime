// tools/check-fwdsp.mjs - 第 189 轮 Batch-B3c：符文选职业 / 符文福利 / 道士任务 / 邀请码 纯逻辑单测
// 用法：node tools/check-fwdsp.mjs --unit
// 覆盖协议（只在 proto/hot/msgmap.json 里有，OLD 表五个 id 连类型都没有）：
//   991  FuWenChooseSureDlg  req IntStrMsg{intValue=职业, strValue=奖池id} -> resp 无（只能 ackCode）
//   992  FuWenFuliDlg        req IntStrMsg{intValue=职业, strValue=奖池id} -> resp RobotAccepttask
//   1061 DaoShiDlgUI         req IdMsg{str=DaoShiRenWuData.id}            -> resp IdMsg{str}
//   1131 SetDlg              req 空包                                     -> resp IntStrMsgList{list,hdEndTime}
//   1132 CreateRoleDlg       req IdMsg{str=邀请码}                        -> resp 无（只能 ackCode）
// 客户端断言依据（client-hot 消费者）：
//   991  FuWenChooseSureDlg.sendMsgCallBack 回调只判 0===code → 关框 + 重发 C2S_981；无 S2C_991 消费者
//   992  FuWenFuliDlg.getRewardFuli(code,e)：code==0 && e 才 setData(e.robotTask)；
//        onSortArray 排序键 {2:1,1:2,3:3} 再按 Number(id) 升序；
//        renderDrawItem 读 i.list[0].it2 当进度（list 为空会抛），1=进行中 2=可领取 3=已领取
//   1061 DaoShiDlgUI：三个发送点都发 DaoShiRenWuData.id（身份行 group=1 / 奖励行 group=2 / 任务行 group=3），
//        renderItem 进度同样读 list[0].it2，status 1/2/3 与 992 同枚举
//   1131 YaoQingDlg.msgMap 直接 forEach(infoData.list)（null 会抛），金额按序号取 ConstantData.yaoqingmaRecharnge；
//        YaoQingItem.init 用 intValue 切三态（0 未开始 / 1 进行中且显示复制按钮 / 2 已完成）
//   1132 CreateRoleDlg 回调：0 成功、-4=SSCRIPTFANYI001357、10600=SSCRIPTFANYI001358（ErrorData e_yaoqingma）
const UNIT = process.argv.includes('--unit');

const report = (checks, name) => {
  let pass = 0;
  for (const [, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + name : 'FAIL ' + name);
  process.exit(pass === checks.length ? 0 : 1);
};

if (!UNIT) {
  console.log('usage: node tools/check-fwdsp.mjs --unit');
  console.log('（本模块是纯逻辑，无服务端探针；端到端由 tools/check-all.mjs 在接线后覆盖）');
  process.exit(0);
}

const M = await import('../server/src/modules/shared/misc/fwdsp.ts');
const checks = [];
const ck = (n, c) => checks.push([n, !!c]);

/* ---------------- 样例玩家：每次都造新的，dspStateOf 会就地写存档 ---------------- */
const P = (over) => ({ id: 'p1', name: '测试一', lv: 1, vocation: 1, fuwen: { total: 0 }, ...over });
const OTHER = { id: 'pmwfpcy8646c', name: '联机测试二号' };

/* ---------------- 接线表：五个 id 的 req/resp 与 hot msgmap 一致 ---------------- */
ck('FWDSP_IDS = [991,992,1061,1131,1132]', M.FWDSP_IDS.join(',') === '991,992,1061,1131,1132');
const meta = M.fwdspMeta();
ck('fwdspMeta 覆盖 5 个 id', meta.length === 5 && meta.map((m) => m.id).join(',') === '991,992,1061,1131,1132');
const m991 = meta.find((m) => m.id === 991);
const m992 = meta.find((m) => m.id === 992);
const m1061 = meta.find((m) => m.id === 1061);
const m1131 = meta.find((m) => m.id === 1131);
const m1132 = meta.find((m) => m.id === 1132);
ck('991 req IntStrMsg / 无 resp（只能 ackCode）', m991.req === 'IntStrMsg' && m991.resp === '' && m991.ack === true);
ck('992 req IntStrMsg / resp RobotAccepttask', m992.req === 'IntStrMsg' && m992.resp === 'RobotAccepttask' && m992.ack === false);
ck('1061 req IdMsg / resp IdMsg', m1061.req === 'IdMsg' && m1061.resp === 'IdMsg');
ck('1131 空 req / resp IntStrMsgList', m1131.req === '' && m1131.resp === 'IntStrMsgList');
ck('1132 req IdMsg / 无 resp（只能 ackCode）', m1132.req === 'IdMsg' && m1132.resp === '' && m1132.ack === true);
ck('每个 id 都写了数据来源文案', meta.every((m) => typeof m.source === 'string' && m.source.length > 0));

/* ---------------- 配置表规模：出现空表说明路径/列名错 ---------------- */
const S = M.fwdspTableSizes();
ck('FuWenChouQuData 10 个奖池', S.chouQu === 10);
ck('FuWenChooseData 10 个职业行（jobs 0..9）', S.choose === 10);
ck('FuWenFuliData 41 档福利', S.fuli === 41);
ck('DaoShiRenWuData 82 行', S.renWu === 82);
ck('DaoShiLeiXingData 9 个导师类型（ds01..ds09）', S.leiXing === 9);
ck('邀请档位 5 个', S.inviteTiers === 5);

/* ---------------- 991：确认奖池职业 ---------------- */
const c1 = M.dspChooseVocation(P(), '2', 2);
ck('991 池 2（vocation 1;2;3）+ 法师(2) → ok', c1.ok === true && c1.code === 0);
ck('991 回带 jobsAssembly [2,9,10]', c1.assembly.join(',') === '2,9,10');
const c2 = M.dspChooseVocation(P(), '2', 1);
ck('991 池 2 + 战士(1) → ok（vocation 1 在池内）', c2.ok === true);
ck('991 池 2 + 盗贼(4) → -4 职业与该池不符', M.dspChooseVocation(P(), '2', 4).code === -4);
ck('991 池 4（福利池 open 为空）→ -2', M.dspChooseVocation(P(), '4', 1).code === -2);
ck('991 不存在的池 99 → -1', M.dspChooseVocation(P(), '99', 1).code === -1);
ck('991 不存在的职业 99 → -3', M.dspChooseVocation(P(), '2', 99).code === -3);
ck('991 入参 undefined 不抛错且 -1', (() => { try { return M.dspChooseVocation(P(), undefined, undefined).code === -1; } catch { return false; } })());
const pChosen = P();
M.dspChooseVocation(pChosen, '2', 2);
ck('991 选完落存档 poolJob["2"] = 2', M.dspChosenVocation(pChosen, '2') === 2);
ck('991 没选过的池读回 -1', M.dspChosenVocation(pChosen, '3') === -1);
ck('991 同一池可改选（覆盖旧值）', (() => {
  const q = P(); M.dspChooseVocation(q, '2', 1); M.dspChooseVocation(q, '2', 3);
  return M.dspChosenVocation(q, '2') === 3;
})());

/* ---------------- 992：符文福利（FuWenFuliData × 累计抽数） ---------------- */
const f0 = M.dspFuliRows(P());
ck('992 一行一档，共 41 行', f0.length === 41);
ck('992 every 行都有至少 1 个 Int2Msg（客户端读 list[0].it2）', f0.every((r) => r.list.length >= 1));
ck('992 行字段 id/status/list 齐全', f0.every((r) => typeof r.id === 'string' && typeof r.status === 'number' && typeof r.list[0].it1 === 'number'));
ck('992 累计 0 抽 → 全部 status 1（进行中）', f0.every((r) => r.status === 1));
ck('992 首档 10001 it1 = 10（finishConditionPars）', f0[0].list[0].it1 === 10 && f0[0].id === '10001');
const p20 = P({ fuwen: { total: 20 } });
const f20 = M.dspFuliRows(p20);
ck('992 累计 20 抽 → 10001/10002 变 status 2（可领取）', f20[0].status === 2 && f20[1].status === 2);
ck('992 累计 20 抽 → 10003（阈值 40）仍是 1', f20[2].status === 1);
ck('992 进度原样回写 list[0].it2 = 20', f20[0].list[0].it2 === 20);
const fAll = M.dspFuliRows(P({ fuwen: { total: 800 } }));
ck('992 累计 800 抽（最高阈值）→ 41 档全部可领取', fAll.every((r) => r.status === 2));
ck('992 缺 fuwen 字段按 0 算，不抛错', (() => { try { return M.dspFuliRows({ id: 'x', lv: 1 }).every((r) => r.status === 1); } catch { return false; } })());
const pay = M.dspFuliPayload(P({ fuwen: { total: 20 } }));
ck('992 回包体是 {robotTask:[...]}', Array.isArray(pay.robotTask) && pay.robotTask.length === 41);
ck('992 回包体只有 robotTask 一个键', Object.keys(pay).length === 1);
ck('992 领取未达标档 → -3', M.dspFuliClaim(P({ fuwen: { total: 20 } }), '10003').code === -3);
const pClaim = P({ fuwen: { total: 20 } });
const claim = M.dspFuliClaim(pClaim, '10001');
ck('992 领取达标档 → code 0', claim.ok === true && claim.code === 0);
ck('992 奖励解析 I0120014 x10', claim.awards.length === 1 && claim.awards[0].tempId === 'I0120014' && claim.awards[0].count === 10);
ck('992 领完该行变 status 3（已领取）', M.dspFuliRows(pClaim)[0].status === 3);
ck('992 重复领取 → -2', M.dspFuliClaim(pClaim, '10001').code === -2);
ck('992 领取不存在的档 → -1', M.dspFuliClaim(pClaim, '99999').code === -1);
ck('992 领一档不影响其他行', M.dspFuliRows(pClaim)[1].status === 2);

/* ---------------- dspAwardsOf：awards 列解析 ---------------- */
ck('awards 解析两段分号', M.dspAwardsOf('10002,3000;10004,10').length === 2);
ck('awards 解析忽略空段', M.dspAwardsOf(';;I0080050,1;').length === 1);
ck('awards 解析 undefined → []', M.dspAwardsOf(undefined).length === 0);
ck('awards 解析丢弃 count<=0 的段', M.dspAwardsOf('10004,0;10005,2').length === 1);

/* ---------------- 1061：道士任务 ---------------- */
const row1 = M.dspDaoshiRow('CJ00001');
ck('1061 CJ00001 存在且 group=3', !!row1 && row1.group === '3' && row1.affiliation === 'ds01');
ck('1061 CJ00001 是 F_PlayerFight 12000', row1.finishCondition === 'F_PlayerFight' && row1.finishConditionPars === '12000');
const condLow = M.dspDaoshiCondOf(P({ lv: 1 }), row1);
ck('1061 战力条件用 zhanliOf（lv1 → 1020/12000 未达成）', condLow.met === false && condLow.progress === 1020 && condLow.need === 12000 && condLow.needsState === false);
ck('1061 lv600（战力 13000）→ 达成', M.dspDaoshiCondOf(P({ lv: 600 }), row1).met === true);
const row2 = M.dspDaoshiRow('CJ00002');
ck('1061 CJ00002 是 F_PlayerLv 35', row2.finishCondition === 'F_PlayerLv' && M.dspDaoshiCondOf(P({ lv: 35 }), row2).met === true);
ck('1061 lv34 → 等级条件不达成', M.dspDaoshiCondOf(P({ lv: 34 }), row2).met === false);
const row3 = M.dspDaoshiRow('CJ00003');
ck('1061 CJ00003 是 F_CopyMapSucc（S_f1001）', row3.finishCondition === 'F_CopyMapSucc' && row3.finishConditionPars === 'S_f1001,1');
const condNo = M.dspDaoshiCondOf(P(), row3);
ck('1061 没台账 → needsState:true 且 met:false（不编造已完成）', condNo.needsState === true && condNo.met === false);
ck('1061 claim 缺台账 → code -4 且 needsState', M.dspDaoshiClaim(P({ lv: 600 }), 'CJ00003').code === -4);
ck('1061 注入台账 copySucc{S_f1001:1} → 达成', M.dspDaoshiCondOf(P(), row3, { copySucc: { S_f1001: 1 } }).met === true);
const pCopy = P({ lv: 600 });
const cCopy = M.dspDaoshiClaim(pCopy, 'CJ00003', { copySucc: { S_f1001: 1 } });
ck('1061 条件达成 → claim code 0', cCopy.ok === true && cCopy.code === 0);
ck('1061 领完 status 变 3', M.dspDaoshiStatusOf(pCopy, row3, { copySucc: { S_f1001: 1 } }) === 3);
ck('1061 重复领 → -2', M.dspDaoshiClaim(pCopy, 'CJ00003', { copySucc: { S_f1001: 1 } }).code === -2);
ck('1061 不存在的 id → -1', M.dspDaoshiClaim(P(), 'CJ99999').code === -1);
ck('1061 条件不达成（lv1 战力不足）→ -3', M.dspDaoshiClaim(P({ lv: 1 }), 'CJ00001').code === -3);
const g1 = M.dspDaoshiRow('CJ00008');
const g2 = M.dspDaoshiRow('CJ00007');
ck('1061 ds01 身份行 CJ00008 在 group=1', !!g1 && g1.group === '1' && g1.affiliation === 'ds01');
ck('1061 ds01 奖励行 CJ00007 在 group=2 且发 I0080050', !!g2 && g2.group === '2' && g2.awards === 'I0080050,1');
const stillLocked = M.dspDaoshiClaim(P({ lv: 600 }), 'CJ00008');
ck('1061 任务没做完 → 身份行不通（-4，因剩余任务缺副本台账）', stillLocked.ok === false && stillLocked.needsState === true && stillLocked.code === -4);
ck('1061 身份未激活 → 奖励行 -3', M.dspDaoshiClaim(P({ lv: 600 }), 'CJ00007').code === -3);
// 铺满台账 + 高等级后把 ds01 的 6 条任务全领掉，再验身份与奖励行
const pFull = P({ lv: 600, fuwen: { total: 0 } });
const ledger = {};
for (const r of M.dspDaoshiRows('ds01', 3)) {
  const c = (r.finishCondition || '');
  if (c.indexOf('F_CopyMap') === 0) ledger[(r.finishConditionPars || '').split(',')[0]] = 99;
}
const facts = { copySucc: ledger };
const ds01Tasks = M.dspDaoshiRows('ds01', 3);
const claimedAll = ds01Tasks.map((r) => M.dspDaoshiClaim(pFull, r.id, facts)).filter((x) => x.code === 0).length;
ck('1061 ds01 六条任务在 lv600+台账下全部可领', claimedAll === ds01Tasks.length && ds01Tasks.length === 6);
const gate = M.dspDaoshiClaim(pFull, 'CJ00008', facts);
ck('1061 任务全清 → 身份行可领（code 0）', gate.ok === true && gate.code === 0);
ck('1061 身份激活后 dsMentor.ds01 = 1', M.dspStateOf(pFull).dsMentor.ds01 === 1);
ck('1061 身份激活后奖励行可领（code 0）', M.dspDaoshiClaim(pFull, 'CJ00007', facts).code === 0);
const pReward = P({ lv: 600 });
M.dspStateOf(pReward).dsMentor.ds01 = 1;
const rw = M.dspDaoshiClaim(pReward, 'CJ00007', facts);
ck('1061 奖励行实际发放 I0080050 x1（发放清单可透传给 addItemToBag）', rw.ok === true && rw.awards.length === 1 && rw.awards[0].tempId === 'I0080050' && rw.awards[0].count === 1);
const rowPay = M.dspDaoshiRowPayload(pFull, 'CJ00001', facts);
ck('1061 S2C_1062 行 {id,status,list}', !!rowPay && rowPay.id === 'CJ00001' && typeof rowPay.status === 'number' && rowPay.list.length === 1);
ck('1061 S2C_1062 行的 list[0] 是 it1/it2', rowPay.list[0].it1 === 12000 && rowPay.list[0].it2 === 13000);
ck('1061 S2C_1062 不存在的 id → null', M.dspDaoshiRowPayload(pFull, 'CJ99999') === null);
ck('1061 分组查询：group=1 每类型恰好 1 行', ['ds01', 'ds05', 'ds09'].every((a) => M.dspDaoshiRows(a, 1).length === 1));
ck('1061 分组查询：group=2 每类型恰好 1 行', ['ds01', 'ds05', 'ds09'].every((a) => M.dspDaoshiRows(a, 2).length === 1));
ck('1061 全表 82 行 = 9 身份 + 9 奖励 + 64 任务', ['ds01', 'ds02', 'ds03', 'ds04', 'ds05', 'ds06', 'ds07', 'ds08', 'ds09'].reduce((n, a) => n + M.dspDaoshiRows(a, 1).length, 0) === 9 && ['ds01', 'ds02', 'ds03', 'ds04', 'ds05', 'ds06', 'ds07', 'ds08', 'ds09'].reduce((n, a) => n + M.dspDaoshiRows(a, 3).length, 0) === 64);

/* ---------------- 1131：邀请面板 ---------------- */
ck('1131 金额档 [1000,2000,3000,5000,8000]（ConstantData.yaoqingmaRecharnge）', M.dspInviteAmounts().join(',') === '1000,2000,3000,5000,8000');
const code1 = M.dspInviteCodeOf('p1');
ck('1131 邀请码格式 YQ + 6 位大写', /^YQ[0-9A-Z]{6}$/.test(code1) && code1.length === 8);
ck('1131 邀请码由 id 派生且稳定', M.dspInviteCodeOf('p1') === code1 && M.dspInviteCodeOf('p2') !== code1);
const pInv = P();
const inv = M.dspInvitePayload(pInv, 1000000000000);
ck('1131 行数 = 5 档', inv.list.length === 5);
ck('1131 每行 strValue 都是自己的邀请码', inv.list.every((r) => r.strValue === code1));
ck('1131 新号：第 1 档进行中(1)，其余未开始(0)', inv.list.map((r) => r.intValue).join(',') === '1,0,0,0,0');
ck('1131 hdEndTime 是毫秒字符串 = now + 7d', inv.hdEndTime === String(1000000000000 + 7 * 24 * 3600 * 1000));
ck('1131 回包体只有 list/hdEndTime 两个键', Object.keys(inv).length === 2);
ck('1131 list 非空（YaoQingDlg.msgMap 直接 forEach，null 会抛）', Array.isArray(inv.list) && inv.list.length > 0);
const pInv2 = P();
M.dspInviteCountBump(pInv2);
M.dspInviteCountBump(pInv2);
ck('1131 邀到 2 人：前两档已完成(2)，第 3 档进行中(1)', M.dspInvitePayload(pInv2, 1).list.map((r) => r.intValue).join(',') === '2,2,1,0,0');
ck('1131 邀请码写入后固定不变', M.dspInviteCode(pInv2) === M.dspInviteCode(pInv2));

/* ---------------- 1132：绑邀请码 ---------------- */
ck('1132 邀请码格式校验（abc 非法）', M.dspInviteCodeValid('abc') === false);
ck('1132 邀请码格式校验（YQPKUFHO 合法，小写照过）', M.dspInviteCodeValid('yqpkufho') === true);
const pB = P({ id: 'pB' });
const bad = M.dspBindInvite(pB, 'abc');
ck('1132 非法格式 → -4（客户端 SCRIPTFANYI001357）', bad.code === -4 && bad.needsState === false);
const self = M.dspBindInvite(pB, M.dspInviteCodeOf('pB'));
ck('1132 填自己的码 → 10600（SCRIPTFANYI001358）', self.code === 10600);
const noTable = M.dspBindInvite(P({ id: 'pC' }), M.dspInviteCodeOf(OTHER.id));
ck('1132 没注入玩家表 → needsState:true + code -1（不假装成功）', noTable.code === -1 && noTable.needsState === true);
const players = [OTHER];
const good = M.dspBindInvite(P({ id: 'pD' }), M.dspInviteCodeOf(OTHER.id), { players });
ck('1132 有效邀请码 → code 0 且回带邀请人 id', good.ok === true && good.code === 0 && good.invitedBy === OTHER.id);
const pE = P({ id: 'pE' });
M.dspBindInvite(pE, M.dspInviteCodeOf(OTHER.id), { players });
ck('1132 已绑定后再绑 → 10600', M.dspBindInvite(pE, M.dspInviteCodeOf('pmwfpcy8646d'), { players: [OTHER, { id: 'pmwfpcy8646d' }] }).code === 10600);
ck('1132 码表里查不到 → 10600（已失效）', M.dspBindInvite(P({ id: 'pF' }), 'YQZZZZZZ', { players }).code === 10600);
ck('1132 dspResolveCode 反查回 id', M.dspResolveCode([OTHER], M.dspInviteCodeOf(OTHER.id)) === OTHER.id);
ck('1132 dspResolveCode 非法码返回 null', M.dspResolveCode([OTHER], 'abc') === null);
const inviter = P({ id: 'pG' });
M.dspInviteCountBump(inviter);
ck('1132 绑定后邀请人计数 +1 → 第 1 档变已完成', M.dspInvitePayload(inviter, 1).list[0].intValue === 2);

/* ---------------- 接线辅助：人数反推 / 活动截止时间覆盖 ---------------- */
const inviterX = P({ id: 'pX' });
const inviteeY = P({ id: 'pY' });
M.dspBindInvite(inviteeY, M.dspInviteCodeOf('pX'), { players: [inviterX, inviteeY] });
ck('1131 dspInvitedCountOf 按绑定关系反推人数（1 人）', M.dspInvitedCountOf([inviterX, inviteeY], 'pX') === 1);
ck('1131 dspInvitedCountOf 没人绑定时为 0', M.dspInvitedCountOf([inviterX], 'pX') === 0);
ck('1131 dspInvitedCountOf 空表/空 id 不抛错且为 0', M.dspInvitedCountOf([], '') === 0 && M.dspInvitedCountOf(undefined, 'pX') === 0);
ck('1131 untilMs 可覆盖活动截止时间', M.dspInvitePayload(P({ id: 'pT' }), 1, 1234567890).hdEndTime === '1234567890');
ck('1131 invitedOverride 覆盖存档计数（接线传 world 反推值）', M.dspInvitePayload(P({ id: 'pU' }), 1, undefined, 3).list.map((r) => r.intValue).join(',') === '2,2,2,1,0');
ck('1131 invitedOverride 超过档位数时全为已完成', M.dspInvitePayload(P({ id: 'pV' }), 1, undefined, 99).list.every((r) => r.intValue === 2));
ck('1131 invitedOverride 负数按 0 处理', M.dspInvitePayload(P({ id: 'pW' }), 1, undefined, -5).list.map((r) => r.intValue).join(',') === '1,0,0,0,0');

/* ---------------- 存档隔离 / 幂等 ---------------- */
const a1 = P({ id: 'iso1' });
M.dspChooseVocation(a1, '2', 2);
ck('存档按玩家隔离（互不串档）', M.dspChosenVocation(P({ id: 'iso2' }), '2') === -1);
ck('dspStateOf 幂等（重复调用吃到同一份存档）', (() => {
  const q = P({ id: 'idem' });
  const s1 = M.dspStateOf(q);
  const s2 = M.dspStateOf(q);
  return s1 === s2;
})());
const qReset = P({ id: 'reset' });
M.dspChooseVocation(qReset, '2', 2);
M.dspReset(qReset);
ck('dspReset 清空存档', M.dspChosenVocation(qReset, '2') === -1);

report(checks, 'fwdsp');
