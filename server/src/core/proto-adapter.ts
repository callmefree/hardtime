// 协议适配层（P5-2 / §22.2）：把「当前说哪张表」收敛成三类可查询能力——号 / 字段 / 流程。
//
// 四条硬约束：
//  1. 不改 handler 体（AGENTS §2.2/§2.3）：这里只做同义查询，不把 handler 改写成策略表；
//  2. 不依赖删 OLD：OLD 模式下所有查询退化成「不存在」，与今天 isHot()===false 逐字节一致；
//  3. 查询结果全部由 proto/*/msgmap.json 复算，禁止手写常量表；
//  4. 保留 isHot() 名字：check-proto-compat-full / check-m4-tail-adapter / check-tbcgate 都按
//     子串 isHot() 判「已适配」，P.isHot() 仍命中，改成 hasResp(...) 会翻红（§22.2.5 沙箱实测）。
import { isHot, reqType, respType } from './proto.ts';

export type Dir = 'req' | 'resp';

/** C 类流程变体的封闭白名单：新增一条必须在这里登记，否则 flow() 运行期 throw、探针红。 */
export type FlowName =
  | 'recharge.673.real-grant'
  | 'recharge.666.real-grant'
  | 'tuoguan.cap-timer'
  | 'tuoguan.info-push'
  | 'bonfire.wild-drop-count'
  | 'bonfire.572-573-push'
  | 'recharge.476.via-yuanjing'
  | 'hex.1992-enter-frames'
  | 'shop.997.real-claim'
  | 'activity.1755.real-reward'
  | 'gui.login-batch';

export const FLOW_NAMES: readonly FlowName[] = [
  'recharge.673.real-grant',
  'recharge.666.real-grant',
  'tuoguan.cap-timer',
  'tuoguan.info-push',
  'bonfire.wild-drop-count',
  'bonfire.572-573-push',
  'recharge.476.via-yuanjing',
  'hex.1992-enter-frames',
  'shop.997.real-claim',
  'activity.1755.real-reward',
  'gui.login-batch',
];

const FLOW_SET: ReadonlySet<string> = new Set(FLOW_NAMES);

export interface ProtoAdapter {
  /** 同义于 isHot()。保留该名字是为了让按原文匹配的源码探针继续命中（见文件头约束 4）。 */
  isHot(): boolean;

  /** ① 号是否存在：该 msgId 在当前表里有没有对应方向的消息类型。 */
  hasReq(msgId: number): boolean;
  hasResp(msgId: number): boolean;
  /** 任一方向存在（用于「只回空 ack 还是能带载荷」的粗判）。 */
  hasMsg(msgId: number): boolean;

  /** ② 字段是否存在：该号在该方向的类型里有没有这个键。 */
  hasField(msgId: number, dir: Dir, field: string): boolean;
  /** 该号该方向的全部键（构造载荷时按需裁剪，替代「多给键让 coerce 丢掉」）。 */
  fieldsOf(msgId: number, dir: Dir): readonly string[];

  /** ③ 流程变体：只给「两表都有号但服务端时序/额外推送不同」的 C 类用。 */
  flow<T>(name: FlowName, hot: T, old: T): T;
}

function typeOf(msgId: number, dir: Dir) {
  return dir === 'req' ? reqType(msgId) : respType(msgId);
}

export const protoAdapter: ProtoAdapter = {
  isHot,
  hasReq: (msgId) => reqType(msgId) !== null,
  hasResp: (msgId) => respType(msgId) !== null,
  hasMsg: (msgId) => reqType(msgId) !== null || respType(msgId) !== null,
  hasField: (msgId, dir, field) => {
    const t = typeOf(msgId, dir);
    return !!t && field in t.fields;
  },
  fieldsOf: (msgId, dir) => {
    const t = typeOf(msgId, dir);
    return t ? Object.keys(t.fields) : [];
  },
  flow: (name, hot, old) => {
    if (!FLOW_SET.has(name)) throw new Error('unregistered proto flow: ' + name);
    return isHot() ? hot : old;
  },
};

/** handler / helper 侧少写前缀：import { P } from '../core/proto-adapter.ts'; */
export const P = protoAdapter;
