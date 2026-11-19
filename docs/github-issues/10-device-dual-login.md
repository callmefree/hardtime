<!-- GitHub Issue 草稿（由 tools/roadmap.mjs 生成，勿手改）。
     标题：真机双开人工验收（HANDOVER §6 阻塞 3）
     建议标签：blocked, device, acceptance
-->

# 真机双开人工验收（HANDOVER §6 阻塞 3）

## 现状

- 热更补丁集已构建并部署 PASS，补丁已保留（见 `docs/hotpatch-deploy-m4.md` 与 `docs/evidence/hotpatch-m4-deploy-20261115/`）。
- 容器侧已就绪：9100 多人服 + relay、双角色预置。
- 停在这一步：需要**人工双开**两台设备/两个模拟器登录并核对联机可见性。

## 为什么 agent 做不了

按项目纪律，真机写入/冷启动属破坏性操作，需人工在场确认；且双开核对的是「两个真实客户端互相可见」这一现象，agent 侧没有第二台设备。

## 验收清单

1. 两台设备各登录一个号，同屏可见（S2C_16/19/21 广播生效）。
2. 一屏移动，另一屏看到位移（S2C_27 位置纠正）。
3. 组队/公会/聊天至少各验一条链路。
4. 断开一台，另一台看到离场（S2C_21 removeThings）。

## 关闭条件

四条全绿，并把结果补进当轮 `docs/final-acceptance.md` 小节。

