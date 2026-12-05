/**
 * 第 r350 Batch 13B：暗阴 NPC（1.0.486 新号 2178/2179；1217/1218 表内保留号）。
 *
 * 证据（/workspace/.tmp/r274/client-486 单行解包，按字符 offset）：
 *
 *   2178 C2S IdMsg{str:npcId} → S2C IntStrMsg{strValue:npcId, intValue:0|1|2}
 *        AnYinNpcDlg.ts @1455/@1459 refresh() sendMsgCallBack(C2S_2178,{str:npcId})；
 *        @2661 onGetNpcStatus：intValue==0 → listSHowData=[]（@2735 无功能列表）；
 *        1 → 取 npcCfg.npcFun；2 → 取 npcCfg.npcFun2（客户端配置，服务端无对应表）。
 *        本地 NpcData/NpcFunData/NpcFunParData 全表（454/42/136 条）没有「暗阴」NPC，
 *        AnYinNpcDlg 的 npcCfg 来自 FubenNpc 运行时配置（486 的 FubenNpcData 不在本地仓库）。
 *        因此这里按台账返回 0（inferred：不发明功能项，客户端会正确清空列表）。
 *
 *   2179 C2S IdMsg{str:npcId}（requestBoss，无回调）
 *        AnYinNpcDlg.ts @2604 发 C2S_2179（@2565 判定 funPar[0]=="requestBoss"），sendMsg 无回调；
 *        本服无暗阴 BOSS 刷新链，只 ack 并在 p.anyin[npcId].boss 记账，不生成 BOSS。
 *
 *   1217 / 1218 C2S IdMsg（表内保留号）
 *        1.0.486 全量 1444 个客户端模块里，C2S_1217 / C2S_1218 只在 MessageProto.ts @36724 / @36784
 *        的枚举定义出现，没有任何 addEvent/sendMsg 消费者。按「空 handler：只 ack 0，不造业务」注册。
 *        msgmap 里 1217 resp=PlayerRankInfo、1218 resp=IdMsg，但无消费者，ack 空体即可。
 */
import { registerHandlers } from '../../core/router.ts';
import type { ServerDeps } from '../../core/deps.ts';
import type { Handler } from '../../core/types.ts';
import type { PlayerRecord } from '../../core/store.ts';

type AnyinDeps = Pick<ServerDeps, 'ackCode' | 'world'>;

let ackCode = null as unknown as AnyinDeps['ackCode'];
let world = null as unknown as AnyinDeps['world'];

/**
 * 2178 NPC 功能状态：0=无功能列表 / 1=npcCfg.npcFun / 2=npcCfg.npcFun2。
 * 本地没有暗阴 NPC 功能配置表，恒返回 0（inferred；见文件头证据）。
 */
export function anyinNpcStatus(p: PlayerRecord | null | undefined, npcId: string): number {
  void p;
  void npcId;
  return 0;
}

/** 2179 记账：只累计请求次数，不做 BOSS 生成。 */
export function anyinRecordBossRequest(p: PlayerRecord, npcId: string): number {
  const all = (p.anyin ??= {});
  const rec = (all[npcId] ??= {});
  rec.boss = Math.max(0, Math.trunc(Number(rec.boss ?? 0) || 0)) + 1;
  return rec.boss;
}

const handlers: Record<number, Handler> = {
  // 2178 查询 NPC 功能状态：IdMsg{str:npcId} → IntStrMsg{strValue:npcId,intValue:0}
  2178: (d, ctx, uuid) => {
    const p = ctx.player;
    const npcId = String(d?.str ?? '');
    if (!p || !npcId) return ackCode(ctx, 2178, -1, uuid);
    ctx.send(2178, { strValue: npcId, intValue: anyinNpcStatus(p, npcId) }, 0, uuid);
    ctx.log('ANYIN 2178 ' + p.name + ' npc=' + npcId);
  },
  // 2179 请求 BOSS（客户端无回调）：只 ack + 台账 boss++，不生成 BOSS
  2179: (d, ctx, uuid) => {
    const p = ctx.player;
    const npcId = String(d?.str ?? '');
    if (!p || !npcId) return ackCode(ctx, 2179, -1, uuid);
    const n = anyinRecordBossRequest(p, npcId);
    world.save();
    ackCode(ctx, 2179, 0, uuid);
    ctx.log('ANYIN 2179 ' + p.name + ' npc=' + npcId + ' boss=' + n);
  },
  // 1217 表内保留号：486 客户端无任何 C2S_1217 发送点（只有 MessageProto 枚举），ack 0 即可
  1217: (_d, ctx, uuid) => {
    ackCode(ctx, 1217, 0, uuid);
    ctx.log('ANYIN 1217 reserved ack');
  },
  // 1218 表内保留号：486 客户端无任何 C2S_1218 发送点（只有 MessageProto 枚举），ack 0 即可
  1218: (_d, ctx, uuid) => {
    ackCode(ctx, 1218, 0, uuid);
    ctx.log('ANYIN 1218 reserved ack');
  },
};

export function registerAnyin(deps: AnyinDeps): void {
  ackCode = deps.ackCode;
  world = deps.world;
  registerHandlers(handlers, 'modules/misc/anyin.ts');
}
