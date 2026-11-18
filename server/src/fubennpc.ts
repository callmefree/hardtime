/**
 * 第 186 轮：副本 NPC 面板 FubenNpcDlg 的两个号（HOT-only）。
 *   2051 IdMsg{str:npcId} -> IntStrMsg{strValue:npcId, intValue:0 无功能 / 1 npcFun / 2 npcFun2}
 *   2052 IdMsg{str:npcId} -> 无 resp（客户端点「requestBoss」后只关闭面板）
 * 服务端没有副本 NPC 的击杀/领取状态模型，intValue 恒 1（功能组由客户端读 NpcFunParData 自己展开），
 * 只在 npcId 为空时回 0，避免客户端把空 id 当成可交互 NPC。
 */
export function npcStatusPayload(npcIdRaw: unknown) {
  const npcId = String(npcIdRaw ?? '').trim();
  if (!npcId) return { strValue: '', intValue: 0 };
  return { strValue: npcId, intValue: 1 };
}
