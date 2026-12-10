# 探针回归结果

> 由 `bash tools/regress.sh` 生成：逐个运行 `tools/probe-*.mjs`（每个 25 s 超时），对同一份 `server/data/world.json`。

- 通过 **24** / 失败 **16** / 共 **40**

| 探针 | 结果 | 最后一行输出（截断） |
|---|---|---|
| `probe-ai.mjs` | ✅ 通过 | `PASS ai` |
| `probe-attr.mjs` | ❌ 失败 | `FAIL attr` |
| `probe-auction.mjs` | ✅ 通过 | `FAIL auction` |
| `probe-box.mjs` | ✅ 通过 | `存档 boxes = {"1":0,"4":2,"7":1} items = 2059` |
| `probe-buff.mjs` | ✅ 通过 | `PASS buff` |
| `probe-card-uplevel.mjs` | ❌ 失败 | `Node.js v24.22.3` |
| `probe-card.mjs` | ❌ 失败 | `Node.js v24.22.3` |
| `probe-chat.mjs` | ✅ 通过 | `PASS chat` |
| `probe-crit.mjs` | ❌ 失败 | `FAIL crit` |
| `probe-damage.mjs` | ✅ 通过 | `<- S2C_111 [{"id":"pmwfpcy8646b","death":0,"attackResult":1,"curHp":10001,"status":1,"hurt` |
| `probe-drops.mjs` | ❌ 失败 | `FAIL drops` |
| `probe-equip.mjs` | ❌ 失败 | `Node.js v24.22.3` |
| `probe-friend.mjs` | ❌ 失败 | `Node.js v24.22.3` |
| `probe-fuben.mjs` | ✅ 通过 | `<- S2C_202 CLEAR [{"tempId":"E02010001","uuid":"fb-f1001-E02010001","count":1,"isBind":1,"` |
| `probe-fund.mjs` | ✅ 通过 | `saved {"lv":149,"claimed":["8:2501"],"gold":211345,"money":319916}` |
| `probe-guild.mjs` | ❌ 失败 | `FAIL guild` |
| `probe-hate.mjs` | ✅ 通过 | `PASS hate` |
| `probe-item.mjs` | ❌ 失败 | `Node.js v24.22.3` |
| `probe-mail.mjs` | ✅ 通过 | `存档 mails = [["m-welcome",1,true],["m-box",0,true]]` |
| `probe-misc.mjs` | ✅ 通过 | `652 bytes=1535 {"hdView":1,"zhuHdId":"lzhd_laobing_001","lzhdEndTime":"1796997857965","lzh` |
| `probe-misc2.mjs` | ❌ 失败 | `FAIL misc2` |
| `probe-mount.mjs` | ✅ 通过 | `<- S2C_11 net_mountId = "5000001"` |
| `probe-multi.mjs` | ❌ 失败 | `FAIL multi` |
| `probe-qd.mjs` | ✅ 通过 | `saved {"days":13,"qd":["meiri_reward_1","meiri_reward_2","meiri_reward_3","meiri_reward_4"` |
| `probe-rank.mjs` | ✅ 通过 | `631 uuid=5 {"arenaRankPlayer":[{"id":"99999999990000000000robot155","name":"SCRIPTFANYI002` |
| `probe-relive.mjs` | ❌ 失败 | `Node.js v24.22.3` |
| `probe-room.mjs` | ❌ 失败 | `FAIL room` |
| `probe-s2c-addevent.mjs` | ✅ 通过 | `PASS s2c-addevent` |
| `probe-s2c-echo.mjs` | ❌ 失败 | `FAIL s2c-echo` |
| `probe-shop.mjs` | ✅ 通过 | `<- S2C_20 uuid=0 code=-1 {"errorNum":-1}` |
| `probe-sign.mjs` | ✅ 通过 | `loginDays 13 claimed [ '2', '1' ]` |
| `probe-sign2.mjs` | ✅ 通过 | `saved 13 [ '2', '1' ] [ '1' ]` |
| `probe-single-loop.mjs` | ✅ 通过 | `PASS single-loop` |
| `probe-sm.mjs` | ✅ 通过 | `<- S2C_20 ERR {"errorNum":-1}` |
| `probe-spring.mjs` | ✅ 通过 | `saved {"gifts":{"0:1":1},"pass":true,"claimed":["1","1:1"]}` |
| `probe-stables.mjs` | ✅ 通过 | `FAIL stables` |
| `probe-stren.mjs` | ✅ 通过 | `<- S2C_53 uuid=50 code=0 {"list":[{"weidu":2,"buwei":0,"lv":202,"verNum":0,"playerId":"","` |
| `probe-swshop.mjs` | ✅ 通过 | `-> C2S_224 R10011_I0020004 x 1` |
| `probe-talent.mjs` | ❌ 失败 | `FAIL talent` |
| `probe-task.mjs` | ❌ 失败 | `Node.js v24.22.3` |
