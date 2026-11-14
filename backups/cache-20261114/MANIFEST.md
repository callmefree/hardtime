# 缓存备份 2026-11-14 18:47 (before official update)

设备: MuMu 192.168.1.221 | 包: com.yxmxt.hardtime.tt | 已安装: 本地补丁版

## 内容
- gamecaches: 47.0 MB (gamecaches)
- shared_prefs: 2.1 MB (shared_prefs)
- ext-files: 0.5 MB (ext-files)
- temp: 0.1 MB (temp)

## gamecaches 文件分布
- .jpg: 191
- .png: 144
- .ver: 143
- .json: 61
- .atlas: 59
- .mp3: 10
- .bin: 4

## 最大的 5 个
- gamecaches/17946180363926.bin (1.93 MB)
- gamecaches/17946365724893.mp3 (1.38 MB)
- gamecaches/17946192488351.mp3 (1.35 MB)
- gamecaches/179461928431631.mp3 (0.87 MB)
- gamecaches/17946339504062.mp3 (0.47 MB)

## 关键文件 sha256
- cddb2d63b2acae542f3528224a42effb8ee1401dbf58e87c7216fe4731c412c5  gamecaches/17946180363926.bin
- 835e1c9a8273b9e49da95e8067b705392078e13ab5b79e7d903e3dd673d47fb9  gamecaches/179461928428430.bin
- 0fa2354c8fd24369cab1ab3a462a31b3c22ff444de9d1c0aa6a750bb53d51bbf  gamecaches/17946339503891.bin
- 3086ae54beb1c9e67363c996750f64a2ff9de775d948070f31617919f6b09f4d  gamecaches/17946365724632.bin

## 判定
- 无 .js/.zip/.bundle → 缓存里**没有**热更脚本，JS 全在 APK 内
- 含 jpg/png/atlas/mp3 → 这是 remote_res 运行资源缓存
- 两个 .bin 就是 config.bin / config1.bin（2 021 609 B 那个与 CDN 上一致）
