/**
 * 第 109 轮：平台活动数据 ActManager / WX-Alipay-DX 族 4 号（773 / 777 / 824 / 828）
 *
 * 四个 id 全是 hot-only 的**只读平台活动状态查询帧**，由 client-hot/ActManager.ts 的 _init
 * 按 platform / pcPlatform 互斥分支拉起，落入 wxActivitiesData / dxActivitiesData /
 * alipayActivitiesData / apipayPcRewardStatus 并派发各自 UPDATE 事件。全部只读：
 * 领取/绑定/加圈等写操作走其他号段（771/772/774-778/821-829），本族不写玩家存档。
 *
 *   773  - -> WXActivitiesResp  微信小游戏活动数据（加圈/公众号/邀请/等级奖励）
 *   777  - -> Int3Msg           安卓快应用/多家渠道活动数据（it1/it2/it3 状态哨兵）
 *   824  - -> ZFBActivitiesResp 支付宝小游戏活动数据（射手/复访/加圈奖励 + 任务）
 *   828  - -> IntMsg            支付宝 PC 端奖励状态（it，0=有奖可领点亮红点）
 *
 * 载荷不变量（protobufjs defaults:false + 客户端回调 e && 守卫后直接 .length/.list[0]）：
 *  1. repeated 字段 clubReward / inviteReward / invitePlayerLevelReward 必须 >=1 行，
 *     每个 Accepttask.list 也必须 >=1 行（下游取 list[0].it2 画进度条，空则 TypeError）。
 *  2. 红点判据：WX joinClubRewardStatus==1 / clubReward[].status==2 点亮；
 *     Alipay joinClubRewardStatus.it1==1 / clubReward[].status==2 点亮；
 *     PC 红点 it==0 点亮（"有奖未领"）。首版一律回未点亮（status=0, it1=0, it=1）。
 *     taskTxt 里的 %s/%s 用 list[0].it2=0 / it1=0，前端算 0/taskNeed=0 显示未完成。
 *  3. Accepttask.id 必须与配置表 id 一致（WXInviteReward.id / WXLevelReward.id /
 *     WXClubTask.id / AlipayActivitiesData2.id），下游 getTaskInfo(id) 用它查任务。
 *  4. Int2Msg 字段名 it1/it2（非 intValue）；IntMsg 字段名 it；无 ms/sec 时间字段。
 */
import { readFileSync } from 'node:fs';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：首行表头、第二行类型、其余按反引号切列。 */
function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

/** batch28e(AC-015)：读 platad 台账（771/772/778/823/829 已真落盘，见 shop/platad.ts）回真状态。 */
interface PlatHolder { platAd?: { dayKey?: string; daily?: string[]; once?: string[] }; wxBind?: { code?: string } }
function platOf(p: unknown) {
  const h = (p ?? {}) as PlatHolder;
  const st = h.platAd && typeof h.platAd === 'object' ? h.platAd : null;
  const today = new Date().toISOString().slice(0, 10);
  const daily = st && st.dayKey === today && Array.isArray(st.daily) ? st.daily : [];
  const once = st && Array.isArray(st.once) ? st.once : [];
  return { daily, once, code: String(h.wxBind?.code ?? '') };
}
function claimedOnce(p: unknown, key: string): boolean { return platOf(p).once.includes(key); }
function taskStatusOf(p: unknown, keyOnce: string, keyDaily: string): number { const s = platOf(p); return s.once.includes(keyOnce) || s.daily.includes(keyDaily) ? 3 : 0; }

/** 配置行 -> Accepttask：list[0].it2=当前(台账已领记 1，否则 0)、it1=目标(taskNeed)；status 仅 0/3（2=可领无进度源，深红点口径见头注）。 */
function taskOf(row: Row, status = 0, cur = 0): { id: string; status: number; list: Array<{ it1: number; it2: number }> } {
  return { id: row.id ?? '0', status, list: [{ it1: Number(row.taskNeed ?? 0) || 0, it2: cur }] };
}
function tasksOf(name: string, p?: unknown, keyOf?: (id: string) => { once: string; daily: string }): Array<{ id: string; status: number; list: Array<{ it1: number; it2: number }> }> {
  const rows = readTable(name).map((r) => {
    if (!p || !keyOf) return taskOf(r);
    const k = keyOf(String(r.id ?? ''));
    const st = taskStatusOf(p, k.once, k.daily);
    return taskOf(r, st, st === 3 ? 1 : 0);
  });
  return rows.length > 0 ? rows : [{ id: '0', status: 0, list: [{ it1: 0, it2: 0 }] }];
}

/** 773 微信：joinClub 0=未加圈/1=可领/2=已领(771:join)；wxPublic 同(771:gz)；inviteCode 回已绑码。 */
export function wxActivitiesPayload(p?: unknown) {
  const s = platOf(p);
  return {
    joinClubRewardStatus: s.once.includes('771:join') ? 2 : 0,
    clubReward: tasksOf('WXClubTask', p, (id) => ({ once: '771:task:' + id, daily: '771:task:' + id })),
    inviteCode: s.code || '10001',
    wxPublicRewardStatus: s.once.includes('771:gz') ? 2 : 0,
    inviteReward: tasksOf('WXInviteReward', p, (id) => ({ once: '771:inv:' + id, daily: '' })),
    invitePlayerLevelReward: tasksOf('WXLevelReward', p, (id) => ({ once: '771:lvl:' + id, daily: '' })),
  };
}

/** 777 多渠道：it1 侧边栏 CeBianLanJiangLi / it2 桌面 ZhuoMianJiangLi / it3 华为 HuaWeiZhuoMianJiangLi，0=未领/2=已领（key=778:<id>）。 */
export function dxActivitiesPayload(p?: unknown) {
  const s = platOf(p);
  const st = (id: string) => (s.once.includes('778:' + id) ? 2 : 0);
  return { it1: st('CeBianLanJiangLi'), it2: st('ZhuoMianJiangLi'), it3: st('HuaWeiZhuoMianJiangLi') };
}

function alipayStatusOf(id: string, p?: unknown): { it1: number; it2: number } {
  const row = readTable('AlipayActivitiesData1').find((r) => r.id === id);
  const s = platOf(p);
  let done = false;
  if (id === 'SheShouJiangLi') done = s.once.includes('823:shou:SheShouJiangLi');
  else if (id === 'FuFangJiangLi') done = s.daily.includes('823:fufang:FuFangJiangLi');
  else if (id === 'JiaQuanJiangLi') done = s.once.includes('823:quan:JiaQuanJiangLi');
  return { it1: done ? 2 : 0, it2: Number(row?.reTimes ?? 0) || 0 };
}

/** 824 支付宝：三哨兵 it1 0=未达成/1=可领/2=已领（823 台账）；clubReward 同 Accepttask（823:task:<id> 日键）。 */
export function alipayActivitiesPayload(p?: unknown) {
  return {
    sheshouRewardStatus: alipayStatusOf('SheShouJiangLi', p),
    fufangRewardStatus: alipayStatusOf('FuFangJiangLi', p),
    joinClubRewardStatus: alipayStatusOf('JiaQuanJiangLi', p),
    clubReward: tasksOf('AlipayActivitiesData2', p, (id) => ({ once: '823:task:' + id, daily: '823:task:' + id })),
    systemOpen: 1,
  };
}

/** 828 PC：it=0 有奖可领（未领 829:pc）/1 已领（客户端红点判据 it==0）。 */
export function alipayPcRewardPayload(p?: unknown) {
  return { it: claimedOnce(p, '829:pc') ? 1 : 0 };
}
