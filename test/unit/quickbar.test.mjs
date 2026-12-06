// test/unit/quickbar.test.mjs —— 188 快捷技能栏的**残余静态守卫**（Batch 7A 迁移版 → Batch 7C / r340 改写）
//
// r340 变更：原 U1–U6 逐字复制了 tools/check-quickbar.mjs 的源码文本断言（`codeOnly.includes('p.skillQuick = rows')`、
// `!includes('10004')`、`includes('world.save()')` …）。这些断言只证明「字面量还在」，且切片失败时负向恒真；
// 行为版已迁到 test/behavior/quickbar188.test.mjs（注册 bag_equip → resolveHandler(188) → 驱动 → 断言回包/副作用），
// 本文件只保留离线行为层驱动不到的部分：store 字段、登录载荷接线、196 下发、两版 proto 定义。
// 原探针 tools/check-quickbar.mjs 保留（U1–U6 已加「锚点必中」自检）。
import { readFileSync } from 'node:fs';
import { readServerSource } from '../../tools/lib/server-src.mjs';
import { reportUnit } from './_harness.mjs';

const checks = [];
const t = (name, cond, extra) => checks.push([name, !!cond, extra]);

const SRC = readServerSource();
const store = readFileSync('server/src/core/store.ts', 'utf8');
t('U7 store 有 skillQuick 字段', store.includes('skillQuick?:'));
t('U8 登录载荷带 skillQuick', SRC.includes('skillQuick: p.skillQuick ?? []'));
// 第 228 轮复核 P1：196 的 skillQuick 会被客户端 SkillManager.skillOrderUseResp 拿去 initSkillQuickData
// （先 clear 整张快捷栏再按 196 重建），硬编码单格会把 188 保存的栏位整体顶掉。
t('U8b 196 下发 p.skillQuick 真台账（不再硬编码单格）', SRC.includes('p.skillQuick') && !/skillQuick:\s*\[\{\s*index:\s*0,\s*skillId:\s*'10004'\s*\}\s*\]\s*,?\s*\n\s*\}\s*,\s*0,\s*0\);/.test(SRC));
// r362 Batch 18B（P0）：旧 U8c 钉的是「空栏时 196 兜底一格 10004」——那正是 setskill 引导不触发的
// 真根因：196 走 QuickBarManager.initSkillQuickData（先 clear 再灌入）⇒ 首登 0.8s 后 skillQuickMap.size
// 从 0 变 1，而引导入口条件是 0==skillQuickMap.size（client-hot/PlayerControl.ts onFrame）。
// 现在钉「空栏不发 196」+ 引导入口依赖的登录载荷仍为空数组。
t('U8c 空栏不发 196（不再用单格 10004 兜底）',
  !SRC.includes(": [{ index: 0, skillId: '10004' }]") && SRC.includes("SKILLQUICK PUSH 196 skip-empty"));
const hotProto = readFileSync('proto/hot/gamepb.proto', 'utf8');
const oldProto = readFileSync('proto/hot/gamepb.proto', 'utf8');
t('U9 两版 proto 的 LoginPlayerExtendRes 都有 tag11 skillQuick', /repeated SkillQuick skillQuick = 11;/.test(hotProto) && /repeated SkillQuick skillQuick = 11;/.test(oldProto));
t('U10 SkillQuick 字段是 index/skillId/auto', /message SkillQuick \{\s*int32 index = 1;\s*string skillId = 2;\s*int32 auto = 3;/.test(hotProto));

reportUnit(checks, 'quickbar');
