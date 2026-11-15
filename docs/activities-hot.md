# 活动中心：愚人节 / 半周年 / 十一活动（第 85 轮，21 号）

## 为什么一次能做 21 号

三套活动在 client-hot 里是**换皮镜像**：AprilFoolsManager.ts / HalfYearManager.ts / ElevenActManager.ts
三份 Manager 的 sendMsg 骨架完全一致——签到 QDInfo、通行证 FundInfo、礼包 IntStrMsgList、兑换
NewYearInfo、机器人任务 RobotAccepttask、版本号 IntMsg，只有「寻宝 / 探宝」各有一号专属载荷。
所以一个 server/src/activities.ts（215 行）就覆盖了 21 个 C2S 号，加密靠「一次建模 ×3 实例」。

## 消息表（HOT 表类型已核对 proto/hot/msgmap.json）

| 号 | 活动 | 请求 → 响应 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 901 | 愚人节 | 无 → QDInfo | AprilFoolsManager.initData | 免费档签到 7 天，state=1 未领取 |
| 903 | 愚人节 | 无 → FundInfo | 同上 | 通行证档位，it2=0 不亮红点 |
| 905 | 愚人节 | IntMsg{it} → IntStrMsgList | initData 对 it=0/1 各发一次（带回调） | it=0 走 Gift1Data、it=1 走 Gift2Data |
| 907 | 愚人节 | 无 → NewYearInfo | initData | 兑换页，ydAllcount=0 |
| 1851 | 愚人节 | 无 → XunBaoInfo | initData | 寻宝，freeCount=3 |
| 1856 | 愚人节 | 无 → RobotAccepttask | initData{it:3} | 三条确定性任务，status=0 |
| 1861 | 愚人节 | 无 → IntMsg | initData | it=999 作 openVerNum |
| 1311 | 半周年 | 无 → QDInfo | HalfYearManager.initData | 免费档 14 天 + 累计档（SignedAwardData） |
| 1313 | 半周年 | 无 → FundInfo | 同上 | 通行证 |
| 1315 | 半周年 | IntMsg{it} → IntStrMsgList | initData 各一次 | 两档礼包 |
| 1317 | 半周年 | 无 → NewYearInfo | initData | 兑换页 |
| 1327 | 半周年 | 无 → RobotAccepttask | initData（无回调） | 机器人任务 |
| 1330 | 半周年 | 无 → IntMsg | initData | openVerNum |
| 1883 | 半周年 | 无 → TanBaoInfo | initData | 探宝，结构合法空盘 |
| 1887 | 半周年 | 无 → RobotAccepttask | initData | 机器人任务，客户端 .some(status==2) |
| 1431 | 十一活动 | 无 → QDInfo | ElevenActManager.initData | 免费档 13 天 |
| 1433 | 十一活动 | 无 → FundInfo | 同上 | 通行证 |
| 1436 | 十一活动 | IntMsg{it} → IntStrMsgList | initData 各一次 | 两档礼包 |
| 1438 | 十一活动 | 无 → NewYearInfo | initData | 兑换页 |
| 1448 | 十一活动 | 无 → RobotAccepttask | initData | 机器人任务 |
| 1450 | 十一活动 | 无 → IntMsg | initData | openVerNum |

## 三条载荷不变量（客户端不判空，缺字段直接 TypeError）

1. **QDInfo.awards 必须非空**：dealMsg_901 / dealMsg_1311 是 e.awards.some(x => 2 == x.state)。
   只取 verNum=0 的免费档行（id 1..N），保证 qdIndex 从 1 连续递增——AprilFoolsSignedView
   用 find(i => i.qdIndex == day) 反查 state，进阶档（verNum=1，id 1001+）走 SignedAwardData。
2. **FundInfo.list / IntStrMsgList.list / RobotAccepttask.robotTask 必须是非空数组**：
   客户端直接 e.list.length 遍历、for (const s of t.list)、e.robotTask.some(...) 与
   yuanJingInfo.sort(...)，undefined 一律崩。
3. **所有 state 回「未领取 / 未购买」**：本轮是只读信息面，领取类 C2S（902/904/906 一类）不在缺口
   清单里、客户端也没发，所以服务端**完全不写玩家存档**，重启无副作用、探针可无限重跑。

## 配置取值口径

- 签到行：<Prefix>SignedData，列 id/day/item/verNum；verNum=0 免费档、verNum=1 进阶档。
- 累计签到：<Prefix>SignedAwardData（只有 HalfYear / Eleven 有，AprilFools 没有 → leiJiAwards 空数组）。
- 通行证：<Prefix>PassData，列 id/type/conditionPara/index → it1=index、it2=0、it3=id。
- 礼包：<Prefix>Gift1Data（905/1315/1436 的 it=0）与 <Prefix>Gift2Data（it=1），strValue=礼包 id。
- 活动结束时间：activityOpenTimeData 里 openKey 的 endtime（绝对秒）——
  愚人节 aprilFools_huodong=1775836799、半周年 banzhounian_huodong=1771084799、
  十一活动 guoqing_huodong=1760198399。
- 1861/1330/1450 回 it=999 当 openVerNum：客户端用它判定「该配置行是否已随版本开放」，
  私有服把所有内容一次放开（否则 verNum>999 的新档位会被隐藏）。

## 诚实边界

- **只读**：签到领取、基金购买/领取、礼包购买、兑换、寻宝抽奖、探宝翻牌、转盘（ElevenZhuanPanData）
  一律没有实现，对应 C2S 也不在缺口清单里，谈不上「假实现」；界面上会显示为「未领取」。
- 寻宝 / 探宝只回结构合法空盘（xunBaoNineGridInfo、tanBaoJiangChi 为空），客户端九宫格是空的。
- hdEndTime 是绝对秒（与 activityOpenTimeData.endtime 同口径）；这三个 Manager 目前都不读它，
  真正读的是各活动 Dlg 的倒计时，故不会因为「剩余秒数 vs 时间戳」口径差异而显示错乱。
- 活动开关仍由客户端 isOpenById("so_yurenjie" / "so_guoqinghuodong") 决定（HalfYearManager 走
  getActIdOpen()）；服务端不看开关，谁发都回，方便探针直连。

## 复现

    node tools/check-activities.mjs --unit                                   # unit 57/57
    PORT=9109 PROTO_DIR=hot WORLD_FILE=/workspace/.tmp/act85/world.json \
      node --experimental-strip-types server/src/index.ts                    # 隔离服
    PORT=9109 node tools/check-activities.mjs                               # e2e 35/35
