/**
 * 第 117 轮：遗失的宝藏 Treasure 族 1381 / 1382（纯读占位应答）
 *
 * 客户端 client-hot/TreasureManager.ts / TreasureDlg.ts：
 *   1381 (bodyless) -> MissRewardsList  面板打开拉遗漏奖励（dayReward/weekReward）
 *   1382 IntStrMsg{intValue,strValue} -> IdMsg  领取/看广告（伪领取，只回 code 0 触发 1381 重拉）
 *
 * 载荷不变量（protobufjs defaults:false，客户端 .filter/.length 不判空）：
 *  - dayReward / weekReward 各至少 1 行 MissRewardInfo，且 contentsRewards 或 paidRewards 非空；
 *    否则 getDayRewardList() 返回 null，onTreasureData 的 .length 会抛 TypeError。
 *  - MissRewardInfo.id 必须是 TreasureData 真实 id（占位取 1000 / 1001），renderItem 用
 *    C.getData(TreasureData, id) 查 supplementName/contentsProportion/paidCurrency[0]。
 *  - 避开 1008 特例（该行 paidRewards 需含 tempId=10035，否则 find().count 解引用崩溃）。
 *  - 1382 只回 code 0 + 空 str，无存档无发物。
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

/** 从 TreasureConstantData.guajiItemIds 取一个真实 item tempId，兜底 I0020004。 */
function itemTempId(): string {
  const row = readTable('TreasureConstantData').find((r) => String(r.key ?? '') === 'guajiItemIds');
  const first = String(row?.value ?? '').split(/[;,]/)[0] ?? '';
  return first || 'I0020004';
}

function rowFor(id: string, type: number) {
  const item = { tempId: itemTempId(), count: 1 };
  return {
    type,
    contentsRewards: [item],
    paidRewards: [],
    id,
  };
}

/** 1381 遗漏宝藏列表：day/week 各 1 行有效占位。 */
export function missRewardsPayload() {
  const ids = readTable('TreasureData').map((r) => String(r.id ?? '')).filter((x) => x !== '' && x !== '1008');
  const dayId = ids.includes('1000') ? '1000' : (ids[0] ?? '1000');
  const weekId = ids.includes('1001') ? '1001' : (ids[1] ?? ids[0] ?? '1001');
  return {
    dayReward: [rowFor(dayId, 0)],
    weekReward: [rowFor(weekId, 1)],
  };
}

/** 1382 伪领取：回空 IdMsg，客户端收到 code 0 会重发 1381。 */
export function updateTreasurePayload(_d?: unknown) {
  return { str: '' };
}
