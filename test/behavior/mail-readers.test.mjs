// test/behavior/mail-readers.test.mjs —— Batch 12A：邮件读侧（151/152/153/154/155）真实契约。
//
// 依据（client-hot 1.0.486，单行解包文件按字节 offset 标注）：
//  - MailDlg.ts onClick：deleteReadBtn -> SocialManager.deleteMail(mailType, "-1")（删除已读的哨兵值）；
//    getAllBtn -> getAllAttach(mailType)（C2S_154）。updateView 用 getMailCount()+"/100" 显示容量。
//  - MailComDlg.ts refresh：delectBtn.node.active = 0 == isHaveAttach（有未领附件时客户端不显示删除）；
//    extractBtn.node.active = 1 == isHaveAttach（C2S_152）。
//  - SocialManager.ts deleteMail/getAllAttach/getAttach 回调只在 code==0 时改本地列表；
//    因此附件未领的邮件必须由服务端拒绝删除，背包满时不能“领了但格子越界”（客户端只渲染 [0,cap)）。
//
// 本文件只驱动已注册的 handler，不起服、不写存档。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerSocial } = HAS_DATA ? await import('../../server/src/modules/social/index.ts') : { registerSocial: () => {} };
const { bagCap } = HAS_DATA ? await import('../../server/src/core/bagslot.ts') : { bagCap: () => 400 };
const { mailboxAppend, MAIL_BOX_CAP } = HAS_DATA ? await import('../../server/src/modules/shared/social/socialstate.ts') : { mailboxAppend: null, MAIL_BOX_CAP: 0 };

const WORLD = { players: [], save: () => {}, byId: () => null, allPlayers: () => [] };
const LIVE = new Set();
const { deps } = makeDeps({ world: WORLD, liveCtxs: LIVE });
if (HAS_DATA) registerSocial(deps);
const h151 = resolveHandler(151);
const h152 = resolveHandler(152);
const h153 = resolveHandler(153);
const h154 = resolveHandler(154);
const h155 = resolveHandler(155);

const mail = (id, type, status, extra = {}) => ({
  id, type, status, title: 'market_title', msg: '', items: [], createdAt: 1000 + Number(String(id).replace(/\D/g, '') || 0), ...extra,
});

test('153 删除已读：只删同类型、已读且无未领附件的邮件（客户端 deleteReadBtn 发 strValue="-1"）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ mails: [
    mail('m1', 1, 1),
    mail('m2', 1, 0),
    mail('m3', 1, 1, { items: [{ tempId: 'I9900001', count: 2 }] }),
    mail('m4', 0, 1),
  ] });
  const { ctx, frames } = makeCtx(p);
  h153({ intValue: 1, strValue: '-1' }, ctx, 11);
  assert.deepEqual(p.mails.map((m) => m.id), ['m2', 'm3', 'm4'], '已读无附件 m1 删除；未读 m2、未领附件 m3、另一邮箱 m4 保留');
  assert.ok(frames.find((f) => f.id === 153 && f.code === 0), '应回 153 IntMsg');
});

test('153 单封删除：未领附件的邮件拒绝删除并回 S2C_20（客户端本身也隐藏删除按钮）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ mails: [mail('m-att', 1, 1, { items: [{ tempId: 'I9900001', count: 1 }] })] });
  const { ctx, frames } = makeCtx(p);
  h153({ intValue: 1, strValue: 'm-att' }, ctx, 12);
  assert.equal(p.mails.length, 1, '未领附件不得删除（否则物品丢失）');
  assert.equal(frames.filter((f) => f.id === 153).length, 0, '拒绝时不回 153 成功帧');
  assert.ok(frames.find((f) => f.id === 20), '应回 S2C_20 错误提示');
});

test('153 单封删除：无附件邮件正常删除', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ mails: [mail('m-x', 1, 0), mail('m-y', 1, 0)] });
  const { ctx } = makeCtx(p);
  h153({ intValue: 1, strValue: 'm-x' }, ctx, 13);
  assert.deepEqual(p.mails.map((m) => m.id), ['m-y']);
});

test('152 领取：背包满（无空格且无可叠加堆）时不发物品、不置 claimed、回 S2C_20', { skip: !HAS_DATA && 'no server/data' }, () => {
  const cap = bagCap(0);
  const items = Array.from({ length: cap }, (_, i) => ({ uuid: 'u' + i, tempId: 'J9900' + String(i).padStart(3, '0'), count: 1, bag: 0, slot: i }));
  const p = makePlayer({ items, mails: [mail('m-full', 1, 1, { items: [{ tempId: 'I9900002', count: 1 }] })] });
  const { ctx, frames } = makeCtx(p);
  h152({ intValue: 1, strValue: 'm-full' }, ctx, 14);
  assert.equal(p.mails[0].claimed, undefined, '背包满不得标记已领');
  assert.ok(!p.items.some((i) => i.tempId === 'I9900002'), '不得写入越界格子（客户端只渲染 [0,cap)）');
  assert.equal(p.items.length, cap, '背包件数不变');
  assert.ok(frames.find((f) => f.id === 20), '应回 S2C_20 背包已满');
});

test('154 一键领取：背包满时全部跳过，不丢邮件、不丢物品', { skip: !HAS_DATA && 'no server/data' }, () => {
  const cap = bagCap(0);
  const items = Array.from({ length: cap }, (_, i) => ({ uuid: 'v' + i, tempId: 'K9900' + String(i).padStart(3, '0'), count: 1, bag: 0, slot: i }));
  const p = makePlayer({ items, mails: [mail('m-a', 1, 0, { items: [{ tempId: 'I9900003', count: 1 }] })] });
  const { ctx } = makeCtx(p);
  h154({ it: 1 }, ctx, 15);
  assert.equal(p.mails[0].claimed, undefined);
  assert.equal(p.items.length, cap);
});

test('152 领取：背包满但同 tempId 可叠加时仍能领取（不误判满包）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const cap = bagCap(0);
  const items = Array.from({ length: cap }, (_, i) => ({ uuid: 'w' + i, tempId: 'L9900' + String(i).padStart(3, '0'), count: 1, bag: 0, slot: i }));
  items[0] = { uuid: 'w0', tempId: 'I9900004', count: 5, bag: 0, slot: 0 };
  const p = makePlayer({ items, mails: [mail('m-stack', 1, 1, { items: [{ tempId: 'I9900004', count: 2 }] })] });
  const { ctx } = makeCtx(p);
  h152({ intValue: 1, strValue: 'm-stack' }, ctx, 16);
  assert.equal(p.items[0].count, 7, '叠加到已有堆');
  assert.equal(p.mails[0].claimed, true);
});

test('151 列表：unreadCount 只统计未读，isHaveAttach 只在未领时=1', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ mails: [mail('a1', 1, 0), mail('a2', 1, 1), mail('a3', 1, 1, { items: [{ tempId: 'I9900005', count: 1 }] }), mail('a4', 0, 0)] });
  const { ctx, frames } = makeCtx(p);
  h151({ it: 1 }, ctx, 17);
  const body = frames.find((f) => f.id === 151)?.body;
  assert.equal(body.count, 3);
  assert.equal(body.unreadCount, 1);
  assert.equal(body.list.find((x) => x.id === 'a3').isHaveAttach, 1);
  assert.equal(body.list.find((x) => x.id === 'a2').isHaveAttach, 0);
});

test('邮件箱容量：同类型上限 100，超出丢最旧的一封（客户端 MailDlg 显示 count/100）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(MAIL_BOX_CAP, 100);
  let box = [];
  for (let i = 0; i < 101; i++) box = mailboxAppend(box, mail('c' + i, 1, 0));
  assert.equal(box.length, 100);
  assert.equal(box[0].id, 'c1');
  box = mailboxAppend(box, mail('p0', 0, 0));
  assert.equal(box.length, 101, '另一个邮箱单独计数');
});