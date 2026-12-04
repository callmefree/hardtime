<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：跨服/顶号族（36 已解禁；42/43 需跨服链路；45 归档）（3 号）
     建议标签：blocked, protocol, family:forbidden
     归类：条件在仓库外
-->

# 跨服/顶号族（36 已解禁；42/43 需跨服链路；45 归档）（3 号）

## 缺的号（3 = C2S 0 + S2C 2）

```
42 43 45
```

## 归类（第 213 轮复审）

**条件在仓库外**。第 226 轮拆分：36 已真实化（顶号通知，复用既有 kickSameRole）；42/43 跨服请求需第二 socket 换轨与独立监听，判定 deferred-external 并加静态守卫；45 归档（唯一行为是 isLocalTest 里一行 warn）。

## 为什么现在做不了

36 已于第 226 轮落地：server/src/core/multiplayer.ts 的 kickSameRole 在 announceLeave 之前 emit(q, 36, { it: 2 })，客户端 NetClient 的 netFun[S2C_36] 收 it=2 自行断线并关重连（服务端不主动 ws.close，强关会走意外断线分支触发 doReconnect）；探针 tools/check-kick36-unit.mjs 7 条断言。42 仍是跨服请求 CrossRequest{tchToken,address,port}（没有 it 字段）：客户端只有 code==0 且 body!=null 才 destroyInstance + connectKuaFu，一旦连通会把全部流量切到 kua socket ⇒ 必须实现一个完整可玩的第二会话（票据单次消费 + TTL + 绑 playerId），且不能把 kua 地址指向主端口（会被 kickSameRole 踢自己）。三条高危：36 与 kua 互斥（onSocketConnectClosed(2) 会销毁两条 socket）、ctx 闭包捕获局部 ws、同 player 两 ctx 会被算两个在线。**第 264 轮复核订正**：43（回迁请求）在两版 msgmap 里都没有条目，全仓搜 CrossRequest / KU_PORT / kuaSocket 三关键字 0 命中（42 的 request 类型只存在于 proto 定义）；45 的旧说法「唯一行为是 isLocalTest 里一行 warn」与代码不符 —— 全仓搜 HaredInfo / isLocalTest 同样 0 命中，已无任何发送点 ⇒ 45 按「已无发送点 · 归档不发」处理（保留在 ids 里登记，不投入实装，也不该被当成待实现项）。

## 解锁条件

42/43 需跨服第二会话架构（独立 KU_PORT 监听 + 单次票据 + 回迁协议 43），属于多轮工程；在此之前只保留 tools/check-cross42-guard.mjs 守卫，绝不发 code=0 + 空 address 那种会让客户端永久卡 _connected_kuafu 的帧。

## 解锁后要做什么

36 已解锁（见上）；42/43 解锁跨服 3v3 与跨服战报链路。

## 验收

- 3 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

