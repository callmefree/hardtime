/** S2C_10 (ItemsChangeResp) 位移帧：同一件物品换位置的官服形状。
 *
 * 官服证据：captures/official/20261123-1902 seq4867（C2S_52 穿装备 +425ms，389B 逐字节可复现）：
 *   uptList = [入场件 4#23 -> 3#0 , 换下件 3#0 -> 4#23]，addList/delList 全空，operate=0；
 *   - 条目带 tempId/uuid/count/currIndexX/Y/tarIndexX/Y + 全部实例字段（25 键），**不带 createTime**；
 *   - 同维度互换是「真互换」：换下件回到入场件让出的源格；
 *   - operate 恒 0（protobufjs 会显式编码 20 00，与官服尾部字节一致）。
 *
 * 为什么必须 uptList（client-hot/ItemManager.ts:1 changeItemInfo）：
 *   addList/delList 两支**不写** u（已穿页号），只有 upt 支按 currIndexX/tarIndexX 命中
 *   bodyEquip1(2)/bodyEquip2(3) 时才令 u = 该维度；ITEM_CHANGE 的第二个参数就是 u，
 *   RoleZhuangBeiView.ts:1 onItemChange 只有 e==bodyEquip1/2 才 selectIndexWithNotify ->
 *   onEquipTabEvent -> updateEquipCell() + updatePlayer()。故 add+del 帧下换装后人物模型与
 *   装备页格子停在打开时的快照（20H 诊断 §2.3/§4-A 的机器原因）。
 * 依赖方向：modules -> core；本文件不 import index.ts，条目由各模块用注入的 bagItemInfoOf 组装。
 */

/** 位移条目：info 必须是「到达位置」的完整 ItemInfo（tar 已就位，即 withTar:true 组装的），
 *  这里只把 curr 改写成出发位置。 */
export function uptEntry(info: Record<string, unknown>, srcBag: number, srcSlot: number): Record<string, unknown> {
  return { ...info, currIndexX: srcBag, currIndexY: srcSlot };
}

/** 只发 uptList 的位移帧（addList/delList 恒空、operate=0），逐字段对齐官服样本。 */
export function uptFrame(uptList: Array<Record<string, unknown>>): Record<string, unknown> {
  return { addList: [], delList: [], uptList, operate: 0 };
}
