import { readFileSync } from 'node:fs';

// 官服刷怪/点位数据表（P5-4 S6：从 index.ts 原样下沉，index 与 modules/combat_scene 共用）。
// 只改 import.meta.url 深度：server/src/core/ → ../../data/（AGENTS §2.10）。
// r292：官方刷怪表（官服抓包 S2C_17 提取，tools/extract-official-spawns.mjs 生成）。
//   maps[mapId] = { tId: [{x,y}...] }；instances[mapId] = [{id,tId,x,y,obs}]——官服真实例，
//   怪 id 用官服原值（M787388 等），保证回放官服 C2S_111 targetId 98.4% 直接命中我方世界。
const OFFICIAL_SPAWNS: { maps: Record<string, Record<string, { x: number; y: number }[]>>; instances: Record<string, Array<{ id: string; tId: string; x: number; y: number }>> } = (() => {
  try {
    const j = JSON.parse(readFileSync(new URL('../../data/spawns-official.json', import.meta.url).pathname, 'utf8'));
    return { maps: j.maps ?? {}, instances: j.instances ?? {} };
  } catch {
    return { maps: {}, instances: {} };
  }
})();

// 第 272 轮：官方点位库。客户端 4 张带坐标的表（TuiJianGuaJiData / TuijianGuajiMonster[BuLuo] /
//   TbcTuijianGuajiMonster）合计 1205 条 map,x,y,monsterId 真值，由 tools/gen-points.mjs 生成。
// 野外图有点位就走这里（静态点 + 固定重生），不再围绕玩家凭空刷。
const OFFICIAL_POINTS: Record<string, { tId: string; x: number; y: number; src: string }[]> = (() => {
  try {
    const j = JSON.parse(readFileSync(new URL('../../data/official-points.json', import.meta.url).pathname, 'utf8')) as {
      maps?: Record<string, { tId: string; x: number; y: number; src: string }[]>;
    };
    return j.maps ?? {};
  } catch {
    return {};
  }
})();
// r292：官服实测同实例重现间隔中位 5.45s（captures/official/20261124-s1 的 78 个样本），
// 原 60s 与官服节奏不符（加速回放时怪长期 dead ⇒ C2S_111 targetId 命不中）。
const OFFICIAL_RESPAWN_SEC = Number(process.env.OFFICIAL_RESPAWN_SEC ?? 6);
// r292：官服 AOI 推怪半径（20261124-s1 实测怪距玩家中位 11.4 / p90 15.3 / max 41.4，取 p90 上取整）
const OFFICIAL_AOI_RADIUS = Number(process.env.OFFICIAL_AOI_RADIUS ?? 16);

export { OFFICIAL_SPAWNS, OFFICIAL_POINTS, OFFICIAL_RESPAWN_SEC, OFFICIAL_AOI_RADIUS };