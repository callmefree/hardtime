# 脚本层对账：bundle 切分无损性与协议常量漂移（第 244 轮）

> 目的：证明服务端复现所依据的 `client-hot/` 就是热更 bundle 的**逐模块无损切分**（而不是抽样或改写），并量化「初始包 → 1.0.482」之间脚本层与协议常量的漂移。
> 方法：写一个 `System.register` 切分器，把 bundle 按模块边界切开，与落盘目录逐个做 sha256 比对；0 依赖、只读，脚本在 `/workspace/.tmp/hardtime-re/p2/audit.mjs`（临时产物，不入库）。

## 一、切分规则（3.8 的形态，与 2.x 不同）

Cocos Creator 3.8 的脚本 bundle 是 **SystemJS 格式**，不是 2.x 的 browserify：

```
System.register("chunks:///_virtual/<Module>.ts",["./dep1.ts",...],(function(t){...}))
System.register("chunks:///_virtual/<Module>.ts",...)   ← 下一行起为下一模块
```

- 每个模块**一行**（minified），以 `System.register("chunks:///_virtual/` 为唯一边界；
- 模块名即相对路径名（含 `.ts`/`.js` 后缀）；
- 模块体内 `cclegacy._RF.push({},"<uuid>","<Module>",void 0)` 给出 8 位压缩 uuid，可用于与资源层交叉核对；
- 切分器按边界切片后**不做任何重写**，因此「所有模块字节数之和 == bundle 文件大小」是可验证的无损判据。

## 二、无损性结论（硬证据）

| 对比 | bundle 模块数 | 目录文件数 | 逐字节相同 | 内容不同 | 命名差异 | 模块字节和 vs bundle 大小 |
| --- | --- | --- | --- | --- | --- | --- |
| 官方初始包 → `client-js/` | 591 | 591 | **590** | **0** | 1（`script` → `script.js`） | 3,346,243 == 3,346,243 ✅ |
| 热更 1.0.482 → `client-hot/` | 1423 | 1423 | **1421** | **0** | 2（见下） | 9,827,756 == 9,827,756 ✅ |

两处命名差异均为「文件名不能直接承载原字符」的落盘改写，不是内容差异：

1. bundle 内模块名 `script`（无后缀）→ 落盘 `script.js`；
2. bundle 内模块名 `DoubleEleven%E2%80%8CGiftDlg.ts`（含 URL 编码的零宽空格 `%E2%80%8C`）→ 落盘 `DoubleEleven_E2_80_8CGiftDlg.ts`。

**结论：`client-hot/` 与 `client-js/` 都是无损切分，可作为逆向结论的合法依据；不存在「抽样遗漏」或「手工改写」风险。** 之前文档里「1,418 个模块」的偏差纯粹来自「只数 `.ts` 后缀」，漏了 5 个 `.js`。

复现：
```bash
node /workspace/.tmp/hardtime-re/p2/audit.mjs input/script-index.js client-js
node /workspace/.tmp/hardtime-re/p2/audit.mjs backups/cache-20261114-after/update_res/assets/script/index.js client-hot
```
（脚本会打印 `matched/mismatched/missing/extra/totalModuleBytes` 并落 `<prefix>.csv`）

## 三、初始包 → 1.0.482 的模块漂移

`client-hot/_diff.json` 已记录，本轮独立复核一致：

| 项 | 数 | 说明 |
| --- | --- | --- |
| 基线模块 | 591 | `input/script-index.js` |
| 热更模块 | 1423 | 1.0.482 |
| 新增 | 858 | 全是新系统（`AprilFools*`、`ActivitySigned*`、各类 `*Dlg`） |
| 改写 | 458 | 同名但内容不同（协议层 `MessageProto.ts`、`NetClient.ts`、`Const.ts`、`ProtoUtil.ts` 均在列） |
| 未变 | 107 | |
| 删除 | **26** | 见下 |

删除的 26 个模块：

- **18 个引擎/第三方库**：`g.dc.*`（`g.dc.config`/`g.dc.data.*`/`g.dc.manager`/`g.dc.run.*`/`g.dc.tool`/`g.dc.type`/`g.dc.unit.*` 等）——属于某套骨骼/动画库，热更后不再单独成模块；
- **8 个业务模块**：`AreaSkillEff.ts`、`AuctionItemCell.ts`、`NoPlayDlg.ts`、`RealNameDlg.ts`、`RealNameTipsDlg.ts`、`SkillMapLineEffect.ts`、`baoKuDlg.ts`（以及 `g.dc.*` 之外的同类）。

**对服务端的直接影响**：这 8 个业务模块在 1.0.482 已不存在，若按「客户端有这个界面」推断服务端需要相应协议，会推出**已在热更中被删掉的需求**。判定某个 S2C 号有没有真实消费点时，只能以 `client-hot` 为准（这条与 F75「C 类判据」同源，本轮补上了数据依据）。

## 四、协议常量漂移（关键：无重编号）

从 `MessageProto.ts` 抽 `S2C_<n>=<n>]` / `C2S_<n>=<n>]` 形式的常量表：

| 项 | 初始包 | 1.0.482 |
| --- | --- | --- |
| 常量条目（S2C+C2S 合计） | 666 | **2,428** |
| 全仓模块里出现的 S2C id 去重数 | 379 | **1,329** |
| 全仓模块里出现的 C2S id 去重数 | 287 | **1,101** |
| 最大 id | — | 2,149 |

比对结果：**同名常量被改号的条目 = 0，被删除的条目 = 0，新增 1,762 条**。即协议号是**只增不改**的，服务端按 id 注册的 handler 不会因为热更而错位；新增的 1,762 条是 1.0.x 之后加的系统（对应仓库 `proto/hot/` 比 `proto/` 多出的 325 个 message）。

这条对 `docs/architecture-and-method.md` 的「双表 `proto/` 与 `proto/hot/`」口径是正面的：两张表不是「新旧两套互相冲突的协议」，而是**同一套 id 空间的两个时间切片**，`proto/` ⊂ `proto/hot/`。

复现：
```bash
python3 - <<'PY'
import re
def table(p):
    s=open(p,encoding='utf-8',errors='replace').read()
    return {m.group(1)+'_'+m.group(2):int(m.group(3)) for m in re.finditer(r'\b(S2C|C2S)_(\d+)=(\d+)\]',s)}
b=table('client-js/MessageProto.ts'); h=table('client-hot/MessageProto.ts')
print(len(b),len(h),'changed',sum(1 for k in b if k in h and b[k]!=h[k]),
      'removed',sum(1 for k in b if k not in h),'added',sum(1 for k in h if k not in b))
PY
```

## 五、可写进文档的三句话

1. `client-hot/` = 1.0.482 热更 bundle 的**逐模块无损切分**（1423/1421 字节相同、2 处仅文件名转义、模块字节和与 bundle 大小完全相等）。
2. `client-js/` = **初始包**（591 模块），不是当前客户端；其 26 个模块已在热更中被删除、458 个被改写，任何「以 client-js 为准」的需求推断都要回 `client-hot` 复核。
3. 协议号空间**只增不改**：1.0.482 相对初始包新增 1,762 条常量、改号 0 条，`proto/` 是 `proto/hot/` 的子集。

## 六、诚实边界

- 切分器按 `System.register("chunks:///_virtual/` 字面量切分；若未来某版 bundle 出现**非 `_virtual/`** 前缀的模块（例如业务方手写 `System.register("main")`），会漏切。本轮两份 bundle 均无此情况（591/591、1423/1423 全覆盖，字节和相等即是反证）。
- 「删除的 26 个模块」只做了**名字层面**的归类，未逐个追查其代码是否被合并进别的模块（例如 `g.dc.*` 可能被内联进引擎 `cocos-js/cc.js`）。若要断言「该功能彻底下线」，还需在 `client-hot` 里搜相关类名/uuid 是否仍存在——本轮未做。
- 协议常量比对只覆盖 `MessageProto.ts` 里的 `NAME=id]` 形态；若某版改用对象字面量或数组映射，会被漏计。实测两版均为该形态（666 / 2428 条可解析）。
