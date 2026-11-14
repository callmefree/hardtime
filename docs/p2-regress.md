# 探针回归结果

> 由 `bash tools/regress.sh` 生成：逐个运行 `tools/probe-*.mjs`（每个 25 s 超时），对同一份 `server/data/world.json`。

- 通过 **22** / 失败 **0** / 共 **22**

| 探针 | 结果 | 最后一行输出（截断） |
|---|---|---|
| `probe-box.mjs` | ✅ 通过 | `存档 boxes = {"1":0,"4":2,"7":1} items = 23` |
| `probe-card-uplevel.mjs` | ✅ 通过 | `存档 cards[1] = {"status":2,"lv":2,"star":0,"num":0} money 96501` |
| `probe-card.mjs` | ✅ 通过 | `存档 cards[1] = {"status":2,"lv":2,"star":0,"num":0}` |
| `probe-damage.mjs` | ✅ 通过 | `<- S2C_18 drop [{"uuId":"drop-Mb1001003-s0-1794639427427","tId":"I0050001","count":1,"x":1` |
| `probe-equip.mjs` | ✅ 通过 | `脱后 bag = 4` |
| `probe-fuben.mjs` | ✅ 通过 | `<- S2C_202 CLEAR [{"tempId":"I0050001","uuid":"fb-f1001-I0050001","count":5,"isBind":1,"it` |
| `probe-fund.mjs` | ✅ 通过 | `saved {"lv":50,"claimed":["1:1","1:1:1"],"gold":100202,"money":96801}` |
| `probe-item.mjs` | ✅ 通过 | `存档: hp = 1080 该道具 = {"uuid":"it-2","tempId":"I0060001","count":5}` |
| `probe-mail.mjs` | ✅ 通过 | `存档 mails = [["m-welcome",1,true],["m-box",0,true]]` |
| `probe-misc.mjs` | ✅ 通过 | `652 bytes=23 {"hdView":0,"zhuHdId":"","lzhdEndTime":"1795244244777","laobingbi":0,"todayLa` |
| `probe-mount.mjs` | ✅ 通过 | `<- S2C_682 {"mountIds":{"strs":["5000001"]},"showId":"5000001"}` |
| `probe-qd.mjs` | ✅ 通过 | `saved {"days":4,"qd":["meiri_reward_1"],"qdT":["1"],"money":96801}` |
| `probe-rank.mjs` | ✅ 通过 | `631 uuid=5 {"arenaRankPlayer":[{"id":"pmwfpcy8646b","name":"定心丸千雁","lv":50,"figh` |
| `probe-relive.mjs` | ✅ 通过 | `<- S2C_17 AroundMonster uuid=0 code=0 {"monsterMsgList":[{"id":"Mb1001003-s0","tId":"Mb100` |
| `probe-shop.mjs` | ✅ 通过 | `<- S2C_222 uuid=4 code=0 {"intValue2":-1,"intValue3":-1,"intValue":47,"strValue":"S1_I0030` |
| `probe-sign.mjs` | ✅ 通过 | `loginDays 4 claimed [ '2', '1' ]` |
| `probe-sign2.mjs` | ✅ 通过 | `saved 4 [ '2', '1' ] [ '1' ]` |
| `probe-sm.mjs` | ✅ 通过 | `<- S2C_227 {"intValue2":10,"intValue3":-1,"intValue":1,"strValue":"Fb_1_I00200025","intVal` |
| `probe-spring.mjs` | ✅ 通过 | `saved {"gifts":{"0:1":1},"pass":true,"claimed":["1","1:1"]}` |
| `probe-stren.mjs` | ✅ 通过 | `<- S2C_53 uuid=50 code=0 {"weidu":2,"buwei":0,"lv":10}` |
| `probe-swshop.mjs` | ✅ 通过 | `<- S2C_224 {"intValue2":10,"intValue3":0,"intValue":-1,"strValue":"R10011_I0020004"}` |
| `probe-task.mjs` | ✅ 通过 | `<- S2C_428 IdMsg uuid=0 code=0 {"str":"TM1001006"}` |
