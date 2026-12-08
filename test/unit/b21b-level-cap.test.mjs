// 21B 等级上限 / 经验倍率闸门单测。
// 改前必红：旧 applyExp 无上限 ⇒ lv60 会继续升到 61/62，test「满级不再升级」直接失败。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyExp, attrsOf, maxExpOf, maxLvOf, spiritMaxExpOf } from '../../server/src/core/progress.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');

function P(over = {}) {
  return { id: 't1', accountId: 'a1', name: 'n1', race: 1, vocation: 1, sex: 1, lv: 1, exp: 0,
    mapId: 'm1001', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0, items: [], tasks: [], ...over };
}

test('上限读表：ConstantData.versionMaxLv = 60', () => {
  assert.equal(maxLvOf(), 60);
});

test('满级不再升级：lv59 拿巨量经验只到 60，经验停在满条', () => {
  const p = P({ lv: 59, exp: 0 });
  const r = applyExp(p, maxExpOf(59) * 50);
  assert.equal(p.lv, 60, 'lv 必须停在 60（旧实现会涨到 60 以上）');
  assert.equal(r.gained, 1, '只该升 1 级');
  assert.equal(p.exp, maxExpOf(60), '经验封顶在满条');
});

test('已满级再加经验：等级不动、net_exp 不增长（不再累加）', () => {
  const p = P({ lv: 60, exp: maxExpOf(60) });
  applyExp(p, 999999);
  assert.equal(p.lv, 60);
  assert.equal(p.exp, maxExpOf(60));
  assert.ok(p.spiritExp > 0, '溢出进灵力经验');
  assert.ok(p.spiritExp <= spiritMaxExpOf(), '灵力经验不超过 spiritMaxExp');
});

test('历史超上限存档（lv67）不崩、不继续升级、经验压回满条', () => {
  // 低于满条的旧经验不再累加（等迁移脚本统一回调），高于满条的立刻压回，避免客户端超条。
  const p = P({ lv: 67, exp: 4373 });
  const r = applyExp(p, 5000);
  assert.equal(p.lv, 67, '不因超上限而崩或倒退');
  assert.equal(r.leveled, false, '不得再触发升级');
  assert.ok(p.exp <= maxExpOf(60), '经验不得超过满条');
  const q = P({ lv: 67, exp: maxExpOf(60) + 999 });
  applyExp(q, 0);
  assert.equal(q.exp, maxExpOf(60), '超条经验必须压回满条');
});

test('attrsOf：只有满级才下发 net_spiritExp(20053)，低等级帧逐字不变', () => {
  const lo = attrsOf(applyExp(P({ lv: 10, exp: 0 }), 0));
  assert.ok(!lo.some((kv) => kv.key === 20053), 'lv<60 不许出现 20053（否则经验条被切成蓝条）');
  const hi = attrsOf(applyExp(P({ lv: 60, exp: maxExpOf(60) }), 0));
  assert.ok(hi.some((kv) => kv.key === 20053), '满级必须下发 20053');
});

test('expRate：HARDTIME_EXP_RATE 生效且默认 1.0 原值直通', async () => {
  const mod = await import('../../server/src/core/rates.ts');
  process.env.HARDTIME_EXP_RATE = '1';
  mod.reloadRates();
  const a = P({ lv: 1, exp: 0 });
  applyExp(a, 10);
  assert.equal(a.exp, 10, 'rate=1 必须逐字不变');
  process.env.HARDTIME_EXP_RATE = '3';
  mod.reloadRates();
  const b = P({ lv: 1, exp: 0 });
  applyExp(b, 10);
  assert.equal(b.exp, 30, 'rate=3 应三倍');
  delete process.env.HARDTIME_EXP_RATE;
  mod.reloadRates();
});

test('静态闸门：全仓禁止直接改 p.exp（必须走 applyExp）', () => {
  const hits = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir)) {
      const f = join(dir, e);
      const st = statSync(f);
      if (st.isDirectory()) { walk(f); continue; }
      if (!f.endsWith('.ts')) continue;
      if (f.endsWith(join('core', 'progress.ts'))) continue;
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/\b(?:p|qp|pl)\.exp\s*\+=\s*(?!0\b)/.test(line)) hits.push(f + ':' + (i + 1) + ' ' + line.trim());
      });
    }
  };
  walk(join(ROOT, 'server', 'src'));
  assert.deepEqual(hits, [], '发现绕过 applyExp 的经验入口：\n' + hits.join('\n'));
});
