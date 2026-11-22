# 逆向工程文档（refs/）

> 这一组文档记录「客户端产物 → 我们手里的源码/资源/协议」这条链路**怎么走通的、证据是什么、哪里还没走通**。
> 在此之前仓库只有结论（`docs/architecture-and-method.md` 写了拿到什么），没有过程；这批文档补的就是过程与可复现性。

## 文档索引

| 文档 | 回答什么问题 | 关键数字 |
| --- | --- | --- |
| [re-baseline.md](re-baseline.md) | 我们的输入到底是什么？版本怎么串起来的？改过客户端哪里？ | APK 64,514,990 B `sha256 033251f0…`；官方包 591 模块 → 本地 12 处补丁 → 热更 1.0.482 1423 模块 |
| [android-game-re-toolchain.md](android-game-re-toolchain.md) | 外部有哪些现成参考？哪些用、哪些明确不用？ | 20+ 仓库逐条判定；Cocos 专用工程资料仅 cc-reverse（MIT 347★） |
| [cocos38-build-format.md](cocos38-build-format.md) | Cocos 3.8.4 的产物长什么样？怎么自己解？ | bundle 三件套、PackedJson、packs/redirect、SystemJS 脚本形态、热更链路 |
| [verify-scripts.md](verify-scripts.md) | 我们切出来的 TS 和原始 bundle 一致吗？协议号变了多少？ | client-js **591/591**、client-hot **1423/1423**；字节和与 bundle 完全相等；协议号 666→2,428，**改号 0/删除 0/新增 1,762** |
| [asset-map.md](asset-map.md) | 资源有没有缺？热更换掉了什么？ | 9,204 行映射 / 7,609 uuid；deps 悬空 **0**；1,054 行 redirect 空壳全部归因；两包**零音频** |
| [verify-proto.md](verify-proto.md) | `proto/hot` 对真实帧够用吗？ | 3,310,651 帧、97.7% 解析通过、hot 单表会崩（msgId 4）、19 组改名 9 组同号异义、负 code 带体 9,327 帧 |
| [proto-disposition.md](proto-disposition.md) | §八四类协议硬伤最终怎么处置？ | 负码空帧化 F91–F98 已挖净；4/682 两形并存不重建、9 组异义 isHot 分支已适配不改表、404 零样本 deferred-external；产品代码零改动 |

## 一句话总览

- **脚本层**：无损。3.8.4 是明文 SystemJS，切分规则 `System.register("chunks:///_virtual/`，逐模块 sha256 与 bundle 字节和双证。
- **资源层**：闭合。APK 旧包 + 热更新包合起来没有孤儿 uuid；「无文件」全是跨 bundle `redirect` 空壳。
- **协议层**：**基本可用但有硬伤**——`proto/hot` 有 2 条消息形状不对（4/682）、9 组同号异义、1.577% 帧在该方向未声明。这些是下一轮改表的输入，不是「已还原」。
- **版本层**：APK 的 `versionName` 仍未取到（二进制 `AndroidManifest.xml` 未解），所以「APK = 旧版整包」是自洽推断。

## 复现环境

```bash
cd /workspace/hardtime
node -v          # v24.22.1（实测）
python3 -V       # 3.11.2（实测）
# 所有中间产物写在 /workspace/.tmp/hardtime-re/{p2,p3,p4}/，不落仓库、不进口 package.json
```

## 纪律

1. **不复制美术/音频资源**进仓库，只记录位置与哈希。
2. **不引第三方依赖**进 `package.json`；外部工具一律装在 `/workspace/.tmp`。
3. 结论必须带**复现命令**与**硬证据/推断分界**；推断项显式标注「未真机验证」「未追证」。
4. 许可证：MIT/ISC 可引；CC-BY-SA 只引结论；GPL-3.0 不引入；无 license 仓库只读方法、不复制文本（详见 `android-game-re-toolchain.md` §八）。
5. 敏感项（`assets/common.properties` 的 `game_secret`/`yinli_token` 等）**只记位置不复述值**。
