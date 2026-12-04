// 第 287 轮（Slice 3）：S3 e2e 夹具注入。
//
// 为什么需要夹具：服务端**没有任何造信代码**（p.mails 只在登录时补推，没人 push），
// 也没有「发装备」的 GM 通道；而 S3 的邮件领取 / 穿脱装备 / 商店购买都必须有真实存档前提。
// 所以这里直接改隔离服的 world.json 副本（run-s3-items-e2e.sh 先 cp 再 seed），
// 注入：① 装备包（bag 4）里 1 件真实装备 ② 3 封带附件的系统邮件 ③ 足额货币。
// 全部按固定 id/uuid 幂等覆盖，重复跑不会堆积。
//
// 用法： WORLD=/path/world.json ACC=test1 node tools/seed-s3-items.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { getEquip } from '../server/src/modules/shared/equip/equips.ts';

const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const ACC = process.env.ACC ?? 'test1';
const EQ_TEMP = process.env.EQ_TEMP ?? 'F02000012';
const EQ_UUID = 'it-s3-eq287';
const MAIL1 = process.env.MAIL1 ?? 'm-s3-mail1';
const MAIL2 = process.env.MAIL2 ?? 'm-s3-mail2';
const MAIL3 = process.env.MAIL3 ?? 'm-s3-mail3';
const MONEY = Number(process.env.SEED_MONEY ?? 5_000_000);

const eq = getEquip(EQ_TEMP);
if (!eq) { console.error('seed-s3-items: EquipsData 里没有 ' + EQ_TEMP); process.exit(1); }

const w = JSON.parse(readFileSync(WORLD, 'utf8'));
const cands = (w.players ?? []).filter((p) => p.accountId === ACC);
if (!cands.length) { console.error('seed-s3-items: 存档里没有 accountId=' + ACC); process.exit(1); }
cands.sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0));
const p = cands[0];
p.items = p.items ?? [];

// ① 货币：保证买得起最贵的实物商品（探针会挑 price <= 持有量 的行）
p.money = Math.max(Number(p.money ?? 0), MONEY);
p.gold = Math.max(Number(p.gold ?? 0), MONEY);

// ② 装备包 1 件：先清掉同 uuid，再放进 bag 4 的空位（0..15，装备包行宽 16）
p.items = p.items.filter((x) => x.uuid !== EQ_UUID);
const used4 = new Set(p.items.filter((x) => Number(x.bag) === 4).map((x) => Number(x.slot)));
let slot4 = -1;
for (let i = 0; i < 16; i++) if (!used4.has(i)) { slot4 = i; break; }
// 满包时按 bagslot.ts firstFreeSlot 的口径续排 max+1（客户端装备行宽 16，超出部分靠滚动）
if (slot4 < 0) slot4 = p.items.filter((x) => Number(x.bag) === 4).reduce((m, x) => Math.max(m, Number(x.slot ?? -1) + 1), 0);
p.items.push({ uuid: EQ_UUID, tempId: EQ_TEMP, count: 1, bag: 4, slot: slot4 });

// ③ 三封系统邮件（type=1 是客户端 MailDlg 默认页签）
const now = Date.now();
const mk = (id, title, items, createdAt) => ({ id, type: 1, status: 0, title, msg: '', items, createdAt, claimed: false });
p.mails = (p.mails ?? []).filter((m) => ![MAIL1, MAIL2, MAIL3].includes(String(m.id)));
p.mails.push(mk(MAIL1, 'S3E2E 道具附件', [{ tempId: 'I0110107', count: 2 }], now - 3000));
p.mails.push(mk(MAIL2, 'S3E2E 装备附件', [{ tempId: 'F02000012', count: 1 }], now - 2000));
p.mails.push(mk(MAIL3, 'S3E2E 一键领取', [{ tempId: 'I0110107', count: 1 }], now - 1000));

writeFileSync(WORLD, JSON.stringify(w));
console.log('SEED s3-items player=' + p.id + ' equip=' + EQ_TEMP + '@4#' + slot4 + ' mails=' + [MAIL1, MAIL2, MAIL3].join(',') + ' money=' + p.money);