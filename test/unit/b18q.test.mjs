// r368 Batch 18Q：新手开场按官服走（首环保持可接 + 登录帧序 S2C_4 在 S2C_11/24 之前）的回归钉。
//
// 依据（三份诊断报告 /workspace/.tmp/b18n|b18o|b18p/report.md + 官服 001 逐帧）：
//   ① 官服 t=9~17 HUD 是「点击前往接取新的主线任务」= 主线停在 acceptable；t=17 点西兰斯出现任务行，
//      t=18 详情，t=19 接取（C2S_421）。服务端若在登录后 1.2s 代接，TaskNpcDlg 的 listTask 恒空
//      （client-hot/TaskManager.ts checkNpcTask 只遍历 acceptabletasks），GuideData2 的 welcome 链
//      firsttask1/firsttask2 找不到目标节点 ⇒ 断在 firsttask3 之前 ⇒ 退回 setskill 旁路（无遮罩、首帧纯气泡、
//      热点与右下「设置快捷食物」重叠）⇒ 技能引导全程失效。
//   ② 官服 20261124-s1 帧序：S2C_3 → S2C_4 → S2C_8 ×11 → S2C_11 → S2C_24。我方旧实现把
//      pushFullPlayerSnapshot（11+24）排在 S2C_4 之前，客户端 PlayerAttrChangeManager.setPlayerAttr
//      的 if(null==n||null==l)return 会把整帧丢掉 ⇒ net_usingEquipIndex(20029) 停在默认 2 ⇒ 首开角色面板裸模。
// 数据纪律：本文件只读源码做锚点断言（server/data 是 gitignored 的本地表，CI 干净 checkout 没有它）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

test('b18q :: 首环豁免表只含 TM1001002，且 autoAcceptMainlineTasks 真的用它跳过', () => {
  const src = read('server/src/modules/task/index.ts');
  assert.match(src, /const NEWBIE_FIRST_MAINLINES = new Set\(\['TM1001002'\]\);/, '首环豁免表必须只含 TM1001002');
  assert.match(src, /const newbie = inNewbieOpening\(p\);/, '必须按「是否仍在新手开场」判定，而不是无条件豁免');
  assert.match(src, /if \(newbie && NEWBIE_FIRST_MAINLINES\.has\(id\)\) \{/, '豁免分支必须同时要求 newbie 与该表命中');
  assert.match(src, /TASK AUTOTAKE skip-newbie-first /, '跳过时必须有审计日志（便于真机对日志）');
  // 豁免之后必须落到 acceptTaskCore，主线续接不能被整段删掉
  assert.match(src, /if \(acceptTaskCore\(ctx, p, id, 'mainline-auto'\)\) n\+\+;/, '非首环主线仍要自动接取');
});

test('b18q :: inNewbieOpening 只在「无进行中任务 + 无已完成任务」时为真（首环之后不再豁免）', () => {
  const src = read('server/src/modules/task/index.ts');
  const i = src.indexOf('function inNewbieOpening');
  assert.ok(i > 0, 'anchor missing: function inNewbieOpening');
  const body = src.slice(i, src.indexOf('\n}', i));
  assert.match(body, /if \(\(p\.tasks \?\? \[\]\)\.length > 0\) return false;/, '有进行中任务 ⇒ 不是新手开场');
  assert.match(body, /if \(done\.length > 0\) return false;/, '有已完成任务 ⇒ 不是新手开场');
  assert.match(body, /return true;/, '两者都空 ⇒ 新手开场');
  // 坏样本：把「有 doneTasks 也豁免」的写法喂进来，同一条判据必须红
  const badBody = 'const done = p.doneTasks ?? []; if (false) return false; return true;';
  assert.doesNotMatch(badBody, /if \(done\.length > 0\) return false;/, '坏样本必须缺 done 守卫（否则这条断言是假的）');
});

test('b18q :: 登录帧序：pushFullPlayerSnapshot 排在 loginBatch.pushExtend 之后（S2C_4 → S2C_11/24）', () => {
  const src = read('server/src/modules/auth/index.ts');
  const iExt = src.indexOf('loginBatch.pushExtend(ctx);');
  const iSnap = src.indexOf('pushFullPlayerSnapshot(ctx);');
  assert.ok(iExt > 0, 'anchor missing: loginBatch.pushExtend(ctx);');
  assert.ok(iSnap > 0, 'anchor missing: pushFullPlayerSnapshot(ctx);');
  assert.ok(iSnap > iExt, 'S2C_11/24 必须在 S2C_4 之后（否则客户端整帧丢弃，20029 停在默认 2）');
  // 坏样本：把两者顺序写反，同一条比较必须红
  const badSrc = 'pushFullPlayerSnapshot(ctx);\nloginBatch.pushExtend(ctx);';
  assert.ok(!(badSrc.indexOf('pushFullPlayerSnapshot(ctx);') > badSrc.indexOf('loginBatch.pushExtend(ctx);')),
    '坏样本（旧的 11/24 在前）必须被同一条判据判红');
});

test('b18q :: 首环停在可接态的那两条登录帧注释仍然在位（S2C_3 attrs 路径不依赖 GlobalData.player）', () => {
  const src = read('server/src/modules/auth/index.ts');
  assert.match(src, /r368 Batch 18Q（P0）：pushFullPlayerSnapshot/, '必须留下批次锚点注释');
  assert.match(src, /GlobalData\.player/, '注释里要写清根因（客户端 GlobalData.player 守卫）');
  assert.match(src, /20029/, '注释里要写清症状键（net_usingEquipIndex）');
});
