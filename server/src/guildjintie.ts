/**
 * 第 118 轮：公会津贴 GuildJinTie 族 1951 / 1952（纯读占位应答）
 *
 * 客户端 client-hot/GuildShangHuiDlg.ts / GuildMyJinTieListDlg.ts：
 *   1951 (bodyless) -> GuildJinTieList    公会津贴面板列表
 *   1952 (bodyless) -> MyGuildJinTieList  我的津贴赠送列表
 *
 * 载荷不变量（protobufjs defaults:false，客户端 .sort()/.length 不判空）：
 *  - 两条 items repeated 都必须 >=1 行；1951 client sort+setData，1952 client for.length。
 *  - 1951 的 jinTieId 必须命中 GuildJinTieAttData（占位 JinTie011，reward=10004,100、icon=10004）；
 *    renderJinTieItem 对 getData(GuildJinTieAttData, id) 与 getCfgById(d.icon) 无 null 保护。
 *  - time 必须是毫秒字符串 String(Date.now())（formatTime2Date 内部 new Date(t)，DISPLAY_7 HH:MM）。
 *  - reCount 给正整数（绿色分支）；num/intValue 正整数；isGet 0/1；playerName 非空。
 *  - 1952 的 IntStrMsg 字段名 intValue/strValue（不是 it）；strValue = 配置 id。
 *  - 1953/1954/1955 是赠送写操作，不纳入本轮；本族纯读、无存档无发物。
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

/** 取一条真实 GuildJinTieAttData 配置行作为占位（首选 JinTie011）。 */
function primaryRow(): Row {
  const rows = readTable('GuildJinTieAttData');
  return rows.find((r) => String(r.id ?? '') === 'JinTie011') ?? rows[0] ?? { id: 'JinTie011', icon: '10004', place: '6' };
}

/** 1951 公会津贴列表：至少 1 行，字段全部命中真实配置。 */
export function jinTieListPayload(now = Date.now()) {
  const r = primaryRow();
  const id = String(r.id ?? '') || 'JinTie011';
  const reward = String(r.reward ?? '').split(',');
  const num = Number(reward[1] ?? 0) || 1;
  return {
    items: [{
      playerName: '系统',
      jinTieId: id,
      num,
      isGet: 0,
      time: String(now),
      realId: '',
    }],
    reCount: 2,
  };
}

/** 1952 我的津贴赠送列表：至少 1 行 IntStrMsg，字段名 intValue/strValue。 */
export function myJinTieListPayload() {
  const r = primaryRow();
  const id = String(r.id ?? '') || 'JinTie011';
  const reward = String(r.reward ?? '').split(',');
  const num = Number(reward[1] ?? 0) || 1;
  return {
    items: [{ strValue: id, intValue: num }],
    reCount: 2,
  };
}
