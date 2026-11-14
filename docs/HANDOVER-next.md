# 下一会话交接（2026-11-14 18:56）

## 开局第一句

> 继续 `/workspace/hardtime` 的《英雄冒险团》逆向，先读 `docs/HANDOVER-next.md`，按「下一步」第 1 项开始。

## 现状一句话

P0 完成、P1 完成（真机可玩 + 35 探针）、P2 进行中：客户端实际会发的 114 条 C2S 全实现，S2C 已下发 107/303。

## 本轮新发现（最重要，必读）

官方客户端热更包已拿到：`backups/cache-20261114-after/update_res/`

| | APK 内（旧逆向对象） | 热更包（新） |
|---|---|---|
| `assets/script/index.js` | 3.35 MB | **9.83 MB** |
| System.register 模块 | 591 | **1423** |
| reqProtoMap.set | 226 | 727 |
| respProtoMap.set | 303 | 1064 |

- `project.manifest`：`version 1.0.482`，`packageUrl https://bsy2.highgame.com.cn/azeroth/11091058/`
- 结构：`update_res/{application.js, assets/, src/, project.manifest}`，2020 文件 230 MB
- 补丁锚点仍在：`static initNative(){`、`_dealFunFunCallBack` 那处 dispatch、`remote_data/`、`remote_res/`
- **引导补丁锚点失效**：新代码是 `showGuideView("zhiyinfirstboss")` 字面量调用，补丁 6 需重写
- 两份备份：`backups/cache-20261114/`（旧，612 文件）、`backups/cache-20261114-after/`（新），各有 `MANIFEST.md` + `index.tsv` 可 diff

## 下一步（按价值排序）

1. `python3 tools/extract_modules.py` 改造或新增脚本，把 `update_res/assets/script/index.js` 拆成 `client-hot/`（1423 模块），与 `client-js/`（591）做模块级 diff
2. 从新包重抽 `reqProtoMap/respProtoMap`，与 `proto/msgmap.json`（226/303）比对，得出新增消息清单 → 这是 P2 的真实剩余面
3. 验证「热更补丁」路线：改 `update_res/assets/script/index.js` + 改 `project.manifest` 的 md5/size，看客户端是否加载（成功后开发循环从 2 分钟降到 ~10 秒）
4. 有了新 msgmap 后，继续补 S2C：多人世界 16/27/21/19、技能天赋 181/183/190–192

## 环境

- 仓库 `/workspace/hardtime`（vol2），git 已 83 提交；`backups/` 的资源 blob 走 .gitignore，只入库 MANIFEST/index
- 设备：MuMu 模拟器 `192.168.1.221:5555`，**现已装官方包**（我们的补丁包在同目录 `build/signed/`，重装用 `bash tools/build.sh install`）
- adb：`/home/dsh/.dsh/plugins/rea-bundle/vendor/platform-tools/adb`，`adb root` 可用（MuMu userdebug）
- 服务端：`bash tools/restart-server.sh <n>`（pidfile `/workspace/.tmp/server.pid`，日志 `/workspace/.tmp/server.log`）；宿主中继 `/tmp/relay9100.py`
- 回归：`bash tools/regress.sh`（35 探针，约 5 分钟）；覆盖度：`node tools/coverage.mjs`

## 纪律（踩过的坑）

1. **绝不裸 grep 压缩过的客户端源码**——`client-js/NetClient.ts` 一次就吃掉 20K 字符上下文；用 `grep -o` 或先 `grep -n` 定位再切小段
2. 文档里已写过的字段语义直接引用，不要重读源码验证
3. 改 `server/src/index.ts` 后必须 `node --check`
4. 注入客户端的调试代码用 `;` 分隔，禁用逗号连接（会 SyntaxError 黑屏）
5. 服务端重启会踢客户端；断线模态的确定按钮在 (464,922)
6. 看坐标一律截图实测，`read_image` 读 900×1600 PNG 常空白 → PIL 缩到 330×586 存 jpg 再读

## 关键文档索引

`docs/status.md`（能力矩阵+缺口）· `docs/p2-progress.md`（P2 总览）· `docs/protocol.md`（帧格式+隐性约定+三通道+buff）· `docs/p1-*.md`（登录/战斗/任务/道具）· `docs/p2-*.md`（各系统实现）· `docs/final-acceptance.md`（验收取证）
