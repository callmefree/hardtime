# Hardtime v0.1.0 内测发布说明

发布日期：2026-12-03
基线：da6ad87（R322）之后的 r323 发布分支
形态：免 root 自包含 APK + fn36 单机 Docker 服务端（离线 cdnroot）

## 1. 产物

| 产物 | 路径 | 说明 |
| --- | --- | --- |
| APK | build/release/hardtime-v0.1-lan.apk | 150,210,066 B；md5 以同名 .json 为准；v1/v2/v3 签名 |
| 服务端镜像 | hardtime-server:v0.1 | node:24-bookworm-slim，Node 直跑 TS |
| 编排 | docker/docker-compose.yml | server + backup sidecar |
| 离线 CDN | /vol2/hardtime-v01/cdnroot | 1499 文件 / 77.3MB，remote_res 1494 / 69.4MB |

APK 内含 1.0.486 热更整树（assets/update_res/，2055 文件），不依赖 jsb.sqlite /
HDSDK.SpCache.xml，不需要 root、不需要 adb push。

## 2. 安装（MuMu / 真机）

    adb uninstall com.yxmxt.hardtime.tt
    adb install -r build/release/hardtime-v0.1-lan.apk
    adb shell am start -n com.yxmxt.hardtime.tt/com.hd.gamesdk.common.utils_ui.activity.SplashActivity

1. 首次启动手点一次原生隐私弹窗「同意并进入」（无 root 无法预置）。
2. v0.1 内测采用发号制：accId=v01 与 1 级角色由服务端预置（tools/release/seed-account.mjs），
   客户端自动填号、自动登录、自动进首个角色（Patch I/J/K）；本轮未验收客户端创角 UI。
3. 主线剧情默认跳过（NEW_ROLE_SKIP_PLOT=1，plotDone=2），直接进 m1001 森林小教堂。

## 3. 服务端部署

    tools/release/deploy-fn36.sh

数据根 /vol2/hardtime-v01/{data,backups,cdnroot}；9100 同时承载 WS 与
/remote_data、/remote_res。compose 默认：
ALLOW_GM=0、GM_ACCS 空、ALLOW_ACC 空、NEW_ROLE_SKIP_PLOT=1、
NEW_ROLE_STARTER_KIT=1、NEWBIE_SHIELD=1、TRAFFIC_LOG=off、RES_PROXY_NO_UPSTREAM=1。

## 4. 已验证

- 免 root 安装、隐私手点、自动登录、m1001 渲染、击杀掉落（I0110507/I0110606）。
- 装备：新手礼包装备包可见；C2S_52 穿戴后角色持剑+盾、装备槽 Lv1 两件，重登持久化。
- 离线 CDN：命中 200，缺失 404（不回源）；config.ver=94730。
- 最终代码门禁：189/189 ACCEPTANCE_ALL_GREEN + 官服回放 4/4 + S2 专项 17/17
  （日志 /workspace/.tmp/acc-v01r-051336/accept、/workspace/.tmp/release-v01/replay-final）。

## 5. 已知问题

1. 自动战斗长时间 AFK 仍可能被 1 级怪磨死；需手动移动/喝药。是否默认关自动战斗待定。
2. 登录/复活弹「元旦限时礼包」「冒险指南」遮挡操作，建议后续服务端关闭。
3. 无 root 时隐私弹窗必须手点一次。
4. accId 仍是客户端明文、无签名；ALLOW_ACC 是 v0.1 的实际门禁，公网发布前需加票据/签名。
5. 新手礼包当前在装备背包(4)，需要玩家在角色面板点穿；点穿后模型/装备槽正常（已实测）。
6. 创角 UI 已实测可创建角色（v09 人类 Lv1，进入 m1001）；但 starter kit 的训练用剑/小盾牌
   仅战士/圣骑士可用，其他职业新号初始无装备（需掉落/商店），选择职业时需注意。

## 6. 回滚

    cd /vol2/hardtime-v01/src && docker compose -f docker/docker-compose.yml down
存档备份在 /vol2/hardtime-v01/backups/world-*.json；APK 回退需保留上一版产物。
