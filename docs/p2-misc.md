# 其余高频 C2S（461/39、493/495、404、233、321）

这些都是客户端在登录/进图/开面板时自动发、此前没有任何 handler 的消息。共同约束：**响应全零会编码成 0 字节，客户端当 `null`**，所以每条都塞了非零字段。

| msgId | 请求 | 响应 | 处理 |
|---|---|---|---|
| 461 | `IdMsg{str}` | `IdMsg` | 原样回显 `str`（实测客户端传物品 id，如 `I0050001`）|
| 39 | `IdMsg{str}` | `IdMsg` | 原样回显 |
| 493 | `IntMsg{it}` | `IntStrList{list,str}` | `list: []`、`str: it`（实测 `it=6`）|
| 495 | （无） | `IntStrList` | `list: []`、`str:'0'` |
| 404 | （无） | `GuaJiInfoResp{status,items,logs,startTime,logtj,mapId,leftTime,guajiSet}` | `status:0`、`startTime:Date.now()`、`mapId:p.mapId`、`leftTime:'0'` |
| 233 | （无） | `ShowBangPaiInfoResp{...}` | 未加入帮派：`limitLv:10`、`info:'单机模式未加入帮派'`、`count:0`、`list:[]` |
| 321 | `IdMsg{str:mapId}` | `CopyMapMonster{bossInfo,leftime,boxCount}` | `leftime:'600'`（倒计时保证非空）|

## 仍然走「通用兜底 + 空包跳过」的

`356 PushMessageResps`（系统推送，只有一个 `repeated LiaotianRes`）、`377 HaoYouListResp`（三个空列表 → 0 字节）、`401 BossPanelResp`、`696 HuanHuaResp`、`721 TeamFuBenStatus`、`326 QinJiaoInfo` —— 这些响应**只有 repeated 字段**，空列表编码即 0 字节，假数据又会让对应 UI 渲染出空白行，所以暂时不造假，保持跳过（客户端只是不显示内容，不报错）。

## 验证

探针：461 `{"str":"I0050001"}` 10 B、493 3 B、495 3 B、404 31 B（含 `mapId m1001`）、233 50 B、321 7 B。

真机：进图 + 打开右侧「推荐挂机」后面板，`[PAT]dispatch` 计数 **0**；服务端按顺序收到 `C2S_495 uuid=108`、`C2S_404`、`C2S_493 {"it":6} uuid=117`、`C2S_233` 并全部应答。
