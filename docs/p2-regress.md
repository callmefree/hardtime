# 探针回归结果

> 由 `bash tools/regress.sh` 生成：逐个运行 `tools/probe-*.mjs`（每个 25 s 超时），对同一份 `server/data/world.json`。

- 通过 **31** / 失败 **1** / 共 **32**

| 探针 | 结果 | 最后一行输出（截断） |
|---|---|---|
| `probe-ai.mjs` | ✅ 通过 | `PASS ai` |
| `probe-auction.mjs` | ✅ 通过 | `PASS auction` |
| `probe-box.mjs` | ✅ 通过 | `存档 boxes = {"1":0,"4":2,"7":1} items = 30` |
| `probe-card-uplevel.mjs` | ✅ 通过 | `存档 cards[1] = {"status":2,"lv":4,"star":0,"num":0} money 78880` |
| `probe-card.mjs` | ✅ 通过 | `存档 cards[1] = {"status":2,"lv":4,"star":0,"num":0}` |
| `probe-chat.mjs` | ✅ 通过 | `PASS chat` |
| `probe-damage.mjs` | ✅ 通过 | `<- S2C_18 drop [{"uuId":"drop-Mb1001003-s0-0-1794650901660","tId":"I0050001","count":2,"x"` |
| `probe-drops.mjs` | ✅ 通过 | `PASS drops` |
| `probe-equip.mjs` | ✅ 通过 | `脱后 bag = 4` |
| `probe-friend.mjs` | ✅ 通过 | `PASS friend` |
| `probe-fuben.mjs` | ✅ 通过 | `<- S2C_202 CLEAR [{"tempId":"I0050001","uuid":"fb-f1001-I0050001","count":5,"isBind":1,"it` |
| `probe-fund.mjs` | ✅ 通过 | `saved {"lv":50,"claimed":["1:1","1:1:1"],"gold":100202,"money":79230}` |
| `probe-guild.mjs` | ✅ 通过 | `PASS guild` |
| `probe-hate.mjs` | ❌ 失败 | `贴身 8s 内挨打次数 = 3 (应 > 0，说明已建立仇恨)` |
| `probe-item.mjs` | ✅ 通过 | `存档: hp = 958 该道具 = undefined` |
| `probe-mail.mjs` | ✅ 通过 | `存档 mails = [["m-welcome",1,true],["m-box",0,true]]` |
| `probe-misc.mjs` | ✅ 通过 | `652 bytes=23 {"hdView":0,"zhuHdId":"","lzhdEndTime":"1795255763243","laobingbi":0,"todayLa` |
| `probe-misc2.mjs` | ✅ 通过 | `PASS misc2` |
| `probe-mount.mjs` | ✅ 通过 | `<- S2C_682 {"mountIds":{"strs":["5000001"]},"showId":"5000001"}` |
| `probe-qd.mjs` | ✅ 通过 | `saved {"days":4,"qd":["meiri_reward_1"],"qdT":["1"],"money":78230}` |
| `probe-rank.mjs` | ✅ 通过 | `631 uuid=5 {"arenaRankPlayer":[{"id":"pmwfpcy8646b","name":"定心丸千雁","lv":50,"figh` |
| `probe-relive.mjs` | ✅ 通过 | `<- S2C_17 AroundMonster uuid=0 code=0 {"monsterMsgList":[{"id":"Mb1001003-s0","tId":"Mb100` |
| `probe-room.mjs` | ✅ 通过 | `PASS room` |
| `probe-shop.mjs` | ✅ 通过 | `<- S2C_222 uuid=4 code=0 {"intValue2":-1,"intValue3":-1,"intValue":36,"strValue":"S1_I0030` |
| `probe-sign.mjs` | ✅ 通过 | `loginDays 4 claimed [ '2', '1' ]` |
| `probe-sign2.mjs` | ✅ 通过 | `saved 4 [ '2', '1' ] [ '1' ]` |
| `probe-sm.mjs` | ✅ 通过 | `<- S2C_20 ERR {"errorNum":-1}` |
| `probe-spring.mjs` | ✅ 通过 | `saved {"gifts":{"0:1":1},"pass":true,"claimed":["1","1:1"]}` |
| `probe-stables.mjs` | ✅ 通过 | `PASS stables` |
| `probe-stren.mjs` | ✅ 通过 | `<- S2C_53 uuid=50 code=0 {"weidu":2,"buwei":0,"lv":21}` |
| `probe-swshop.mjs` | ✅ 通过 | `-> C2S_224 R10011_I0020004 x 1` |
| `probe-task.mjs` | ✅ 通过 | `<- S2C_428 IdMsg uuid=0 code=0 {"str":"TM1003001"}` |
