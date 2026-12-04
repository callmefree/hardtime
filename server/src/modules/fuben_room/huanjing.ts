// 第 159 轮：幻境副本 HuanJingFubenView 面板 950 / 951。
//
// 协议（仅 HOT 表；旧表 proto/msgmap.json 里 950/951/952 全不存在）：
//   C2S_950 无包体 → CopyMapViewPlayer：副本内玩家/距离/队长/楼层（与 320/789 同构）
//   C2S_951 无包体 → CopyMapMonster：boss 信息 / 剩余秒 / 宝箱数 / 层数
//
// 客户端硬约束（client-hot/HuanJingFubenView.ts 实测）：
//   ① updatePlayers 读 t.floor 写 huanjingFloor，然后并行遍历 t.players[n] 与 t.dis[n]：
//      players/dis 必须非空、等长、同序；每行的 playerMsg.touxiangId/touxiangKuangId 必须是字符串，
//      vocation 必须是职业数组合法下标。copyViewBody 已经满足这些不变量。
//   ② S2C_951 用 Number(i.leftime) 起倒计时，并直接 i.boxCount 拼文本：leftime 必须可 Number、boxCount 必须存在。
//   ③ bossInfo 至少 1 行（面板/DLL 直接读 bossInfo[0]）。
//
// 配置：HuanjingPassRewardData.txt 按反引号分列，type=1 行有 ceng / mapId / monsterArr / monsterScale。
// 用 monsterArr 里的真实怪物 id 经 getMonster 取等级/血量，合成 DmjMonsterView 交给 dmjBossInfoPayload。
import { readFileSync } from 'node:fs';
import { getMonster } from '../../core/monsters.ts';
import { dmjBossInfoPayload, type DmjMonsterView } from './damijing.ts';

const SEP = String.fromCharCode(96);

interface HjRow {
  id: string;
  type: number;
  ceng: number;
  mapId: string;
  monsterArr: string[];
}

let cache: HjRow[] | null = null;

/** HuanjingPassRewardData.txt 的 type=1 行（幻境通关层）。 */
export function hjRows(): HjRow[] {
  if (cache) return cache;
  let rows: HjRow[] = [];
  try {
    const text = readFileSync(new URL('../../../data/config/HuanjingPassRewardData.txt', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = text.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    const iType = head.indexOf('type');
    const iCeng = head.indexOf('ceng');
    const iMap = head.indexOf('mapId');
    const iMonsters = head.indexOf('monsterArr');
    rows = lines.slice(2).map((line) => {
      const c = line.split(SEP);
      return {
        id: String(c[0] ?? ''),
        type: Number(c[iType] ?? 0) || 0,
        ceng: Number(c[iCeng] ?? 0) || 0,
        mapId: String(c[iMap] ?? ''),
        monsterArr: String(c[iMonsters] ?? '').split(';').map((x) => x.trim()).filter(Boolean),
      };
    }).filter((r) => r.type === 1 && r.id);
  } catch {
    rows = [];
  }
  cache = rows;
  return rows;
}

/** 该幻境地图的最小层（默认 1）。 */
export function hjFloorOf(mapId: string): number {
  const rows = hjRows().filter((r) => !mapId || r.mapId === mapId);
  const cengs = rows.map((r) => r.ceng).filter((n) => n >= 1);
  return cengs.length ? Math.min(...cengs) : 1;
}

/** 按 (mapId, ceng) 取该层真实怪物；没有配置时回退到同图最小层，再没有则造一条占位行。 */
export function hjMonsterViews(mapId: string, cengRaw: unknown): DmjMonsterView[] {
  const ceng = Number(cengRaw) || hjFloorOf(mapId);
  const row = hjRows().find((r) => r.mapId === mapId && r.ceng === ceng)
    ?? hjRows().find((r) => r.mapId === mapId && r.ceng === hjFloorOf(mapId));
  const ids = row?.monsterArr?.length ? row.monsterArr : ['Hjfb_1_01_XG01'];
  return ids.map((id, i) => {
    const def = getMonster(id);
    const hp = Math.max(1, Math.round(Number(def?.maxHp ?? 1000) || 1000));
    return { id: id + '-hj' + i, tId: id, x: 20 + (i % 3) * 3, y: 17 - Math.floor(i / 3) * 3, lv: Number(def?.lv ?? 1) || 1, hp, maxHp: hp };
  });
}

/** CopyMapMonster 载荷：bossInfo >=1，leftime 为可 Number 毫秒数，boxCount >=1。 */
export function hjMonsterPayload(mapId: string, cengRaw: unknown, leaderId: string): Record<string, unknown> {
  const ceng = Number(cengRaw) || hjFloorOf(mapId);
  return {
    ...dmjBossInfoPayload(mapId, hjMonsterViews(mapId, ceng), {
      leftime: 300000, boxCount: 1, allocationType: 4, teamMode: 0, leaderId: String(leaderId ?? ''), rewardStatus: 0,
    }),
    ceng,
  };
}
