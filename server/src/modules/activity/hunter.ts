/**
 * 第 194 轮 M1-a：429 猎人补给横幅。
 *
 * 数据源：server/data/config/lieRenConfigData.txt（key/value 两列）
 *   beginTime=1740017356 / endTime=1740035356（Unix 秒）/ levelRequset=5
 * 客户端：S2C_429 IntStrMsg -> isShowLieRenBuJi=(intValue==0)、lieRenBuJiEndTime=strValue，
 *   HunterSupplyDlg 用 Number(strValue) - getSvrTime() 起倒计时 ⇒ strValue 必须是毫秒。
 * 口径：窗口内且等级够才显示（intValue=0）；否则隐藏（1）。strValue 始终给结束毫秒，便于客户端复用。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

export interface HunterWindow {
  beginMs: number;
  endMs: number;
  lvMin: number;
}

let win: HunterWindow | null = null;

function load(): HunterWindow {
  const out: HunterWindow = { beginMs: 0, endMs: 0, lvMin: 0 };
  try {
    const text = readFileSync(new URL('../../../data/config/lieRenConfigData.txt', import.meta.url), 'utf8');
    const lines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
    for (let i = 2; i < lines.length; i++) {
      const r = lines[i].split(SEP);
      const k = String(r[0] ?? '').trim();
      const v = String(r[1] ?? '').trim();
      if (!k) continue;
      if (k === 'beginTime') out.beginMs = Math.max(0, Math.trunc(Number(v) || 0)) * 1000;
      else if (k === 'endTime') out.endMs = Math.max(0, Math.trunc(Number(v) || 0)) * 1000;
      else if (k === 'levelRequset') out.lvMin = Math.max(0, Math.trunc(Number(v) || 0));
    }
  } catch {
    // 缺表 ⇒ 全 0：窗口判定必然隐藏，不阻塞登录。
  }
  return out;
}

export function htWindow(): HunterWindow {
  return (win ??= load());
}

export function htBanner(p: PlayerRecord | null | undefined, now = Date.now()): { intValue: number; strValue: string } {
  const w = htWindow();
  const lv = Math.max(0, Math.trunc(Number(p?.lv ?? 0)) || 0);
  const open = w.beginMs > 0 && w.endMs > w.beginMs && now >= w.beginMs && now <= w.endMs && lv >= w.lvMin;
  return { intValue: open ? 0 : 1, strValue: w.endMs > 0 ? String(w.endMs) : '0' };
}
