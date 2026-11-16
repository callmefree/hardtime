/**
 * 第 116 轮：外域活动 WYHD 族 1571 / 1576 / 1579 / 1587（纯读状态查询）
 *
 * 客户端打开外域活动各分页时主动发 C2S，服务端只读配置回包，无领取/购买副作用：
 *   1571 (bodyless) -> QDInfo           签到面板（WYHDSignDlg）
 *   1576 (bodyless) -> ZhanLingPanel    战令通行证面板（WYHDPassDlg）
 *   1579 (bodyless) -> YzwyDayShiLianInfo 每日试炼/日常任务（WYHDDailyDlg）
 *   1587 IntMsg{it}  -> ZunxiangInfo     尊享状态（WYHDZunXiangDlg，it=配置 id=1）
 *
 * 时间单位（重要）：登录帧 S2C_1 的 serverTime 是 Date.now()（毫秒），客户端
 * SvrTimeUtils.svrCurTime = serverTime + 流逝（毫秒），各界面直接
 * Number(time|endTime) - getSvrTime()/svrCurTime，并把差值交给 startTimer(毫秒)。
 * 因此 time / endTime / hdEndTime 一律下发「绝对毫秒」字符串；activityOpenTimeData
 * 的 yuanzhengwaiyu_huodong endtime 是秒，需 *1000。
 *
 * 载荷不变量（protobufjs defaults:false，客户端 .some()/.sort()/.setData 不判空）：
 *  - QDInfo.awards / leiJiAwards 必须 >=1 行；state 恒 !=2 保持红点不亮；
 *    difday 必须能配上 WYHDSignData.id（兜底 1）。
 *  - ZhanLingPanel.list >=1 行；it2 !=1 保持红点不亮；period=1 配 WYHDPassData.type；
 *    status=0 让 nodeBuy 显示；time 为将来毫秒让 passOpen() 不提前关闭。
 *  - YzwyDayShiLianInfo.list >=1 行且 id 是 WYHDDailyDayData 的真实任务 id；
 *    status !=2、poolNum/weekIndex=0 保持红点不亮。
 *  - ZunxiangInfo.list >=1 行，intValue 配配置 id；intValue2=-1（未购）让红点不亮。
 */
import { readFileSync } from 'node:fs';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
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

/** 活动结束绝对毫秒：yuanzhengwaiyu_huodong.endtime(秒)*1000，取不到给 now+7d。 */
function endMs(now = Date.now()): number {
  const row = readTable('activityOpenTimeData').find((r) => String(r.id ?? '') === 'yuanzhengwaiyu_huodong');
  const sec = Number(row?.endtime ?? 0);
  if (Number.isFinite(sec) && sec > 1e9) return sec * 1000;
  return now + 7 * 86400e3;
}

/** 1571 签到面板 QDInfo。 */
export function signPayload() {
  const days = readTable('WYHDSignData');
  const ids = days.map((r) => String(r.id ?? '')).filter((x) => x !== '');
  const difday = ids.includes('1') ? '1' : (ids[0] ?? '1');
  const awards = days.slice(0, 30).map((r, i) => ({ qdIndex: Number(r.day ?? r.id ?? i + 1) || i + 1, state: 1 }));
  const leiji = readTable('WYHDSignDayData').map((r, i) => ({ id: String(r.id ?? '') || String(i + 1), state: 1 }));
  return {
    loginDays: 1,
    difday: Number(difday) || 1,
    awards: awards.length ? awards : [{ qdIndex: 1, state: 1 }],
    leiJiAwards: leiji.length ? leiji : [{ id: '1', state: 1 }],
    hdEndTime: String(endMs()),
  };
}

/** 1576 战令通行证 ZhanLingPanel。 */
export function passPayload() {
  const rows = readTable('WYHDPassData').filter((r) => Number(r.type ?? 1) === 1);
  const list = (rows.length ? rows : readTable('WYHDPassData')).map((r, i) => ({
    it1: Number(r.id) || i + 1,
    it2: 0,
    it3: 0,
  }));
  return {
    status: 0,
    time: String(endMs()),
    zlHyd: 0,
    list: list.length ? list : [{ it1: 1, it2: 0, it3: 0 }],
    period: 1,
  };
}

/** 1579 每日试炼 YzwyDayShiLianInfo。 */
export function dailyPayload() {
  const rows = readTable('WYHDDailyDayData');
  const list = rows.map((r, i) => ({
    id: String(r.id ?? '') || 'WY' + (i + 1),
    status: 0,
    list: [{ it1: 1, it2: 0 }],
  }));
  return {
    poolNum: 0,
    endTime: endMs(),
    list: list.length ? list : [{ id: 'WY001', status: 0, list: [{ it1: 1, it2: 0 }] }],
    weekIndex: 0,
    shareWeekReward: 0,
  };
}

/** 1587 尊享状态 ZunxiangInfo（it=配置 id；intValue2=-1 未购，红点不亮）。 */
export function zunxiangPayload(raw: unknown) {
  const cfg = readTable('WYHDZunXiangData');
  const fallback = Number(cfg[0]?.id ?? 1) || 1;
  const v = Number(raw);
  const id = Number.isFinite(v) && v > 0 ? v : fallback;
  return { list: [{ strValue: '', intValue2: -1, intValue: id }] };
}
