/**
 * 第 108 轮：跨服活动 / 战前红点 TeamFbActivityManager 族 4 号（2141 / 2143 / 2145 / 2147）
 *
 * 四个 id 全是 hot-only 的**只读红点查询帧**，由 S2C_1216（tbOpenPayload，已有 handler）
 * 的 getActivityOpen() 门槛拉起：客户端 dealMsg_1216 依次发 C2S_2141/2143/2147 与
 * 两次 C2S_2145{it:0|1}，再用回包推导四个布尔红点，不写任何玩家状态。
 *
 *   2141  -            -> QDInfo         签到红点：awards[].state==2 才点亮
 *   2143  -            -> RobotAccepttask 任务红点：robotTask[].status==2 才点亮
 *   2145  IntMsg{it}   -> IntStrMsgList   礼包红点：list 建 Map，buyNum>已购 才点亮（必须 code 0）
 *   2147  -            -> FundInfo        通行证红点：list[].it2==1 才点亮
 *
 * 载荷不变量（protobufjs defaults:false + 客户端不判空）：
 *  1. repeated 字段 awards / robotTask / list 必须 >=1 元素，否则解码后 undefined，
 *     客户端 .some()/for...of 直接抛 TypeError。红点判据一律取「未点亮」值
 *     （state!=2 / status!=2 / it2!=1 / 已购>=buyNum），故回占位行即可恒灭红点。
 *  2. IntMsg 字段名是 it（不是 intValue）；Int2Msg 是 it1/it2；写错 coerce 静默丢字段。
 *  3. 无服务端配置依赖（ZhanQian*Data 只在客户端热更配置里），不读表、不做秒/毫秒换算；
 *     hdEndTime 客户端不读，给未来毫秒串保持口径一致。
 */
const FUTURE_MS = () => String(Date.now() + 86400000);

/** 2141 QDInfo：签到红点灭（awards.state=0，非 2）。 */
export function teamFbSignPayload() {
  return {
    loginDays: 0,
    difday: 0,
    awards: [{ qdIndex: 1, state: 0 }],
    leiJiAwards: [],
    hdEndTime: FUTURE_MS(),
  };
}

/** 2143 RobotAccepttask：任务红点灭（status=0，非 2）。 */
export function teamFbTaskPayload() {
  return {
    robotTask: [{ id: '0', status: 0, list: [{ it1: 1, it2: 0 }] }],
  };
}

/** 2145 IntStrMsgList：礼包红点灭（strValue 用占位 id 0，客户端 giftCfgFree 里查不到 -> 不点亮）。 */
export function teamFbGiftPayload(_it: unknown) {
  return {
    list: [{ strValue: '0', intValue: 0 }],
    hdEndTime: FUTURE_MS(),
  };
}

/** 2147 FundInfo：通行证红点灭（list[].it2=0，非 1）。 */
export function teamFbFundPayload() {
  return {
    status: 0,
    type: 0,
    count: 0,
    list: [{ it1: 1, it2: 0, it3: 0 }],
  };
}
