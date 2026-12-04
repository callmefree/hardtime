// 第 189 轮 Batch-B6：server/src/paymisc.ts 的单测（unit 模式，不起服、不连端口、不写文件）。
// 跑法：node --experimental-strip-types tools/check-paymisc.mjs   （等价于末尾加 --unit）
// 口径：8 个号每个至少 4 条断言、其中至少 2 条是非法输入；配置类断言读真实 server/data/config/*.txt；
//       每个「客户端直接读的字段」都单独断言非空（474/476/739/775/821/822 的回包载荷）。
const UNIT = !process.argv.includes('--e2e');
if (!UNIT) {
  console.log('check-paymisc: 本工具只提供 unit 模式（8 个号都是纯逻辑，无网络面）');
  process.exit(2);
}

const m = await import('../server/src/modules/shared/recharge/paymisc.ts');
const checks = [];
const ck = (tag, name, cond) => checks.push([tag, name, !!cond]);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const obj = (v) => !!v && typeof v === 'object';

// ── 配置表实测规模（证明读的是真表，不是硬编码） ──
const sizes = m.pmTableSizes();
ck('cfg', 'RechargeData 496 行（实测）', sizes.rechargeRows === 496);
ck('cfg', 'SpringZhuanPanPrizeData 22 行（实测）', sizes.springPrizeRows === 22);
ck('cfg', 'ConstantData 六键全缺（jingbiRate 等兑换面板本轮不可接）', eq(sizes.constantMissing, [...m.PM_CONST_KEYS]) && sizes.constantMissing.length === 6);
ck('cfg', 'RechargeData 真实档位 2001 命中（id 从 2001 起，不是 1），0/空串/乱码都不算已知档', m.pmRechargeKnown(2001) === true && m.pmRechargeKnown('2001') === true && m.pmRechargeKnown('0') === false && m.pmRechargeKnown('') === false && m.pmRechargeKnown('zzz') === false && m.pmRechargeKnown(1) === false);

// ── 41 跨服登录握手（两表都无 resp ⇒ 只 ack） ──
const hot41 = { accId: 'acc-1', token: 'tk-1', svrId: 's1', pid: 'p1', id: '10001' };
const r41h = m.pmCrossLogin41(hot41, true, 1700000000000);
ck(41, 'HOT 正常握手 ok 且 payload 为 undefined（无 resp 不能 ctx.send）', r41h.ok && r41h.code === 0 && r41h.payload === undefined);
ck(41, 'state.crossLogin 只落非凭证字段（token 绝不进存档/日志）', obj(r41h.state) && obj(r41h.state.crossLogin) && r41h.state.crossLogin.accId === 'acc-1' && r41h.state.crossLogin.svrId === 's1' && r41h.state.crossLogin.pid === 'p1' && r41h.state.crossLogin.playerId === '10001' && r41h.state.crossLogin.at === 1700000000000 && !('token' in r41h.state.crossLogin));
ck(41, 'OLD Int3Str3Msg 形态（strValue/strValue2）同样放行', m.pmCrossLogin41({ strValue: 'acc-1', strValue2: 'tk-1', strValue3: 's9', intValue: 3 }, false).ok === true);
ck(41, '非法：accId 空 / token 空 / svrId 空 / pid 空 全部被拒', m.pmCrossLogin41({ accId: ' ', token: 't', svrId: 's', pid: 'p', id: 'i' }, true).reason === 'missing-accId' && m.pmCrossLogin41({ accId: 'a', token: '', svrId: 's', pid: 'p', id: 'i' }, true).reason === 'missing-token' && m.pmCrossLogin41({ accId: 'a', token: 't', svrId: '', pid: 'p', id: 'i' }, true).reason === 'missing-svrId' && m.pmCrossLogin41({ accId: 'a', token: 't', svrId: 's', pid: '', id: 'i' }, true).reason === 'missing-pid');
ck(41, '非法：null / 数组 / 超长 token 被拒', m.pmCrossLogin41(null, true).reason === 'bad-request' && m.pmCrossLogin41([1], false).reason === 'bad-request' && m.pmCrossLogin41({ accId: 'a', token: 'x'.repeat(4097), svrId: 's', pid: 'p', id: 'i' }, true).reason === 'token-too-long');

// ── 474 充值下单（resp IdMsg；客户端 a.split(",") 拆订单串 ⇒ str 必须非空） ──
const req474 = { intValue: 1, intValue2: 0, strValue: 'info-1', strValue2: 'sub-1', strValue3: 'pf-1' };
ck(474, '无真实订单源时回 no-table（不伪造订单号触发客户端真实支付）', m.pmRechargeOrder474(req474, true).ok === false && m.pmRechargeOrder474(req474, true).reason === 'no-table');
const r474 = m.pmRechargeOrder474(req474, true, { order: 'ORD-9' });
ck(474, '给订单串时 payload.str 非空且是 order,subId,pf 三段（客户端直接 split）', r474.ok && typeof r474.payload.str === 'string' && r474.payload.str === 'ORD-9,sub-1,pf-1' && r474.payload.str.split(',').length === 3);
ck(474, '支付类不发奖不扣费（grants/spend 恒为空数组或 undefined）', (r474.grants === undefined || r474.grants.length === 0) && (r474.spend === undefined || r474.spend.length === 0));
ck(474, '非法：rechargeId<=0 / giftId<0 / 非对象被拒', m.pmRechargeOrder474({ intValue: 0, strValue: 'x' }, true).reason === 'bad-recharge-id' && m.pmRechargeOrder474({ intValue: 1, intValue2: -1 }, true).reason === 'bad-gift-id' && m.pmRechargeOrder474('x', true).reason === 'bad-request');
ck(474, '非法：订单串含换行 / 白名单不命中被拒', m.pmRechargeOrder474(req474, true, { order: 'a\nb' }).reason === 'bad-order' && m.pmRechargeOrder474(req474, true, { order: 'ORD-9', knownIds: ['2', '3'] }).reason === 'unknown-recharge-id');

ck(474, 'isHot 透传到 flags（两表同请求类型，接线上报哪个表必须可审计）', r474.flags.hot === true && m.pmRechargeOrder474(req474, false, { order: 'ORD-9' }).flags.hot === false);
// ── 476 充值确认（客户端只判真值就 emit RECHARGE_SUCCESS，但回包仍要非空 str） ──
const r476 = m.pmRechargeConfirm476({ intValue: 1, intValue2: 0, strValue: 'info-1', strValue2: 'sub-1', intValue3: 0 }, true);
ck(476, 'HOT 正常确认 payload.str 非空并含档位号', r476.ok && typeof r476.payload.str === 'string' && r476.payload.str.length > 0 && r476.payload.str.startsWith('476:1'));
ck(476, 'OLD Int2Str2Msg 形态同样给非空回执', m.pmRechargeConfirm476({ intValue: 2, intValue2: 3, strValue: 'i', strValue2: '' }, false).payload.str === '476:2:3:i');
ck(476, '非法：intValue<=0 / 非对象 / HOT 的 intValue3 非 0/1 被拒', m.pmRechargeConfirm476({ intValue: -1 }, true).reason === 'bad-recharge-id' && m.pmRechargeConfirm476(null, false).reason === 'bad-request' && m.pmRechargeConfirm476({ intValue: 1, intValue3: 2 }, true).reason === 'bad-intValue3');
ck(476, '确认不发放任何货币（grants 为空）', (r476.grants === undefined || r476.grants.length === 0) && r476.ledger['476|confirm'] === 1);

// ── 739 春节大奖（S2C list 直接 for...of ⇒ list 必须非空、每行 strValue 非空） ──
const r739 = m.pmSpringBigPrize739();
ck(739, '真表 22 行全部进 list（客户端 for...of 不会 undefined）', r739.ok && Array.isArray(r739.payload.list) && r739.payload.list.length === 22);
ck(739, '每行 strValue 非空且 intValue 是有限数（Map(strValue→intValue) 不会塞进 undefined 键）', r739.payload.list.every((i) => typeof i.strValue === 'string' && i.strValue.length > 0 && Number.isFinite(i.intValue)));
ck(739, '注入 counts 时按 id 回显真实次数（无台账默认 0）', (() => { const r = m.pmSpringBigPrize739({ counts: { '1': 3 } }); const one = r.payload.list.find((i) => i.strValue === '1'); return !!one && one.intValue === 3; })());
ck(739, 'HOT 的 hdEndTime 有值才透传（OLD 无此字段）', m.pmSpringBigPrize739({ hdEndTime: '2026-02-20 00:00:00' }).payload.hdEndTime === '2026-02-20 00:00:00' && m.pmSpringBigPrize739({}).payload.hdEndTime === undefined);
ck(739, '非法：显式缺表回 no-table / 空表回 no-table（handler 必须 ackCode -1）', m.pmSpringBigPrize739({ table: null }).reason === 'no-table' && m.pmSpringBigPrize739({ table: [] }).reason === 'no-table');

// ── 775 微信游戏圈解密（客户端 JSON.parse(str).dataList ⇒ 必须可解析且非空） ──
const wxReq = { encryptedData: 'ZW5j', iv: 'aXY=', sessionKey: 'c2s=' };
const wxDecode = () => JSON.stringify({ dataList: [{ dataType: 1, value: 10 }] });
ck(775, '无解密器回 no-table（不返回空 str 让客户端 JSON.parse 抛错）', m.pmWxClub775(wxReq).reason === 'no-table');
const r775 = m.pmWxClub775(wxReq, wxDecode);
ck(775, '有解密器时 payload.str 可 JSON.parse 且 dataList 非空', (() => { const o = JSON.parse(r775.payload.str); return r775.ok && Array.isArray(o.dataList) && o.dataList.length === 1; })());
ck(775, '非法：缺 iv / 缺 sessionKey / 非对象被拒', m.pmWxClub775({ encryptedData: 'x', sessionKey: 's' }).reason === 'missing-iv' && m.pmWxClub775({ encryptedData: 'x', iv: 'i' }).reason === 'missing-sessionKey' && m.pmWxClub775('x').reason === 'bad-request');
ck(775, '非法：解密抛错 / 非 JSON / dataList 为空 三种都被拒', m.pmWxClub775(wxReq, () => { throw new Error('boom'); }).reason === 'decode-failed' && m.pmWxClub775(wxReq, () => 'not json').reason === 'bad-json' && m.pmWxClub775(wxReq, () => JSON.stringify({ dataList: [] })).reason === 'empty-dataList');

// ── 821 微信聊天签名（0==code 时 setChatSignature(str) ⇒ str 必须非空） ──
ck(821, '无签名源回 no-table（不把聊天鉴权置空）', m.pmWxSignature821({}).reason === 'no-table');
ck(821, '给签名时 payload.str 非空且与输入一致', m.pmWxSignature821({}, 'sig-abc').payload.str === 'sig-abc' && m.pmWxSignature821({}, 'sig-abc').ok === true);
ck(821, '非法：非对象 / 空白签名 / 超长 str1 被拒', m.pmWxSignature821(null, 'sig').reason === 'bad-request' && m.pmWxSignature821({}, '   ').reason === 'no-table' && m.pmWxSignature821({ str1: 'x'.repeat(2049) }, 'sig').reason === 'str1-too-long');
ck(821, '空对象请求（客户端唯一发送点）合法且记签名台账', m.pmWxSignature821({}, 'sig-abc').ledger['821|signature'] === 1);

// ── 822 华为支付验签（resp IntMsg；客户端回调空函数，仍不能回空包） ──
const r822 = m.pmHwPaySign822({ str1: 'SIGN', str2: '{"orderId":"1"}' });
ck(822, '回执 payload.it=1（0 会被 protobufjs defaults:false 省略成空包）', r822.ok && r822.payload.it === 1);
ck(822, '明确标注 verified=false 且不发奖（没有华为公钥，不能凭回执加货币）', r822.flags.verified === false && (r822.grants === undefined || r822.grants.length === 0));
ck(822, '非法：缺 sign / 缺 purchase / 非对象被拒', m.pmHwPaySign822({ str2: 'p' }).reason === 'no-sign' && m.pmHwPaySign822({ str1: 's' }).reason === 'no-purchase-data' && m.pmHwPaySign822([]).reason === 'bad-request');
ck(822, '非法：sign 超长 / purchase 超长被拒', m.pmHwPaySign822({ str1: 's'.repeat(4097), str2: 'p' }).reason === 'sign-too-long' && m.pmHwPaySign822({ str1: 's', str2: 'p'.repeat(65537) }).reason === 'purchase-too-long');

// ── 825 支付宝游戏圈上报（两表都无 resp ⇒ 只能 ack，绝不 ctx.send） ──
const r825 = m.pmAlipayClub825({ str: '{"dataList":[{"k":1}]}' });
ck(825, '正常上报 ok 且 payload 为 undefined（无 resp）', r825.ok && r825.code === 0 && r825.payload === undefined && r825.ledger['825|club'] === 1);
ck(825, '非法：空 str / 非 JSON / 非对象 JSON 被拒', m.pmAlipayClub825({ str: '  ' }).reason === 'no-str' && m.pmAlipayClub825({ str: 'nope' }).reason === 'bad-json' && m.pmAlipayClub825({ str: '123' }).reason === 'bad-json-shape');
ck(825, '非法：非对象请求 / 超长 str 被拒', m.pmAlipayClub825(null).reason === 'bad-request' && m.pmAlipayClub825({ str: 'x'.repeat(65537) }).reason === 'str-too-long');
ck(825, '只做回执：flags.receiptOnly 且不发奖不扣费（无支付宝服务端校验能力）', r825.flags.receiptOnly === true && (r825.grants === undefined || r825.grants.length === 0) && (r825.spend === undefined || r825.spend.length === 0));

// ── 汇总 ──
let pass = 0;
const per = new Map();
const fails = [];
for (const [tag, name, ok] of checks) {
  if (ok) pass += 1;
  else fails.push(String(tag) + ' ' + name);
  const arr = per.get(tag) ?? [0, 0];
  arr[0] += ok ? 1 : 0;
  arr[1] += 1;
  per.set(tag, arr);
  console.log((ok ? '  ok  ' : 'FAIL  ') + String(tag).padStart(4) + '  ' + name);
}
const tags = [...per.keys()];
console.log('覆盖：' + tags.map((t) => t + ' ' + per.get(t)[0] + '/' + per.get(t)[1]).join('  '));
const thin = tags.filter((t) => t !== 'cfg' && (per.get(t)[0] !== per.get(t)[1] || per.get(t)[1] < 4));
if (thin.length) console.log('覆盖不足（每号至少 4 条断言且全绿）：' + thin.join(','));
if (fails.length) console.log('FAIL 明细：\n  ' + fails.join('\n  '));
const all = pass === checks.length && thin.length === 0;
if (all) console.log('unit ' + pass + '/' + checks.length + ' PASS paymisc-unit');
else console.log('unit ' + pass + '/' + checks.length + ' FAIL paymisc-unit');
process.exit(all ? 0 : 1);
