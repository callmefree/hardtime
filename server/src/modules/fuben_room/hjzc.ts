/** 第 104 轮：幻境战场 HJZC（fhjzc10001–10003）场景态与九号载荷。
 *
 * 协议：2091 RobotAccepttask（任务进度）/ 2094 Partners（同场景其他玩家）/ 2096 踢人 / 2098 进战场 /
 * 2099 MzTeam（队伍）/ 2100 MapObjPositionInfo（据点与采集物）/ 2101 HuiJinInfo（倒计时与任务进度）/
 * 2102 Int3Msg（战场能量）/ 2104 公会属性开关。
 *
 * 配置来自 server/data/config/HJZC*.txt（与客户端同名表一致，从 backups/cache-20261114-after/gamecaches/*.bin 提取）：
 * HJZCConstData{unlock_1..3 / openTime / power=100 / dayEnterCount=5 / playerMaxNum=20}、
 * HJZCMapData{mapId mapname bossTimeDamage}、HJZCTaskData{HJ0001..HJ0005，finishConditionPars = 事件类型,目标次数}、
 * HJZCGiftData{体力补给礼包}。
 *
 * 场景（据点/矿石/宝箱）是进程内内存态；每日进度存 PlayerRecord.hjzc（按自然日重置）。
 * 采集用玩家真实坐标（C2S_13/14 写入的 mapX/mapY，第 103 轮已统一坐标来源）：走到节点 2 格内即采集。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

function readTable(name: string): string[][] {
  let text = '';
  try {
    text = readFileSync(new URL('../../../data/config/' + name, import.meta.url), 'utf8');
  } catch {
    return [];
  }
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.length > 0)
    .slice(2)
    .map((l) => l.split(SEP));
}

export const HJ_MAP_PREFIX = 'fhjzc';
/** 采集物重置间隔（客户端 2101 的 boxRefTime/jyRefTime/oreRefTime 就是它的剩余秒数） */
/** 采集物重置间隔（可用 HJ_NODE_CD_MS 覆盖，探针在隔离服上设成 2000 ms 以便反复验证） */
export const HJ_NODE_COOLDOWN_MS = Number(process.env.HJ_NODE_CD_MS ?? 60 * 1000);
/** 单场时长：5400 秒（90 分钟）以内，客户端 2101 的 leftime 就是它的剩余秒数 */
export const HJ_SCENE_MS = 90 * 60 * 1000;

function constMap(): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of readTable('HJZCConstData.txt')) {
    if (!r[0]) continue;
    out.set(String(r[0]).trim(), String(r[1] ?? '').trim());
  }
  return out;
}

export function hjzcConst(key: string, fallback = ''): string {
  return constMap().get(key) ?? fallback;
}

export function hjzcConstInt(key: string, fallback: number): number {
  const raw = hjzcConst(key, '');
  if (raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function hjIsSceneMap(mapId: string | undefined | null): boolean {
  return String(mapId ?? '').startsWith(HJ_MAP_PREFIX);
}

export interface HjMapRow { mapId: string; name: string; bossTimeDamage: [number, number][] }

export function hjMapRows(): HjMapRow[] {
  return readTable('HJZCMapData.txt')
    .filter((r) => r[0])
    .map((r) => ({
      mapId: String(r[0]).trim(),
      name: String(r[1] ?? '').trim(),
      bossTimeDamage: String(r[2] ?? '')
        .split(';')
        .filter((x) => x.length > 0)
        .map((pair) => {
          const p = pair.split(',');
          return [Number(p[0] ?? 0), Number(p[1] ?? 0)] as [number, number];
        }),
    }));
}

export function hjMapName(mapId: string): string {
  return hjMapRows().find((m) => m.mapId === mapId)?.name ?? '';
}

export interface HjTask { id: string; awards: [string, number][]; cond: string; target: number; desc: string }

export function hjTasks(): HjTask[] {
  return readTable('HJZCTaskData.txt')
    .filter((r) => r[0])
    .map((r) => {
      const pars = String(r[3] ?? '').split(',');
      return {
        id: String(r[0]).trim(),
        awards: String(r[1] ?? '')
          .split(';')
          .filter((x) => x.length > 0)
          .map((pair) => {
            const p = pair.split(',');
            return [String(p[0] ?? ''), Number(p[1] ?? 0)] as [string, number];
          }),
        cond: String(pars[0] ?? '').trim(),
        target: Number(pars[1] ?? 0),
        desc: String(r[5] ?? '').trim(),
      };
    });
}

/** 采集物 tid（CollectData 里 500 段是箱、503 段是矿，502 段是据点旗） */
export const HJ_NODE_BOX = ['Cj50050101', 'Cj50050102', 'Cj50050103', 'Cj50050104'];
export const HJ_NODE_ORE = ['Cj50050123', 'Cj50050124', 'Cj50050125'];
export const HJ_NODE_FLAG = ['Cj50050105', 'Cj50050108', 'Cj50050111', 'Cj50050114', 'Cj50050117'];

export interface HjNode {
  id: string;
  tid: string;
  kind: 'box' | 'ore' | 'flag';
  x: number;
  y: number;
  own: string;
  takenAt: number;
}

/** 队伍成员 id（队首 = 队主）；2099 的 MzTeam 就由它渲染，2096 踢人从这里移除 */
export interface HjScene { mapId: string; openedAt: number; nodes: HjNode[]; team: string[] }

const scenes = new Map<string, HjScene>();

function nodePos(index: number): { x: number; y: number } {
  return { x: 240 + (index % 8) * 24, y: 260 + Math.floor(index / 8) * 24 };
}

export function hjSceneOf(mapId: string): HjScene {
  const key = String(mapId ?? '');
  const hit = scenes.get(key);
  if (hit) return hit;
  const nodes: HjNode[] = [];
  let i = 0;
  for (const tid of HJ_NODE_BOX) {
    const pos = nodePos(i);
    nodes.push({ id: 'box' + i, tid, kind: 'box', x: pos.x, y: pos.y, own: '', takenAt: 0 });
    i++;
  }
  for (const tid of HJ_NODE_ORE) {
    const pos = nodePos(i);
    nodes.push({ id: 'ore' + i, tid, kind: 'ore', x: pos.x, y: pos.y, own: '', takenAt: 0 });
    i++;
  }
  for (const tid of HJ_NODE_FLAG) {
    const pos = nodePos(i);
    nodes.push({ id: 'flag' + i, tid, kind: 'flag', x: pos.x, y: pos.y, own: 'g0.幻境守军', takenAt: 0 });
    i++;
  }
  const scene: HjScene = { mapId: key, openedAt: Date.now(), nodes, team: [] };
  scenes.set(key, scene);
  return scene;
}

export function hjResetScenes(): void {
  scenes.clear();
}

export interface HjPlayerState { day?: string; enter?: number; counts?: Record<string, number>; guildAtt?: number; map?: string; claimed?: Record<string, number> }

/** 自然日键（本地时区 YYYY-MM-DD）；跨日时把当日进度清空 */
export function hjDayKey(now = Date.now()): string {
  const d = new Date(now);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + dd;
}

export function hjStateOf(p: PlayerRecord, now = Date.now()): HjPlayerState {
  const day = hjDayKey(now);
  if (!p.hjzc) p.hjzc = {};
  const st = p.hjzc;
  if (st.day !== day) {
    st.day = day;
    st.enter = 0;
    st.counts = {};
    st.claimed = {};
  }
  if (!st.counts) st.counts = {};
  return st;
}

/** 玩家当前所在的幻境战场 mapId：优先取存档里的「战场场景标记」（2098 登记），
 * 其次取真实地图（客户端走正常换图进来时 p.mapId 就是 fhjzc*）。都不在战场则回空串。
 * 注意：2098 不能直接改 p.mapId —— fhjzc* 不在 MapConfig 里，改了就成「幽灵地图」，
 * 玩家离开副本时 returnMapId 指过去会 MAP NOT FOUND。 */
export function hjPlayerMap(p: PlayerRecord): string {
  // 只读：不能走 hjStateOf（它会按 now 做跨日清零，测试里用假时间会被顺手清掉进度）
  const mark = String(p.hjzc?.map ?? '');
  if (hjIsSceneMap(mark)) return mark;
  return hjIsSceneMap(p.mapId) ? String(p.mapId) : '';
}

/** 2098 登记战场场景（不动 p.mapId，见 hjPlayerMap 的注释） */
export function hjSetScene(p: PlayerRecord, mapId: string): void {
  hjStateOf(p).map = mapId;
}

export function hjCountOf(p: PlayerRecord, cond: string, now = Date.now()): number {
  const st = hjStateOf(p, now);
  return Number(st.counts?.[cond] ?? 0);
}

/** 战场能量：每个任务计数折 10 点，封顶 HJZCConstData.power（客户端显示 it1/power.value） */
export function hjPowerOf(p: PlayerRecord, now = Date.now()): number {
  const total = hjTasks().reduce((s, t) => s + hjCountOf(p, t.cond, now), 0);
  return Math.min(hjzcConstInt('power', 100), total * 10);
}

export function hjEnter(p: PlayerRecord, now = Date.now()): { ok: boolean; used: number; max: number } {
  const st = hjStateOf(p, now);
  const max = hjzcConstInt('dayEnterCount', 5);
  const used = Number(st.enter ?? 0);
  if (used >= max) return { ok: false, used, max };
  st.enter = used + 1;
  return { ok: true, used: used + 1, max };
}

/** 采集/开箱：玩家坐标 2 格内的节点（60 秒冷却），成功时返回被采集的节点与进度 */
export function hjHarvest(
  p: PlayerRecord,
  now = Date.now(),
  mapId = hjPlayerMap(p),
): { ok: boolean; tid?: string; cond?: string; count?: number; taskId?: string; status?: number } {
  if (!hjIsSceneMap(mapId)) return { ok: false };
  const scene = hjSceneOf(mapId);
  const px = Number(p.mapX);
  const py = Number(p.mapY);
  let best: HjNode | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const n of scene.nodes) {
    if (n.kind === 'flag') continue;
    if (now - n.takenAt < HJ_NODE_COOLDOWN_MS) continue;
    const d = Math.abs(px - n.x) + Math.abs(py - n.y);
    if (d <= 2 && d < bestD) {
      best = n;
      bestD = d;
    }
  }
  if (!best) return { ok: false };
  const cond = best.kind === 'box' ? 'box' : 'ore';
  const st = hjStateOf(p, now);
  const counts = st.counts ?? (st.counts = {});
  counts[cond] = Number(counts[cond] ?? 0) + 1;
  best.takenAt = now;
  const task = hjTasks().find((t) => t.cond === cond);
  return {
    ok: true,
    tid: best.tid,
    cond,
    count: counts[cond],
    taskId: task?.id ?? '',
    status: task && counts[cond] >= task.target ? 2 : 0,
  };
}

/** 任务面板状态：3 = 今天已领（HJZCMuBiaoDlg 隐藏领奖按钮）、2 = 已达标可领、
 * 0 = 未达标。第 174 轮起领奖走 2093，所以状态必须能表达「已领」。 */
export function hjTaskStatusOf(p: PlayerRecord, task: HjTask, now = Date.now()): number {
  const st = hjStateOf(p, now);
  if (st.claimed?.[task.id] === hjDayKey(now)) return 3;
  return hjCountOf(p, task.cond, now) >= task.target ? 2 : 0;
}

/** 2091：RobotAccepttask（list[0].it2 = 当前进度；status 2 = 已达标、3 = 已领，客户端据此点红点） */
export function hjTaskPayload(p: PlayerRecord, now = Date.now()) {
  return {
    robotTask: hjTasks().map((t) => {
      const c = hjCountOf(p, t.cond, now);
      return { id: t.id, status: hjTaskStatusOf(p, t, now), list: [{ it1: 0, it2: c }] };
    }),
  };
}

/** 2092：单条任务进度（采集后补推，客户端 updateTaskData 按 id 覆盖） */
export function hjTaskOnePayload(p: PlayerRecord, taskId: string, now = Date.now()) {
  const t = hjTasks().find((x) => x.id === taskId);
  if (!t) return null;
  const c = hjCountOf(p, t.cond, now);
  return { id: t.id, status: hjTaskStatusOf(p, t, now), list: [{ it1: 0, it2: c }] };
}

/** 2093 任务领奖（IdMsg{str:taskId} → IdMsg{str:taskId}）。
 * code：-1 任务不存在、-2 未达标、-3 今日已领；成功后把当天领奖记录写进 claimed（跨日自动清空）。
 * 注意：客户端收到 S2C_2093 只做「重新拉 2091」，所以正文不承载奖励，奖励由调用方按 awards 发货。 */
export function hjTaskClaim(
  p: PlayerRecord,
  taskId: string,
  now = Date.now(),
): { ok: boolean; code: number; awards: [string, number][] } {
  const t = hjTasks().find((x) => x.id === taskId);
  if (!t) return { ok: false, code: -1, awards: [] };
  const st = hjStateOf(p, now);
  const day = hjDayKey(now);
  if (st.claimed?.[taskId] === day) return { ok: false, code: -3, awards: [] };
  const c = hjCountOf(p, t.cond, now);
  if (c < t.target) return { ok: false, code: -2, awards: [] };
  if (!st.claimed) st.claimed = {};
  st.claimed[taskId] = day;
  return { ok: true, code: 0, awards: t.awards };
}

/** 2105 选服列表（IntStrList{list, str}）。intValue = 该场在线人数，strValue = 分线号。
 * 客户端 getXianData 直接对 t.list 做 unshift，所以必须恒给 >=1 行（人数 0 也要给行）。 */
export function hjXianPayload(mapId: string, online: number) {
  return { list: [{ intValue: Math.max(0, Math.floor(online)), strValue: '1' }], str: mapId };
}

/** 2101：HuiJinInfo（leftime / boxRefTime / jyRefTime / oreRefTime 都是剩余秒数） */
export function hjInfoPayload(p: PlayerRecord, now = Date.now(), mapId = hjPlayerMap(p)) {
  const scene = hjSceneOf(mapId);
  // 「下一件多久刷新」：只在仍处于冷却中的节点里取最小剩余秒；全都可采（或都没采过）时回 0，
  // 客户端拿到 0 就不显示倒计时（HJZCView.updateTime 对 >0 才 startTimer）。
  const refOf = (kind: HjNode['kind']): number => {
    const waits = scene.nodes
      .filter((n) => n.kind === kind && n.takenAt > 0)
      .map((n) => n.takenAt + HJ_NODE_COOLDOWN_MS - now)
      .filter((ms) => ms > 0);
    if (!waits.length) return 0;
    // ceil：还剩 0.4 秒时回 1 而不是 0，否则客户端会把「仍在冷却」误判成「已刷新」
    return Math.ceil(Math.min(...waits) / 1000);
  };
  return {
    targetData: hjTasks().map((t) => ({ targetId: t.cond, currentCount: hjCountOf(p, t.cond, now) })),
    leftime: Math.max(0, Math.round((scene.openedAt + HJ_SCENE_MS - now) / 1000)),
    boxRefTime: refOf('box'),
    jyRefTime: refOf('flag'),
    oreRefTime: refOf('ore'),
  };
}

/** 2100：MapObjPositionInfo（只发 CollectData 里真实存在的 Cj* tid；客户端对 Cj 走 CollectData 查表，缺行会崩） */
export function hjPosPayload(mapId: string) {
  const scene = hjSceneOf(mapId);
  return {
    position: scene.nodes.map((n) => ({
      id: n.id,
      tid: n.tid,
      x: n.x,
      y: n.y,
      dir: 0,
      own: n.own,
      bossRefTime: 0,
    })),
  };
}

/** 战场是否在开放时段（HJZCConstData.openTime = 9:00~23:00）。
 * 客户端 HuiJinZhanChangDlg 判的是 isOpen = (0 == e.it3)，所以 it3 是「关闭标记」，
 * 不是人数上限（人数上限客户端自己从 HJZCConstData.playerMaxNum 读，见 renderFuItem）。 */
export function hjOpenNow(now = Date.now()): boolean {
  const raw = hjzcConst('openTime', '');
  const m = /^(\d{1,2}):(\d{2})\s*~\s*(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return true;
  const d = new Date(now);
  const mins = d.getHours() * 60 + d.getMinutes();
  const from = Number(m[1]) * 60 + Number(m[2]);
  const to = Number(m[3]) * 60 + Number(m[4]);
  return from <= to ? mins >= from && mins < to : mins >= from || mins < to;
}

/** 2102：Int3Msg（it1 = 能量、it2 = 今日已进场次数、it3 = 关闭标记：0 开放 / 1 已结束） */
export function hjPowerPayload(p: PlayerRecord, now = Date.now()) {
  const st = hjStateOf(p, now);
  return {
    it1: hjPowerOf(p, now),
    it2: Number(st.enter ?? 0),
    it3: hjOpenNow(now) ? 0 : 1,
  };
}

/** 2098 进战场：把玩家登记进本场队伍（队首是第一个进场的玩家），返回是否新加入 */
export function hjTeamJoin(p: PlayerRecord, mapId = hjPlayerMap(p)): boolean {
  const scene = hjSceneOf(mapId);
  if (scene.team.includes(p.id)) return false;
  scene.team.push(p.id);
  return true;
}

export function hjTeamOf(mapId: string): string[] {
  return hjSceneOf(mapId).team;
}

/** 2096 踢人：只允许队主踢、被踢者必须在队里 */
export function hjTeamDrop(mapId: string, targetId: string): { ok: boolean; leaderId: string } {
  const scene = hjSceneOf(mapId);
  const leaderId = String(scene.team[0] ?? '');
  const at = scene.team.indexOf(targetId);
  if (at < 0) return { ok: false, leaderId };
  scene.team.splice(at, 1);
  return { ok: true, leaderId };
}

/** 本场剩余秒数（客户端 MzTeam.time / HuiJinInfo.leftime 都用它） */
export function hjSceneLeft(mapId: string, now = Date.now()): number {
  const scene = hjSceneOf(mapId);
  return Math.max(0, Math.round((scene.openedAt + HJ_SCENE_MS - now) / 1000));
}

/** 2104：公会属性开关。客户端发 {it: 当前是否已开启 ? 0 : 1}（即取反指令），存档里存翻转后的状态。
 * 返回新状态，handler 只回空 ack（该号在 HOT 表没有响应类型）。 */
export function hjToggleGuildAtt(p: PlayerRecord, now = Date.now()): number {
  const st = hjStateOf(p, now);
  const next = Number(st.guildAtt ?? 0) === 1 ? 0 : 1;
  st.guildAtt = next;
  return next;
}