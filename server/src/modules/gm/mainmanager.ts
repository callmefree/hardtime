/**
 * 第 110 轮：MainManager 登录态查询族 5 号（699 / 941 / 1364 / 1366 / 1368）
 *
 * 五个 id 全是 hot-only 的**只读登录/渠道状态查询帧**，由 client-hot/MainManager.ts 的
 * EnterGameSuc 登录帧拉起：699/941 对所有玩家发，1364/1366/1368 仅 QQ 渠道（pid==yxmxtpc）发。
 * 全部只读，不写玩家存档（真实领取/解锁/幻境存档走其他号段）。
 *
 *   699  - -> WholeHuanHuaResp{huanHua:[{id,state}]}   QQ 幻化锁态（initQSHuanhuaInfos）
 *   941  - -> DreamPanelInfo{one/three/five,boxStatus,boxTime,offlineTime,items[],profitPreview[]}
 *   1364 - -> QQgameAward{xinshou,everyday,lvAwards:[{it1,it2}]}  QQ 大厅特权奖励状态
 *   1366 - -> IntStrMsgList{list:[{intValue,strValue}],hdEndTime}  QQ 万卡奖励状态
 *   1368 IntMsg{it} -> IntMsg{it}  三端状态回显（isMobileGame?1:0）
 *
 * 载荷不变量（protobufjs defaults:false）：
 *  1. 所有 repeated 字段（huanHua/items/profitPreview/lvAwards/list）必须 >=1 行，
 *     否则解码为 undefined，客户端 .length 直接抛 TypeError。
 *  2. 幻化 state 用 Locked=0（HuanHuaStatus: Locked0/UnLocked1/CanUnlock2/NoUse3/Using4），
 *     别给 CanUnlock=2/Using=4 造成假解锁/假穿戴。id 用 SpecialHuanhuaData 现成号。
 *  3. 941 boxTime/offlineTime 是**绝对毫秒**（客户端 boxTime - svrCurTime，svrCurTime 为 ms），
 *     boxTime 给未来毫秒让宝箱红点（boxTime-svrCurTime<=0 点亮）恒灭；one/three/five 给存在配置
 *     的低层数（HuanjingPassRewardData type=1/3/5 ceng=1），避免 updateHuanJingModel 空指针。
 *  4. 1368 回显请求 d?.it（IntMsg.it），不是 ackCode；客户端直接读 t.it。
 */
import { qsPayload } from '../bag_equip/qshuanhua.ts';
import { hjBoxConst, hjParseStr2List } from '../shared/activity/hjx.ts';

/**
 * 699 全身幻化列表的**无玩家兜底**（第 143 轮起 699 handler 直接用 qshuanhua.ts 的 qsPayload(p)，
 * 会按真实解锁表算 Locked/UnLocked/CanUnlock/Using 四态）。这里保留导出给第 110 轮单测与
 * 「没有 player 上下文」的路径：整表全部行一律 Locked(0)，绝不假解锁。
 */
export function qsHuanHuaPayload() {
  return qsPayload(undefined);
}

/** 941 幻境面板：三层低层存在配置；宝箱/离线时间为未来毫秒，items/profitPreview 由 HuanjingConst 真实驱动。 */
export function dreamPanelPayload() {
  const future = Date.now() + 86400000;
  const c = hjBoxConst();
  const items = hjParseStr2List(c.offlineItem);
  const profitPreview = hjParseStr2List(c.offlineItemRate);
  return {
    one: 1,
    three: 1,
    five: 1,
    boxStatus: 0,
    boxTime: future,
    offlineTime: 0,
    items: items.length ? items : [{ strValue: '10002', strValue2: '2000' }, { strValue: 'I0020005', strValue2: '50' }],
    profitPreview: profitPreview.length ? profitPreview : [{ strValue: '10002', strValue2: '0' }, { strValue: 'I0020005', strValue2: '0' }],
  };
}

/** 1364 QQ 大厅特权奖励：全未领取，lvAwards 非空占位行。 */
export function qqAwardPayload() {
  return { xinshou: 0, everyday: 0, lvAwards: [{ it1: 1, it2: 0 }] };
}

/** 1366 QQ 万卡奖励：list 非空占位行，hdEndTime 未来毫秒串。 */
export function qqWanKaPayload() {
  return { list: [{ intValue: 0, strValue: '0' }], hdEndTime: String(Date.now() + 86400000) };
}

/** 1368 三端状态：回显请求 it（IntMsg 字段名 it）。 */
export function sanduanPayload(it: unknown) {
  const n = Number(it);
  return { it: Number.isFinite(n) ? n : 0 };
}
