# 1.21.1-NeoForge 整合包 · 服务端说明

作者：hahamc（lsy）　加载器：NeoForge 21.1.250　MC 1.21.1

## 目录

```
server/
├── mods/                      73 个模组（已按服务端情况整理）
├── kubejs/                    创造水晶合成链
└── install-neoforge-server.sh 一键部署
```

## 已做的整理

| 文件 | 处理 | 原因 |
| --- | --- | --- |
| `create_ltab-4.1.0.jar` | 删除 | 与 4.1.1 同 modId 重复，服务端会报冲突 |
| `aeronautics_flashback-1.0.2.jar` | 删除 | 必需前置 Flashback 缺失，客户端专用（录像回放） |
| `createrailwaysnavigator-*.jar` | 删除 | 必需前置 DragonLib 缺失，服务端会直接崩 |
| `cc-tweaked-*1.122.0.jar.disabled` | 未包含 | 本身就是禁用状态，保留 1.120.2 |

其余依赖（flywheel、ponder、simulated、aeronautics、sablecompanion、create_factory_abstractions）都已在对应模组的 `META-INF/jarjar/` 里内置，无需单独放。

## KubeJS 内容

`startup_scripts/creative_crystal.js` 注册 9 个物品：`创造水晶` 与 `创造水晶（1重）`～`（8重）`。

`server_scripts/creative_crystal_recipes.js` 定义合成链：

1. 9 个紫颂果 → 1 个创造水晶
2. 9 个 N 重 → 1 个 N+1 重（N = 1…8）
3. 9 个八重 → 1 个创造马达 `create:creative_motor`

合计 9^9 = 387,420,489 个紫颂果换一个创造马达。

## 客户端要装吗

要。玩家的客户端也得有这 73 个模组和同一份 `kubejs`，否则会因注册表不一致被踢。最省事的做法是直接把你原来的 `1.21.1-NeoForge` 整合包发给朋友，服务端只改这三处（见上表）。
