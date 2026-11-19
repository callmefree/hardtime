# 探针回归结果

> 由 `bash tools/regress.sh` 生成：逐个运行 `tools/probe-*.mjs`（每个 25 s 超时），对同一份 `server/data/world.json`。

- 通过 **39** / 失败 **1** / 共 **40**

| 探针 | 结果 | 最后一行输出（截断） |
|---|---|---|
| `probe-ai.mjs` | ✅ 通过 | `PASS ai` |
| `probe-attr.mjs` | ✅ 通过 | `PASS attr` |
| `probe-auction.mjs` | ✅ 通过 | `PASS auction` |
| `probe-box.mjs` | ✅ 通过 | `存档 boxes = {"1":0,"4":2,"7":1} items = 3265` |
| `probe-buff.mjs` | ❌ 失败 | `FAIL buff (存档里没有 I0050001)` |
| `probe-card-uplevel.mjs` | ✅ 通过 | `存档 cards[1] = {"status":2,"lv":133,"star":0,"num":0} money 294399` |
| `probe-card.mjs` | ✅ 通过 | `存档 cards[1] = {"status":2,"lv":133,"star":0,"num":0}` |
| `probe-chat.mjs` | ✅ 通过 | `PASS chat` |
| `probe-crit.mjs` | ✅ 通过 | `PASS crit` |
| `probe-damage.mjs` | ✅ 通过 | `<- S2C_18 drop [{"uuId":"drop-Mb1001003-s0-0-1795075108580","tId":"I0110507","count":2,"x"` |
| `probe-drops.mjs` | ✅ 通过 | `PASS drops` |
| `probe-equip.mjs` | ✅ 通过 | `脱后 bag = 4` |
| `probe-friend.mjs` | ✅ 通过 | `PASS friend` |
| `probe-fuben.mjs` | ✅ 通过 | `<- S2C_202 CLEAR [{"tempId":"E02010001","uuid":"fb-f1001-E02010001","count":1,"isBind":1,"` |
| `probe-fund.mjs` | ✅ 通过 | `saved {"lv":52,"claimed":["1:1","1:1:1","8:2501"],"gold":119258,"money":295061}` |
| `probe-guild.mjs` | ✅ 通过 | `PASS guild` |
| `probe-hate.mjs` | ✅ 通过 | `PASS hate` |
| `probe-item.mjs` | ✅ 通过 | `存档: hp = 387 该道具 = {"uuid":"it-mwk9iiqa978","tempId":"I0060001","count":103,"bag` |
| `probe-mail.mjs` | ✅ 通过 | `存档 mails = [["m-welcome",1,true],["m-box",0,true]]` |
| `probe-misc.mjs` | ✅ 通过 | `652 bytes=1535 {"hdView":1,"zhuHdId":"lzhd_laobing_001","lzhdEndTime":"1795161561861","lzh` |
| `probe-misc2.mjs` | ✅ 通过 | `PASS misc2` |
| `probe-mount.mjs` | ✅ 通过 | `<- S2C_682 {"mountIds":{"strs":["5000001"]},"showId":"5000001"}` |
| `probe-multi.mjs` | ✅ 通过 | `PASS multi` |
| `probe-qd.mjs` | ✅ 通过 | `saved {"days":9,"qd":["meiri_reward_1"],"qdT":["1"],"money":291595}` |
| `probe-rank.mjs` | ✅ 通过 | `631 uuid=5 {"arenaRankPlayer":[{"id":"pmwfpcy8646b","name":"定心丸千雁","lv":52,"figh` |
| `probe-relive.mjs` | ✅ 通过 | `<- S2C_17 AroundMonster uuid=0 code=0 {"monsterMsgList":[{"id":"Mb1001003-s0","tId":"Mb100` |
| `probe-room.mjs` | ✅ 通过 | `PASS room` |
| `probe-s2c-addevent.mjs` | ✅ 通过 | `PASS s2c-addevent` |
| `probe-s2c-echo.mjs` | ✅ 通过 | `PASS s2c-echo` |
| `probe-shop.mjs` | ✅ 通过 | `<- S2C_20 uuid=0 code=-1 {"errorNum":-1}` |
| `probe-sign.mjs` | ✅ 通过 | `loginDays 9 claimed [ '2', '1' ]` |
| `probe-sign2.mjs` | ✅ 通过 | `saved 9 [ '2', '1' ] [ '1' ]` |
| `probe-single-loop.mjs` | ✅ 通过 | `PASS single-loop` |
| `probe-sm.mjs` | ✅ 通过 | `<- S2C_20 ERR {"errorNum":-1}` |
| `probe-spring.mjs` | ✅ 通过 | `saved {"gifts":{"0:1":1},"pass":true,"claimed":["1","1:1"]}` |
| `probe-stables.mjs` | ✅ 通过 | `PASS stables` |
| `probe-stren.mjs` | ✅ 通过 | `<- S2C_53 uuid=50 code=0 {"weidu":2,"buwei":0,"lv":164}` |
| `probe-swshop.mjs` | ✅ 通过 | `-> C2S_224 R10011_I0020004 x 1` |
| `probe-talent.mjs` | ✅ 通过 | `PASS talent` |
| `probe-task.mjs` | ✅ 通过 | `<- S2C_20 ErrorMsg uuid=0 code=-1 {"errorNum":-1}` |
