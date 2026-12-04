/**
 * 第 111 轮：QQ 大厅·坐骑/宠物状态查询族（1363 / 1371 / 1372 / 1373）
 *
 * 承接第 110 轮同簇 MainManager 1364/1366/1368。四号全是纯状态查询/只读占位帧：
 *   1363 IdMsg{str:type}  -> IntStrList{list:[{intValue,strValue}],str}  大厅角色奖励面板态
 *   1371 (bodyless)       -> CorraInfoList{corraInfoList:[{petId,carry}]}  坐骑列表
 *   1372 IdMsg{str:petId} -> CorraInfoList  激活坐骑（只回占位态 carry=1，不写存档）
 *   1373 IdMsg{str:petId} -> CorraInfoList  骑乘坐骑（只回占位态 carry=2，不写存档）
 *
 * 配置表：server/data/config/DaTingRoleReward.txt（type 1..9）与 CorralData.txt（12 行真实坐骑）。
 * 载荷不变量（protobufjs defaults:false）：
 *  1. IntStrList.list / CorraInfoList.corraInfoList 必须 >=1 行，否则客户端 .some()/.find() 在
 *     undefined 上抛 TypeError。
 *  2. 1363 list[].strValue = DaTingRoleReward.type 字符串；intValue = 状态（1 可领点亮红点 /
 *     0 已领），本轮统一回 0 让红点恒灭；str 给空串占位。
 *  3. 1371/1372/1373 corraInfoList[].petId = CorralData.id 字符串（客户端 find(petId==config.id)）；
 *     carry 三态 0 未获得 / 1 已激活 / 2 骑乘中，1372/1373 回包把对应行 carry 置 1/2，其余保留 0。
 *  4. 1371 是 bodyless（msgmap 无 req），handler 收 _d，不臆造请求字段。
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

/** 1363 大厅角色奖励面板态：每个 type 一行、intValue=0 红点恒灭，list 恒非空。 */
export function daTingRolePayload() {
  const rows = readTable('DaTingRoleReward');
  const list = rows.length
    ? rows.map((r) => ({ intValue: 0, strValue: String(r.type ?? '') }))
    : [{ intValue: 0, strValue: '1' }];
  return { list, str: '' };
}

/** 坐骑列表基表：取 CorralData 真实 config（huoQuType=3 默认展示），carry 全 0，恒非空。 */
function corraRows() {
  const all = readTable('CorralData');
  const shown = all.filter((r) => String(r.huoQuType ?? '') === '3');
  const src = shown.length ? shown : all;
  const rows = src.length ? src : [{ id: '1000001' }];
  return rows.map((r) => ({ petId: String(r.id ?? ''), carry: 0 }));
}

/** 1371 坐骑列表：全部 carry=0（未获得/未激活），红点由客户端道具数决定。 */
export function corraListPayload() {
  return { corraInfoList: corraRows() };
}

/** 1372 激活坐骑占位：把 req.str 对应行 carry 置 1，其余保留；petId 不在表里则补一行。 */
export function corraActivatePayload(petId: unknown) {
  const list = corraRows();
  const id = String(petId ?? '');
  const row = list.find((r) => r.petId === id);
  if (row) row.carry = 1;
  else if (id) list.push({ petId: id, carry: 1 });
  return { corraInfoList: list };
}

/** 1373 骑乘坐骑占位：把 req.str 对应行 carry 置 2，其余保留；petId 不在表里则补一行。 */
export function corraCarryPayload(petId: unknown) {
  const list = corraRows();
  const id = String(petId ?? '');
  const row = list.find((r) => r.petId === id);
  if (row) row.carry = 2;
  else if (id) list.push({ petId: id, carry: 2 });
  return { corraInfoList: list };
}
