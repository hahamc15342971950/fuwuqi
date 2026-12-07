# 1.21.1-NeoForge 整合包 · 服务端说明

作者：hahamc（lsy）　加载器：NeoForge 21.1.250　MC 1.21.1

## 目录

```
server/
├── mods/                      77 个模组（已按服务端情况整理）
├── kubejs/                    创造水晶合成链
└── install-neoforge-server.sh 一键部署
```

## 已做的整理

| 文件 | 处理 | 原因 |
| --- | --- | --- |
| `create_ltab-4.1.0.jar` | 删除 | 与 4.1.1 同 modId 重复，服务端会报冲突 |
| `sodium-neoforge-0.8.12` | **保留**（服务端版） | 崩溃点不在模组本体，而在它注册的 `GraphicsBootstrapper`：FML 在读取 mods.toml **之前**就用 ServiceLoader 执行它，专用服务端没有 LWJGL 于是 `NoClassDefFoundError: org/lwjgl/Version`。用 `patch-sodium.py` 只删这一个服务文件并加 `side = "CLIENT"`，渲染相关的类与内嵌 jar 全部保留，服务端可正常加载 |
| `vista-1.21.1-5.5.6` | 打补丁保留 | 与 Sable 的 `TrackedEntityMixin` 抢同一个注入点，服务端 `Done` 后 1 秒 FATAL 关服。只移除它自己的 `ChunkMapTrackedEntityMixin` 一条，方块与其余功能照常 |
| `createrailwaysnavigator-0.10.1-beta` | **保留**（已补前置） | 原来缺 DragonLib 会直接崩，现已补 `dragonlib-3.1.0-beta.2`，服务端正常加载并注册 S2C 网络包 |
| `dragonlib-3.1.0-beta.2` | **新增** | Create Railways Navigator 的必需前置；自带 `forgeconfigapiport` |
| `aeronautics_flashback-1.0.2` | **保留**（服务端版） | Flashback 本体只有 Fabric 版，NeoForge 侧要靠 Sinytra Connector，服务端不装。这份把 `flashback` 依赖降为 optional，插件加载但录屏功能休眠；客户端用原版 jar 照常工作 |
| `cc-tweaked-*1.122.0.jar.disabled` | 未包含 | 本身就是禁用状态，保留 1.120.2 |

其余依赖（flywheel、ponder、simulated、aeronautics、sablecompanion、create_factory_abstractions）都已在对应模组的 `META-INF/jarjar/` 里内置，无需单独放。

**Sable 保持原版，一个字节没动。** 冲突是从 Vista 一侧解除的，因为 Sable 是整个整合包的地基（载具、物理、传动全靠它）。

**Sodium 也在服里。** 它没了会连带 Create、Create Submarine、Sable 的渲染接口声明落空，所以不是"能删就删"的东西。服务端只需要摘掉它的窗口预检查这一步，`mods/` 里这份就是处理过的；客户端继续用整合包里的原版 jar 即可，两边互不影响。

`smsn`（Save My Shit Network）也在服务端保留，它拦住模组的联网检查，避免国内网络下启动卡住或被网络问题拖崩。

## KubeJS 内容

`startup_scripts/creative_crystal.js` 注册 9 个物品：`创造水晶` 与 `创造水晶（1重）`～`（8重）`。

`server_scripts/creative_crystal_recipes.js` 定义合成链：

1. 9 个紫颂果 → 1 个创造水晶
2. 9 个 N 重 → 1 个 N+1 重（N = 1…8）
3. 9 个八重 → 1 个创造马达 `create:creative_motor`

合计 9^9 = 387,420,489 个紫颂果换一个创造马达。

## 客户端要装吗

要。玩家的客户端也得有这 73 个模组和同一份 `kubejs`，否则会因注册表不一致被踢。最省事的做法是直接把你原来的 `1.21.1-NeoForge` 整合包发给朋友，服务端只改这三处（见上表）。
