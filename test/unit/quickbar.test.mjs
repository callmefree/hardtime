// 迁移自 tools/check-quickbar.mjs（原探针保留，Batch 7A / P4 第一片）
import { readFileSync } from 'node:fs';
import { readServerSource } from '../../tools/lib/server-src.mjs';
import { reportUnit } from './_harness.mjs';

const checks = [];
const t = (name, cond, extra) => checks.push([name, !!cond, extra]);

const SRC = readServerSource();
const at = SRC.indexOf('  188: (d, ctx, uuid) => {');
const end = at < 0 ? -1 : SRC.indexOf('\n  },', at);
const body = at < 0 || end < 0 ? '' : SRC.slice(at, end);
const codeOnly = body.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
t('U1 188 handler 存在且不是单行回显', at > 0 && body.split('\n').length > 5, 'lines=' + body.split('\n').length);
t('U2 不再硬编码 skillId 10004', !codeOnly.includes("'10004'") && !codeOnly.includes('\"10004\"'));
t('U3 写入真存档 p.skillQuick', codeOnly.includes('p.skillQuick = rows'));
t('U4 上传值参与过滤（不再只用 _d）', codeOnly.includes('d?.skillQuick') && !body.includes('(_d,'));
t('U5 落盘 world.save', codeOnly.includes('world.save()'));
t('U6 空列表只回 code=-1（不发 0 字节 code=0 帧）', codeOnly.includes('ackCode(ctx, 188, -1, uuid)'));
const store = readFileSync('server/src/core/store.ts', 'utf8');
t('U7 store 有 skillQuick 字段', store.includes('skillQuick?:'));
t('U8 登录载荷带 skillQuick', SRC.includes('skillQuick: p.skillQuick ?? []'));
// 第 228 轮复核 P1：196 的 skillQuick 会被客户端 SkillManager.skillOrderUseResp 拿去 initSkillQuickData
// （先 clear 整张快捷栏再按 196 重建），硬编码单格会把 188 保存的栏位整体顶掉。
t('U8b 196 下发 p.skillQuick 真台账（不再硬编码单格）', SRC.includes('p.skillQuick') && !/skillQuick:\s*\[\{\s*index:\s*0,\s*skillId:\s*'10004'\s*\}\s*\]\s*,?\s*\n\s*\}\s*,\s*0,\s*0\);/.test(SRC));
t('U8c 196 只在存档为空时才用单格兜底', SRC.includes(": [{ index: 0, skillId: '10004' }]"));
const hotProto = readFileSync('proto/hot/gamepb.proto', 'utf8');
const oldProto = readFileSync('proto/gamepb.proto', 'utf8');
t('U9 两版 proto 的 LoginPlayerExtendRes 都有 tag11 skillQuick', /repeated SkillQuick skillQuick = 11;/.test(hotProto) && /repeated SkillQuick skillQuick = 11;/.test(oldProto));
t('U10 SkillQuick 字段是 index/skillId/auto', /message SkillQuick \{\s*int32 index = 1;\s*string skillId = 2;\s*int32 auto = 3;/.test(hotProto));

reportUnit(checks, 'quickbar');
