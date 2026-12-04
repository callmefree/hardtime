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

/** 配置行 -> Accepttask：list[0].it2=当前(0)、it1=目标(taskNeed)；status=0 未领取。 */
function taskOf(row: Row): { id: string; status: number; list: Array<{ it1: number; it2: number }> } {
  return {
    id: row.id ?? '0',
    status: 0,
    list: [{ it1: Number(row.taskNeed ?? 0) || 0, it2: 0 }],
  };
}

/** 至少 1 行占位，避免 repeated 为空导致客户端 undefined。 */
function tasksOf(name: string): Array<{ id: string; status: number; list: Array<{ it1: number; it2: number }> }> {
  const rows = readTable(name).map(taskOf);
  return rows.length > 0 ? rows : [{ id: '0', status: 0, list: [{ it1: 0, it2: 0 }] }];
}

/** 773 微信小游戏活动数据：全部奖励状态 = 未领取、进度 = 0。 */
export function wxActivitiesPayload() {
  return {
    joinClubRewardStatus: 0,
    clubReward: tasksOf('WXClubTask'),
    inviteCode: '10001',
    wxPublicRewardStatus: 0,
    inviteReward: tasksOf('WXInviteReward'),
    invitePlayerLevelReward: tasksOf('WXLevelReward'),
  };
}

/** 777 安卓快应用/多渠道活动数据：三个状态哨兵默认 0（无快捷方式/未加入/未领取）。 */
export function dxActivitiesPayload() {
  return { it1: 0, it2: 0, it3: 0 };
}

/** AlipayActivitiesData1 里按 id 取 reTimes -> Int2Msg{it1:0 已领, it2:reTimes 上限}。 */
function alipayStatusOf(id: string): { it1: number; it2: number } {
  const row = readTable('AlipayActivitiesData1').find((r) => r.id === id);
  return { it1: 0, it2: Number(row?.reTimes ?? 0) || 0 };
}

/** 824 支付宝小游戏活动数据：射手/复访/加圈奖励状态 0，任务进度 0，systemOpen=1。 */
export function alipayActivitiesPayload() {
  return {
    sheshouRewardStatus: alipayStatusOf('SheShouJiangLi'),
    fufangRewardStatus: alipayStatusOf('FuFangJiangLi'),
    joinClubRewardStatus: alipayStatusOf('JiaQuanJiangLi'),
    clubReward: tasksOf('AlipayActivitiesData2'),
    systemOpen: 1,
  };
}

/** 828 支付宝 PC 端奖励状态：it=1（已领/无红点）；客户端 it==0 才点亮红点。 */
export function alipayPcRewardPayload() {
  return { it: 1 };
}
