// tools/mp5/seed5.mjs — 把隔离 world 副本幂等预置成 5 个可登录账号（test1..test5）。
// 只写 world 副本，不碰 server/data/world.json（除非显式传该路径）。
import { readFileSync, writeFileSync, renameSync } from 'node:fs';

export const ACCOUNTS = ['test1', 'test2', 'test3', 'test4', 'test5'];

function clonePlayer(base, i) {
  const p = JSON.parse(JSON.stringify(base));
  p.accountId = `test${i}`;
  p.id = `pm5t${i}`;
  p.name = `五人组${i}号`;
  p.money = 100000 + i * 1000;
  p.gold = 0;
  p.guild = undefined;
  p.friends = [];
  p.mails = [];
  p.auctions = [];
  p.liaotian = {};
  p.tuoguan = undefined;
  p.tbc = undefined;
  p.tuanben = undefined;
  p.rank = undefined;
  p.worldBoss = undefined;
  p.hjzc = undefined;
  p.battlefront = undefined;
  p.hexfield = undefined;
  p.bank = undefined;
  // 克隆体的物品 uuid 全部加后缀：5 个号背包里不能出现同一个 uuid（拍卖/银行按 uuid 索引）。
  const fix = (o) => {
    if (Array.isArray(o)) return o.forEach(fix);
    if (o && typeof o === 'object') {
      if (typeof o.uuid === 'string' && o.uuid) o.uuid = `${o.uuid}-p${i}`;
      for (const v of Object.values(o)) fix(v);
    }
  };
  fix(p.items);
  return p;
}

/** 幂等：test1 保留原角色（清社交字段），test2..test5 缺则克隆 test1。返回 5 个角色摘要。 */
export function seedFive(worldPath, { keepTest1 = true } = {}) {
  const w = JSON.parse(readFileSync(worldPath, 'utf8'));
  const players = w.players ?? [];
  const base = players.find((p) => p.accountId === 'test1');
  if (!base) throw new Error('world 里没有 test1 角色，无法克隆');
  const out = [];
  for (let i = 1; i <= 5; i += 1) {
    const acc = `test${i}`;
    let p = players.find((x) => x.accountId === acc);
    // test2..test5 一律以 test1 为模板重建：基线 world 里的 test2 是 lv50 的联机档，等级/背包与其余 4 人不同，
    // 会让副本/竞技场/拍卖的结论混入「号本身不一样」的噪声。
    if (i > 1) {
      const fresh = clonePlayer(base, i);
      if (p) Object.assign(p, fresh); else { p = fresh; players.push(p); }
    } else if (!p) { p = clonePlayer(base, i); players.push(p); }
    // 5 个号一律清空社交面（公会/好友/邮件/拍卖/私聊/银行）：体检要从「互不认识」的干净初值起步。
    p.guild = undefined; p.friends = []; p.mails = []; p.auctions = [];
    p.liaotian = {}; p.bank = undefined;
    // 5 个号必须落在同一张图同一片 AOI 内，否则「同场景互见」测的是跨场景（test2 基线档可能停在别的地图）。
    p.mapId = base.mapId;
    p.x = Number(base.x ?? base.mapX ?? 50);
    p.y = Number(base.y ?? base.mapY ?? 29);
    p.mapX = Number(base.mapX ?? 50);
    p.mapY = Number(base.mapY ?? 29);
    p.returnMapId = undefined;
    out.push({ acc, id: p.id, name: p.name, money: p.money, mapId: p.mapId });
  }
  w.players = players;
  const tmp = worldPath + '.tmp';
  writeFileSync(tmp, JSON.stringify(w, null, 2));
  renameSync(tmp, worldPath);
  return out;
}

if (process.argv[1] && process.argv[1].endsWith('seed5.mjs')) {
  const path = process.argv[2];
  if (!path) { console.log('usage: node tools/mp5/seed5.mjs <world.json>'); process.exit(2); }
  console.log(JSON.stringify(seedFive(path), null, 2));
}
