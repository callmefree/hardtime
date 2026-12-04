// 藏品「收集」进度表：客户端 CangManager.sortCardjItem 会对该表每一行做
// playerData.Cardsj.get(id).status 取值，缺任何一条就是 undefined.status 抛 TypeError。
// 服务端没有收藏玩法，就把所有条目以 status=0、num=0 全量下发，保证 UI 不炸。
import { readFileSync } from 'node:fs';

let ids: string[] | null = null;

export function sjIds(): string[] {
  if (ids) return ids;
  const raw = readFileSync(new URL('../../../data/config/CangPinShouJiData.txt', import.meta.url).pathname, 'utf8');
  ids = raw
    .split('\n')
    .slice(2)
    .map((line) => line.split('`')[0]?.trim())
    .filter((x): x is string => !!x && /^\d+$/.test(x));
  return ids;
}

export function blankCardsj() {
  return sjIds().map((uuid) => ({ uuid, status: 0, num: 0 }));
}
