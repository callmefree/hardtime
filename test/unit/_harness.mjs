// test/unit/_harness.mjs —— U 类纯单元探针迁移到 node:test 的公共报告壳（Batch 7A / P4 第一片）
// 原探针用自建 ck/eq + process.exit 做断言；迁移后每条断言 = 一个 node:test 用例，
// 断言逻辑逐字不变，只换外壳：ok 通过，否则 assert.fail 并带上原探针的 extra/失败串。
import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * 把探针收集的断言行注册成 node:test 用例。
 * 行格式（三种都支持）：[name, ok] / [name, ok, extra] / { tag, name, ok }。
 * @param {Array} checks 探针按原顺序收集的断言行
 * @param {string} label 用例名前缀（一般写探针名，如 'combatlog'）
 */
export function reportUnit(checks, label) {
  for (const row of checks) {
    let name, ok, extra, skip;
    if (Array.isArray(row)) {
      name = row[0]; ok = !!row[1]; extra = row[2]; skip = row[3];
    } else {
      name = (row.tag ? '[' + row.tag + '] ' + row.name : row.name); ok = !!row.ok; extra = row.extra; skip = row.skip;
    }
    // 第 4 位 / row.skip：依赖 gitignored 数据（server/data）的断言在干净树（CI）里 skip 而不是红。
    const opts = skip ? { skip: typeof skip === 'string' ? skip : 'no server/data' } : undefined;
    test(label + ' :: ' + name, opts, () => {
      if (!ok) assert.fail(extra === undefined || extra === '' ? name : name + ' :: ' + extra);
    });
  }
}

/**
 * { pass, fails } 风格的等价入口：每个失败名注册一条必然失败的用例；
 * 无失败时不注册（原探针的 pass 计数由用例总数体现）。
 * @param {string[]} fails 原探针 fails 数组
 * @param {string} label 用例名前缀
 */
export function reportNames(fails, label) {
  for (const name of fails) {
    test(label + ' :: ' + name, () => { assert.fail(name); });
  }
}