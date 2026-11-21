# 安卓/Cocos 逆向参考工程清单（第 244 轮，含适用性判定）

> 用途：回答「这个项目要用哪些公开工程参考、哪些明确不用」，避免每次重新调研。
> 采集时间 2026-11-21；star 数为当日 GitHub API 查询值，会漂移，仅作热度指示。
> 判定原则：以**本项目实测形态**（Cocos Creator **3.8.4**、脚本**未加密**、SystemJS 打包、协议 protobuf、服务端自研 Node）为准，不是按「通用手游」选型。

## 一、一句话结论

GitHub 上**没有**「手游服务端复现」的公开方法论；Cocos 专用工程级资料**只有 cc-reverse 一支**（搜 `cocos creator decompile` 命中 0 个仓库）。对本项目真正有用的不是工具本体，而是 **cc-reverse 的格式文档 + 无 schema 协议解析思路**；其余清单类仓库只作索引。

## 二、直接对口：Cocos Creator

| 仓库 | 规模 | 许可证 | 最后更新 | 判定 | 理由 |
| --- | --- | --- | --- | --- | --- |
| [Crain99/cc-reverse](https://github.com/Crain99/cc-reverse) | 347★ | MIT | 2026-09-02 | **参考，不作为产线** | 支持 2.3.x/2.4.x/3.x；2.x 把 `project.js` 按 browserify 切片+AST 兜底拆 `.ts`、3.x 解 bundle/CCON、自动从 `main.js`/`application.js`/`settings.json` 取 XXTEA key。**本项目脚本未加密、且已用 30 行切分器完成无损切分（见 `verify-scripts.md`），无需它的解密与重打包链路**；其 `RECOVERY_REPORT` 的核对维度（模块数、资源还原率）值得抄 |
| [Crain99/cocos-reverse-engineering-skill](https://github.com/Crain99/cocos-reverse-engineering-skill) | 52★ | MIT | 2026-09 | **参考（文档价值 > 代码）** | 5 阶段 workflow + `references/cocos2x-format.md`、`cocos3x-format.md`、`jsc-decryption.md`、`asset-recovery-patterns.md`。**`cocos3x-format.md` 是本节唯一值得逐条读的格式说明** |
| [OEDx/cocos-jsc-endecryptor](https://github.com/OEDx/cocos-jsc-endecryptor) | 318★ | 未标 | 2021 后停更 | **不适用** | 只做 JSC XXTEA；本项目无 JSC |
| [AsenOsen/frida-cocos2d-decryptor](https://github.com/AsenOsen/frida-cocos2d-decryptor) / [apiter/frida-hook-cocoscreator-xxteakey](https://github.com/apiter/frida-hook-cocoscreator-xxteakey) | 18★ / 4★ | — | 老 | **不适用** | 运行时抓 key；本项目无加密、无 key |

## 三、通用安卓逆向（手册型，非游戏专用）

| 仓库 | 规模 | 许可证 | 判定 | 理由 |
| --- | --- | --- | --- | --- |
| [OWASP/mastg](https://github.com/OWASP/mastg) | 13,365★ | CC-BY-SA-4.0 | **规范参考** | Android 静态/动态/网络/存储 test case 与工具矩阵，写「我们怎么验」时可直接引 |
| [ZJ595/AndroidReverse](https://github.com/ZJ595/AndroidReverse) | 2,341★ | 无 | **不适用（对个人有用）** | 《安卓逆向这档事》26 课：APK 结构→smali→Xposed→Frida→抓包→Unidbg；本项目不碰 smali/native 层 |
| [Jadis0x/il2cpp-reverse-engineering-guide](https://github.com/Jadis0x/il2cpp-reverse-engineering-guide) | 313★ | MIT | **不适用** | Unity IL2CPP 内部结构；本项目是 Cocos |
| [sayic/game-apk-reverse-engineering](https://github.com/sayic/game-apk-reverse-engineering) | 16★ | **无 license** | **只读方法，不摘文本** | 12 工作流（extract/container/art/code/config/download/mapping/import/repair/query/check/context），技术识别里明确列 "Cocos scripts"；其**流程纪律**（版本对齐、哈希、失败分级、任务记录）与本文档体系同构，值得对齐；但无 license，禁止复制其文本进仓库 |
| [r0ysue/AndroidFridaBeginnersBook](https://github.com/r0ysue/AndroidFridaBeginnersBook) / [hookmaster/frida-all-in-one](https://github.com/hookmaster/frida-all-in-one) | 516★ / 3,151★ | — | **备用** | 只有需要动态 hook 时才翻；all-in-one 2019 后停更 |
| [PenguinAndy/il2Fusion](https://github.com/PenguinAndy/il2Fusion) | 91★ | MIT | **备用（重资产）** | LSPosed 模块，支持 Cocos2d-x Lua 的 Label/RichText 捕获与 Lua chunk 替换；需 Root+Magisk+LSPosed，本项目 Cocos 3.8 + JS，不匹配 |

## 四、索引类（找工具用，不进方案）

[user1342/Awesome-Android-Reverse-Engineering](https://github.com/user1342/Awesome-Android-Reverse-Engineering) 2,794★ MIT · [alphaSeclab/awesome-reverse-engineering](https://github.com/alphaSeclab/awesome-reverse-engineering) 5,223★（2021 停更）· [gmh5225/awesome-game-security](https://github.com/gmh5225/awesome-game-security) 3,784★ MIT · [WuFengXue/android-reverse](https://github.com/WuFengXue/android-reverse) 2,038★ · [JSREI/awesome-protobuf-reverse-engineering](https://github.com/JSREI/awesome-protobuf-reverse-engineering) 107★ MIT

工具本体（按需，不入依赖）：jadx 51,923★、Apktool 27,317★、APKLab 4,075★、apk-mitm 5,148★、Androguard 6,448★；Unity 向：Il2CppDumper 9,687★、AssetRipper 8,968★、frida-il2cpp-bridge 1,781★（**均不适用本项目**）。

## 五、协议语义推断（本项目缺口所在）

| 仓库 | 规模 | 许可证 | 判定 |
| --- | --- | --- | --- |
| [mildsunrise/protobuf-inspector](https://github.com/mildsunrise/protobuf-inspector) | 1,131★ | ISC | **思路采纳**：无 `.proto` 时按 wire type 反推字段号/类型。本项目已落地等价实现（`docs/refs/verify-proto.md`），无需引入其代码 |
| [marin-m/pbtk](https://github.com/marin-m/pbtk) | 1,700★ | GPL-3.0 | **不引入**：GPL 传染，且其能力被上面的自研 wire 解析器覆盖 |

## 六、同构案例（服务端复现）

| 仓库 | 规模 | 判定 |
| --- | --- | --- |
| [CuteTenshii/paradise-bay-server](https://github.com/CuteTenshii/paradise-bay-server) | 7★ | **仅作精神参照**：从客户端里找服务器地址数组 → 重实现协议 → 真机跑通。无文档，无方法论，与本项目 `PlatformManager` 的 `ip` 补丁思路一致 |

## 七、明确不用（避免重复调研）

1. **JSC/XXTEA 解密**：两次实测确认 `assets/assets/script/index.js` 是明文 `System.register`，无加密。
2. **Unity IL2CPP 全链路**（Il2CppDumper/AssetRipper/frida-il2cpp-bridge）：引擎不匹配。
3. **smali/native 层逆向**：服务端复现不需要改 APK 逻辑，只需协议与配置；唯一动过的 APK 是 9 处 JS 补丁（见 `re-baseline.md`）。
4. **反作弊对抗类仓库**（[1llu50ry/Decompile](https://github.com/1llu50ry/Decompile)、[gepthecoder/game-hacking](https://github.com/gepthecoder/game-hacking)）：与「单机本地服」目标无关，且有合规风险。

## 八、许可证纪律（写进流程）

- MIT / ISC / Apache-2.0：可引用结论、可抄脚本片段，保留版权声明。
- **CC-BY-SA-4.0**（OWASP/mastg）：引用需署名 + 相同方式共享，只引结论不抄正文。
- **GPL-3.0**（pbtk）：不引入、不链接、不改写分发。
- **无 license**（sayic、ZJ595 等）：默认「保留所有权利」，只读方法、不复制文本、不复制代码。
- 本项目自研脚本（切分器、wire 解析器）一律自写，避免许可污染。

## 九、诚实边界

- star 数与最后更新是 2026-11-21 快照；cc-reverse 处于活跃期（2026-09 仍在推），后续能力可能变化。
- 「Cocos 专用资料只有 cc-reverse 一支」是基于 GitHub 搜索（`cocos creator decompile`=0、`"cocos creator" 逆向`=4）的判断，不排除私有仓库/博客存在更好资料。
- 本文档**没有**逐仓库 clone 验证其声明的能力（除 cc-reverse 的 README/references 目录结构），能力描述来自 README 自述。
