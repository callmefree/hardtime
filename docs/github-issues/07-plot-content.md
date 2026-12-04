<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：主线剧情战斗 1395 触发链（S2C_3.lookPlot + 血线 1395 + 1392/1393；1504 判定不该发）（2 号）
     建议标签：blocked, protocol, family:plot-content
     归类：已解除
-->

# 主线剧情战斗 1395 触发链（S2C_3.lookPlot + 血线 1395 + 1392/1393；1504 判定不该发）（2 号）

## 缺的号（2 = C2S 0 + S2C 1）

```
1395 1504
```

## 归类（第 213 轮复审）

**已解除**。第 260 轮已全部落地（server/src/modules/shared/task/plot.ts + index.ts 接线 + tools/check-plot1395.mjs unit 35/35、e2e hot 18/18 + 老表 12/12）：S2C_3 补 lookPlot、jq1001 刷剧本 BOSS、扣血点按 0.6/0.4/0.2 推 1395、BOSS 死推 1392、1393/1394 回 ack。第 259 轮复核推翻原判：server/data/config/PoltData.txt 有 18 行真实主线对白（id 10000-10017，列 id|headIcon|name|stage|text|sound|bgImg|playTime|isSkip），真门是 S2C_3.lookPlot 从未下发 + 1392/1393/1394 三个 handler 缺失 + jq1001 无刷怪点；1504 反而判定「不该发」。

## 为什么现在做不了

S2C_1395 是 PlotMainUI.showFightDialogue2(e.str)，只认 "10009"/"10010"/"10011" 三个字符串（对应 PoltConstantData 的 60%/40%/20% 血线对白），其它值静默丢弃；前置门是 S2C_3.lookPlot=1（gamepb.proto:75 int32 lookPlot=19），而 server/src/index.ts 的 ctx.send(3,...) 没有该字段（grep lookPlot server/src 命中 0）⇒ PlotMainUI 永不打开；剧本 BOSS 图 jq1001 既不匹配 isDungeonMap(/^f[0-9]+/) 也不在 spawns.json ⇒ 进图 0 怪。1504 侧：客户端 TBCEveManager 收 0==e.it 会调 addHuoDongFuBen() 给三图生成 [id,0,0]，FubenMeetingView.checkFuBenTime 的 (n>=i[1]||n<i[2]) 恒真 ⇒ 三图被移出副本列表；不发 1504 时三图本来就能显示 ⇒ 第 259 轮改走「让三图真可玩」（server/src/modules/shared/activity/actfuben.ts，探针 17+9 断言全绿）。

## 解锁条件

第 260 轮已落地：①S2C_3 补 lookPlot（plotDone==2 ? 2 : 1）；②plotPushOnHp 用左开右闭区间推 1395 并自带去重（ctx.plotRate），只推客户端认的 10009/10010/10011；③BOSS 死亡推 1392、补 1393（置 plotDone=2）/1394（空 ack）；④jq1001 刷怪走 server/src/modules/shared/task/plot.ts 的 plotSpawns（FubenConfig.boss 官方 id + MapConfig.inPoints 官方落点，+y 偏移为本地设计值）。

## 解锁后要做什么

解锁 1395 剧情战斗对白；1504 不再实现（实现即关功能，见 why）。

## 验收

- 2 号全部从 `node tools/coverage-hot.mjs` 的缺口清单消失（C2S 进 handlers、S2C 进字面量下发点）。
- `node tools/check-proto-compat-full.mjs` 保持 PROTO_COMPAT_FULL_OK。
- 该族有独立 e2e 探针，HOT/OLD 双表各跑 2 轮全绿。
- `docs/ROADMAP.md` 再生后该族应自动从硬阻塞表消失。

## 关闭条件

上面四条全部满足，且 ROADMAP 的硬阻塞族表里不再出现本族。

