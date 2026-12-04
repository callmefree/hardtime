// 迁移自 tools/check-coop-combat.mjs（原探针保留，Batch 7A / P4 第一片）
import { readFileSync } from 'node:fs';
import { readServerSource } from '../../tools/lib/server-src.mjs';
import { reportUnit } from './_harness.mjs';

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);

async function unit() {
  const S = await import('../../server/src/core/scene.ts');
  S.sceneReset();
  const pub = S.sceneEnsure('m1003', 'm1003', 'public');
  const solo1 = S.sceneEnsure('f1001#p:u1', 'f1001', 'solo');
  const solo2 = S.sceneEnsure('f1001#p:u2', 'f1001', 'solo');
  const room1 = S.sceneEnsure('f1001#r:ra', 'f1001', 'room');
  const guildA = S.sceneEnsure('fbp001#g:ga', 'fbp001', 'guild');
  const guildB = S.sceneEnsure('fbp001#g:gb', 'fbp001', 'guild');
  ck('四层 tier key 全隔离（public/solo/room/guild 互不复用）',
    new Set(S.sceneKeys()).size === 6 && pub !== solo1 && solo1 !== solo2 && solo1 !== room1 && guildA !== guildB);
  ck('同图不同公会 Boss 场景互不共享（fbp001#g:ga ≠ #g:gb）', guildA !== guildB);
  ck('同图不同玩家单人副本互不共享（#p:u1 ≠ #p:u2）', solo1 !== solo2);
  ck('场景 drops/monsters 是独立 Map', pub.drops !== solo1.drops && pub.monsters !== guildA.monsters);
  // 贡献者集合惰性创建 + 清空
  const m = S.sceneMonster({ id: 'x', tId: 'Mb1003001', lv: 9, hp: 30, maxHp: 30, x: 0, y: 0, dead: false });
  S.attackersOf(m).add('p1'); S.attackersOf(m).add('p2');
  ck('attackers 记录两名贡献者', S.attackersOf(m).size === 2);
  S.attackersOf(m).clear();
  ck('attackers 重生可清空', S.attackersOf(m).size === 0);
  S.sceneReset();

  const idx = readServerSource();
  ck('C2S_111 扇出旁观者（q.send(111 …) 字面量）', /q\.send\(111, castBody, 0, 0\)/.test(idx));
  ck('S2C_13 移动扇出（sendMonsterStep 内字面量 13）', /\.send\(13,/.test(idx));
  ck('S2C_18 掉落扇出（q.send(18 …) 字面量）', /q\.send\(18, dropBody, 0, 0\)/.test(idx));
  ck('S2C_21 移除广播（broadcastDropRemoval 内字面量 21）', /for \(const q of sceneOthers[\s\S]{0,120}q\.send\(21, body, 0, 0\)/.test(idx));
  ck('C2S_55 原子摘除（get + delete 相邻）', /const drop = ctx\.drops\.get\(id\);[\s\S]{0,160}ctx\.drops\.delete\(id\)/.test(idx));
  ck('guild Boss 伤害/血量真源读 guild.boss slot（gbMapState）', readFileSync('server/src/modules/guild/guildboss.ts', 'utf8').includes('export function gbMapState'));
  ck('贡献者归属只按 attackers（killContributors 内 attackersOf）', /function killContributors[\s\S]{0,900}attackersOf\(m\)\.has\(qid\)/.test(idx));
  ck('tuoguan 只击杀连接（tuoguanKillReport(ctx, m.tId, gain）', /tuoguanKillReport\(ctx, m\.tId, gain, roll\.money, roll\.items\)/.test(idx));
}

await unit();

reportUnit(checks, 'coop-combat');
