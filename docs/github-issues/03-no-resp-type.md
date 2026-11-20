<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：空帧型 S2C 缺 resp 类型：只剩 1304 需要真 body（1 号）
     建议标签：blocked, protocol, family:no-resp-type
     归类：条件在仓库外
-->

# 空帧型 S2C 缺 resp 类型：只剩 1304 需要真 body（1 号）

## 缺的号（1 = C2S 1 + S2C 1）

```
1304
```

## 归类（第 213 轮复审）

**条件在仓库外**。第 215 轮口径纠偏后仅剩 1304：21 号里 20 号在 proto/hot/msgmap.json 的 resp 侧确实无类型，但它们本来就只需要一个 code（逐号核对客户端消费者，全部是 0==t 才继续、body 字段一个都不读），服务端也一直在用 ctx.ack 发空帧，只是旧统计针不收 ctx.ack，把 20 号误算成缺口。683 本轮补了 ack（MountTipDlg.onUpdateMountShow 此前永远等不到回调），1631/1811 走 glStartReq 形参 ack。剩下 1304（魔盒清腐化）需要 body 语义 + 热更表 resp 类型，与 magicbox 族同源，按第 220 轮 R7 拍板随魔盒归档 deferred-external（无随机属性数值即无腐化 body 可回）。

## 为什么现在做不了

server/src/proto.ts 的 encodeResp 在 resp 缺失时抛 no response type for msgId —— 只影响「要带体」的帧。空帧走 ctx.ack（buildS2C + ws.send，不经 encodeResp），所以「无 resp 类型」本身不阻塞下发，真正阻塞的是「客户端要读字段」的号（当前只有 1304 的腐化属性回包）。

## 解锁条件

1304 先等官方随机/腐化属性数值口径（见 magicbox 族，已归档 deferred-external），再补 proto/hot/msgmap.json 的 resp 类型；其余号维持 ctx.ack 空帧即可，新增缺口会被本族的动态口径自动收进来。

## 解锁后要做什么

解锁 1304 的真实回包（FuhuaResp/清腐化）；同时保留本族作为「无 resp 类型」根因的自动探测器。

## 验收

- 1 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

