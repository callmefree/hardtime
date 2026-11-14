# P2 · 装备强化（C2S_53）

## 结论：等级由服务端权威，数值与消耗都读配置

`client-js/RoleQiangHuaView.ts`：

```js
onClickQianghua(){
  sendMsgCallBack(C2S_53, {weidu: this.weidu, buwei: this.selectIndex}, (t,e)=>{
    if (0==e) { … playerData.setEquipStrengthLv(t.lv, t.buwei); this.setLvByBuWei(t.buwei,t.lv) … }
  })
}
```

- `C2S_53 StrengthReq{int32 weidu=1; int32 buwei=2}` —— `weidu` 是装备页（`bodyEquip1=2` 冒险 / `bodyEquip2=3` 挑战），`buwei` 是 16 个部位之一（`selectIndex`）。
- `S2C_53 StrengthResp{int32 weidu=1; int32 buwei=2; int32 lv=3}` —— 只回**升级后的等级**，客户端自己更新本地 map。
- 面板上显示的当前等级来自 `S2C_4.zbStrengLvs`：
  ```js
  initOther(t){ … this.zbStrengLvMap.clear();
    t.zbStrengLvs.forEach(e => this.zbStrengLvMap.set(e.weidu, e.lvs)) }
  getEquipStrengthLv(t, weidu=bodyEquip1){ const i=this.zbStrengLvMap.get(weidu);
    for (…) if (i[e].it1==t) return i[e].it2 }
  ```
  所以结构是 `[{weidu, lvs:[{it1:部位, it2:等级}]}]`，**`lvs` 数组必须存在**（`RedPointManager.checkStrengthen` 直接取 `.length`）。

## 配置表（`server/data/config/`）

| 表 | 用途 |
|---|---|
| `StrenExpendLvData.txt` | 消耗：`index Lv weiDu part0..part15 gold needLv verNum type`，`partN` 形如 `I0020004;1` |
| `StrenLvData.txt` | 数值：`index Lv weiDu part0..part15 …`，`partN` 形如 `2;2`（`属性id;值`，可逗号分隔多段） |
| `StrenTaoZhuangData.txt` | 套装加成（未接） |

**同一个 `(Lv, weiDu)` 有两行，靠 `verNum` 区分**：`verNum=0` 是正常线（`needLv 1..61`、
材料 `I0020004 黑铁残片`、`gold 5..`），`verNum=1` 那套 `needLv 1001..1021`（玩家永远够不到）。
第一版用 `(weiDu, Lv)` 当主键，后一行把前一行覆盖掉，结果每次强化都回「需要等级 1001」。

`Lv 600` 是满级哨兵（表里 601 行 = 0..600）。

## 服务端实现

- `server/src/strengthen.ts`（新）：`loadStren()` 建 `Map<`${ver}:${weidu}:${lv}`, StrenCost>`，
  `costOf(weidu, lv, ver=0)` 取消耗行，`attrsOfStren(weidu, lv, part)` 取数值行。
- `server/src/store.ts`：`PlayerRecord.strengLvs?: Record<string, number>`，key 为 `` `${weidu}:${part}` ``。
- `server/src/index.ts`
  - `strengthLvOf(p, weidu, part)`；`countItem()/consumeItems()` 通用扣物（跨背包维度累加）。
  - `pushExtend()` 里 `zbStrengLvs` 从「7 个空 `lvs`」换成 7 个 weidu × 16 个部位的真实等级；
    `zbStrengSuits` 同步给 `[{it1:weidu, it2:0}]`。
  - handler `53`：查当前等级 → `costOf` 取下一级消耗 → 校验 `needLv` / 绑金（`MONEY_B=10002` → `p.money`）/
    材料 → 扣除 → `strengLvs` +1 → `world.save()` → 回 `S2C_11`（属性）+ `S2C_10`（背包）+ `S2C_53`。
    失败走 `S2C_20 ErrorMsg`，**注意 `param` 是 `repeated string`**，必须传数组。

## 实测

假客户端（`tools/probe-stren.mjs`）：

```
node tools/probe-shop.mjs S2_I0020004 1        # 商店买 20 个黑铁残片（10004 金条支付）
node tools/probe-stren.mjs 2 0 3
<- S2C_53 uuid=50 code=0 {"weidu":2,"buwei":0,"lv":1}
<- S2C_53 uuid=51 code=0 {"weidu":2,"buwei":0,"lv":2}
<- S2C_53 uuid=52 code=0 {"weidu":2,"buwei":0,"lv":3}
```

真机（角色 `定心丸千雁` lv40）：

```
<- C2S_53 StrengthReq uuid=149 bytes=4 {"weidu":2,"buwei":1}
-> S2C_53 StrengthResp code=0 uuid=149 bytes=6
05:40:22 [#3] STREN 2:1 0 -> 1 cost=5money + I0020004x1
```

- 面板路径：底部 `角色`(255,1520) → 二级页签 `强化` **(370,1435)** → 「强化」按钮 **(320,1310)**。
- 面板显示的是真实配置：`攻击强度 3→4`、`法术强度 3→4`（`StrenLvData` 的 part 值）、
  材料 `17/1`、绑金 `5`；点完装备格出现 `+1` 角标。
- 存档：`strengLvs {"2:0":3,"2:1":1}`、`money 99180`、`I0020004 剩 16`。

## 已知小问题
- 点完强化后，面板的「全身强化 +0 (0/16)」与「材料 17/1」两个数字不刷新（客户端只
  `setEquipStrengthLv` 更新等级，材料计数要等下一次 `S2C_10` 或重开面板），属客户端行为，不影响数据。
- 强化带来的属性还没叠加进 `attrsOf`（只做了等级与消耗闭环），下一步可把
  `StrenLvData` 的 part 值合并到 `S2C_11` 的 attrs 里。
- 套装加成（`StrenTaoZhuangData`）与「自动强化」循环（客户端连续发 53，已天然支持）未单独验证。

## 8. 强化加成接入属性（已有）

- `StrenLvData` 的 `partN` 是 **`攻击强度;法术强度`**（例如 lv5 的 part0 = `5;5`），不是属性 id 对。取值等于该部位的强化等级，所以单件 `+5` 就是攻强 +5、法强 +5。
- **`StrenLvData` 同样有两套行**：`verNum=0`（正常线）与 `verNum=1`（needLv 1001+ 的高阶线，数值更高）。第一版没过滤 `verNum`，`+3` 的装备算成了 `+6`。
- `strengthen.ts` 提供：
  - `strenPairOf(weidu, lv, part)` → `{atk, mag}`
  - `strenBonus(levels)` → 汇总 `weidu 2/3` 两套装备栏 16 个部位的加成
- `progress.ts` 的 `attrsOf(r, { stren })` 追加 `net_attackStren(16)` / `net_magicStren(17)`；`index.ts` 五处发 `S2C_11`/`S2C_3` 属性都带上 `stren: strenBonus(p.strengLvs)`。
- 伤害结算（`server/src/index.ts` handler 111）从写死的 `hurt = 10` 改成：
  ```ts
  const atk = statsOf(p2.lv).attack + strenBonus(p2.strengLvs).atk;
  const hurt = Math.max(1, atk - 0);
  ```
  （怪物表暂无防御列，先只减 0。）
- 验证：`world.json` 里 `strengLvs {"2:0":5,"2:1":1}` 时，`S2C_11` 属性带 `{16:"6",17:"6"}`；`tools/probe-damage.mjs` 打疲倦鼠人（30 血）一发 `hurt 133`、`death 1`，同帧掉落 `I0050001`。
- 面板侧：强化页显示的是**该部位**的强化值（`攻击强度 5→6` 对应 part0 的 lv5→lv6），「全身强化 +0 (0/16)」读的是套装等级 `zbStrengSuits`，与部位等级无关。
