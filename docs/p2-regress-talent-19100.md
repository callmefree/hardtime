# 第 4 项隔离回归取证（36 探针，2026-11-14）

> 来源：在 PORT=19100 隔离服务（新 server/src/index.ts + 独立 WORLD_FILE / TRAFFIC_LOG）上，以 TALENT_STRICT=1 bash tools/regress.sh 跑出，原始报告见下。
> 为什么不直接对 9100 老服务跑全量：老服务没有 190/191/192 的专属 handler，全量回归会把 generic 兜底的空值帧（0800 / 0a00）写进仓库 captures，污染 coverage 口径；故用隔离服务 + 独立日志，再把 12 帧真实值取证单独落到 captures/traffic-talent-echo-19100.jsonl。
> 隔离目录已补齐 server/src/proto.ts 与 server/data/*（首次 28/8 的 8 个失败均为环境缺口，非代码回归）。9100 老服务与设备全程未动。仓库 docs/p2-regress.md 保留旧值不改，本文件是第 4 项新增取证。

---

# 探针回归结果

> 由 `bash tools/regress.sh` 生成：逐个运行 `tools/probe-*.mjs`（每个 25 s 超时），对同一份 `server/data/world.json`。

- 通过 **36** / 失败 **0** / 共 **36**

| 探针 | 结果 | 最后一行输出（截断） |
|---|---|---|
| `probe-ai.mjs` | ✅ 通过 | `PASS ai` |
| `probe-attr.mjs` | ✅ 通过 | `PASS attr` |
| `probe-auction.mjs` | ✅ 通过 | `PASS auction` |
| `probe-box.mjs` | ✅ 通过 | `存档 boxes = {"1":0,"4":2,"7":1} items = 38` |
| `probe-buff.mjs` | ✅ 通过 | `PASS buff` |
| `probe-card-uplevel.mjs` | ✅ 通过 | `存档 cards[1] = {"status":2,"lv":6,"star":0,"num":0} money 71388` |
| `probe-card.mjs` | ✅ 通过 | `存档 cards[1] = {"status":2,"lv":6,"star":0,"num":0}` |
| `probe-chat.mjs` | ✅ 通过 | `PASS chat` |
| `probe-crit.mjs` | ✅ 通过 | `PASS crit` |
| `probe-damage.mjs` | ✅ 通过 | `<- S2C_18 drop [{"uuId":"drop-Mb1001003-s0-0-1794667874596","tId":"I0050001","count":2,"x"` |
| `probe-drops.mjs` | ✅ 通过 | `PASS drops` |
| `probe-equip.mjs` | ✅ 通过 | `脱后 bag = 4` |
| `probe-friend.mjs` | ✅ 通过 | `PASS friend` |
| `probe-fuben.mjs` | ✅ 通过 | `<- S2C_202 CLEAR [{"tempId":"I0050001","uuid":"fb-f1001-I0050001","count":5,"isBind":1,"it` |
| `probe-fund.mjs` | ✅ 通过 | `saved {"lv":50,"claimed":["1:1","1:1:1"],"gold":100202,"money":71794}` |
| `probe-guild.mjs` | ✅ 通过 | `PASS guild` |
| `probe-hate.mjs` | ✅ 通过 | `PASS hate` |
| `probe-item.mjs` | ✅ 通过 | `存档: hp = 1080 该道具 = undefined` |
| `probe-mail.mjs` | ✅ 通过 | `存档 mails = [["m-welcome",1,true],["m-box",0,true]]` |
| `probe-misc.mjs` | ✅ 通过 | `652 bytes=23 {"hdView":0,"zhuHdId":"","lzhdEndTime":"1795272731977","laobingbi":0,"todayLa` |
| `probe-misc2.mjs` | ✅ 通过 | `PASS misc2` |
| `probe-mount.mjs` | ✅ 通过 | `<- S2C_682 {"mountIds":{"strs":["5000001"]},"showId":"5000001"}` |
| `probe-qd.mjs` | ✅ 通过 | `saved {"days":4,"qd":["meiri_reward_1"],"qdT":["1"],"money":70794}` |
| `probe-rank.mjs` | ✅ 通过 | `631 uuid=5 {"arenaRankPlayer":[{"id":"pmwfpcy8646b","name":"定心丸千雁","lv":50,"figh` |
| `probe-relive.mjs` | ✅ 通过 | `<- S2C_17 AroundMonster uuid=0 code=0 {"monsterMsgList":[{"id":"Mb1001003-s0","tId":"Mb100` |
| `probe-room.mjs` | ✅ 通过 | `PASS room` |
| `probe-shop.mjs` | ✅ 通过 | `<- S2C_222 uuid=4 code=0 {"intValue2":-1,"intValue3":-1,"intValue":28,"strValue":"S1_I0030` |
| `probe-sign.mjs` | ✅ 通过 | `loginDays 4 claimed [ '2', '1' ]` |
| `probe-sign2.mjs` | ✅ 通过 | `saved 4 [ '2', '1' ] [ '1' ]` |
| `probe-sm.mjs` | ✅ 通过 | `<- S2C_20 ERR {"errorNum":-1}` |
| `probe-spring.mjs` | ✅ 通过 | `saved {"gifts":{"0:1":1},"pass":true,"claimed":["1","1:1"]}` |
| `probe-stables.mjs` | ✅ 通过 | `PASS stables` |
| `probe-stren.mjs` | ✅ 通过 | `<- S2C_53 uuid=50 code=0 {"weidu":2,"buwei":0,"lv":29}` |
| `probe-swshop.mjs` | ✅ 通过 | `-> C2S_224 R10011_I0020004 x 1` |
| `probe-talent.mjs` | ✅ 通过 | `PASS talent` |
| `probe-task.mjs` | ✅ 通过 | `<- S2C_428 IdMsg uuid=0 code=0 {"str":"TM1003019"}` |
