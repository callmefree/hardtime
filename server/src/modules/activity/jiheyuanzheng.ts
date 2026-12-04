// 第 178 轮：集结远征开放态（C2S_1461 无包体 -> S2C_1461 IntStrMsg）。
//
// 协议（proto/hot/msgmap.json）：1461 req 无类型（客户端 sendMsg(C2S_1461) 不带包体）、
// resp=IntStrMsg{intValue, strValue}；旧表整号缺失，handler 必须 isHot() 门控。
//
// 客户端契约：
//   client-hot/JiheyuanzhengDlg.ts 打开时 sendMsg(C2S_1461)，收 S2C_1461 后 updateView2；
//   updateView2 读 JiheyuanzhengManager.jiheyuanzhengData：intValue==1 才 timer.startTimer(strValue - svrCurTime)，
//   其余分支把按钮隐藏并显示「未开启」。所以 strValue 必须是绝对秒级时间戳，不是剩余秒数。
//   client-hot/MainUI.ts updateJiheyuanzheng 同样用 intValue!=1 隐藏入口并关掉弹窗。
//   client-hot/ActManager.ts 收到 S2C_1461 且 code==0 才写入 jiheyuanzhengData。
//
// 开启时段来自 server/data/config/RuleData.txt 的 jijieyuanzheng 行：
//   「活动每日12:00~14:00，20:00~22:00开启」——按服务器本地时区判定。
export interface JhzWindow {
  open: boolean;
  endSec: number;
}

const WINDOWS: Array<[number, number]> = [[12, 14], [20, 22]];

/** 计算当前是否在集结远征时段，以及本次(或下一次)时段的结束时间（秒） */
export function jhzWindow(nowMs: number = Date.now()): JhzWindow {
  const d = new Date(nowMs);
  const minutes = d.getHours() * 60 + d.getMinutes();
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  for (const [from, to] of WINDOWS) {
    if (minutes >= from * 60 && minutes < to * 60) {
      return { open: true, endSec: Math.floor((dayStart + to * 3600_000) / 1000) };
    }
  }
  const upcoming = WINDOWS.find(([from]) => from * 60 > minutes);
  const base = upcoming ? dayStart : dayStart + 86400_000;
  const pick = upcoming ?? WINDOWS[0];
  return { open: false, endSec: Math.floor((base + pick[1] * 3600_000) / 1000) };
}

/** S2C_1461 载荷：intValue 1 开启 / 0 关闭，strValue 结束时间戳（秒，字符串） */
export function jhzPayload(nowMs: number = Date.now()): { intValue: number; strValue: string } {
  const w = jhzWindow(nowMs);
  return { intValue: w.open ? 1 : 0, strValue: String(w.endSec) };
}
