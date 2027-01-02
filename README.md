# SCMC Hub · 一体化服务器

一台机器跑齐四件事：**Git 代码托管**、**Minecraft NeoForge 服务端**、**Scratch 创作台**、**个人主页**，外加一个网页小游戏合集和一个实时状态接口。

网页部分托管在 GitHub Pages，push 即自动发布，零成本；需要常驻的 Minecraft 和私有 Git 放在自己的机器上。本项目页面、脚本与文档由**豆包（AI）**编写，署名 **hahamc（lsy）**。

## 现在有什么

线上地址：<https://hahamc15342971950.github.io/fuwuqi/>

| 路径 | 内容 | 说明 |
| --- | --- | --- |
| `/` | 主页 | 服务状态卡片 + 全部入口 |
| `/scratch/` | Scratch 创作台 | 自托管 TurboWarp，支持 3D / Box2D 扩展 |
| `/pack.html` | 下载页 | 整合包：当前稳定版 105 模组 `483 MB`（自带 HMCL 3.18.SNAPSHOT）、旧版稳定版 98 模组 `462 MB`（自带 HMCL 3.18.SNAPSHOT，原测试版因重大问题下架）；下载页可单独下载 HMCL 3.18.SNAPSHOT 启动器全套文件与源码仓库，另提供 DeskPilot 1.1.9 Windows / Linux 安装包 |
| [稳定版整合包](https://github.com/hahamc15342971950/fuwuqi/releases/tag/modpack-stable) | 1.21.1 NeoForge 客户端整合包 | 105 个模组，`483 MB`，最新验证通过的稳定版，新增 Create: Waterparked 及前置、Aero Arsenal、Brass Cortex，推荐日常使用 |
| [旧版稳定版整合包](https://github.com/hahamc15342971950/fuwuqi/releases/tag/modpack-stable-old) | 1.21.1 NeoForge 客户端整合包 | 98 个模组，`462 MB`，上一版稳定版，下载页旧版区留作回滚 |
| [HMCL 插件版源码](https://github.com/hahamc15342971950/HMCL-plugin-edition) | 启动器源码仓库 | HMCL 3.18.SNAPSHOT 插件化改造版源码，支持自动选择下载源、CurseForge MCIM 镜像、Gitee 模组源与自动 Gradle 编译，GPL-3.0-or-later，公开可读 |
| `/mcjs/` | MCJS 离线版 | 浏览器里跑 Minecraft，R2 WASM-GC 单文件构建。**版权归 Enchantment-Niko，由 MCJS-R2 离线下载器生成，官网 https://mcjs-r2.pages.dev/**，本仓库只做转发托管，未改动其内容 |
| `/shawarma/` | 沙威玛小店 | 经营类网页小游戏 |
| `/qwop/` | QWOP 走路 | Q/W 大腿、O/P 小腿 |
| `/jipai/` | 豪大大鸡排 | 街边小吃经营，一律不切 |
| `/fei/` | 中国人能飞 | Canvas 街机，点击续力 |
| `/duck/` | 机器鸭步态实验室 | 六关节双足物理仿真，步态调参、外设与进化训练，支持 SCMC 账号最佳成绩同步 |
| `/api/status` | 状态接口 | 仅自建部署时可用：MC 列表 ping + 各服务健康 |

`mcjs / shawarma / qwop / jipai / fei` 这几个页面原本是带豆包埋点壳的应用，进仓库前统一做了清理：去掉 `base href`、slardar 与 collect.js 埋点、评论 iframe、`data-inspector-id`，只保留游戏本体，单文件即可离线运行。

整合包发布规则：以后每次更新会标明「测试版」或「稳定版」。测试版有重大问题会直接下架；下载页「旧版」区域只保留上一版稳定版供回滚。

## 两种部署方式

| 方式 | 花钱 | 适合 | 状态 |
| --- | --- | --- | --- |
| **A. 纯免费**：GitHub Pages | 0 元 | 主页、游戏、Scratch、文档，任何人可访问 | ✅ 已上线 |
| **B. 自建整机**：一台机器跑全部 | 电费 | Minecraft、私有 Git、状态接口 | ✅ 脚本已备 |

A 方案不需要任何服务器：`git push` 到 `main`，`.github/workflows/pages.yml` 会自动部署。B 方案解决 A 做不了的事——Minecraft 必须常驻进程，GitHub 跑不了。

## Cloudflare

仓库已备好 `site/_headers`（缓存策略）和 `.github/workflows/cloudflare-pages.yml`，但**尚未接入**：需要你自己登录 Cloudflare 建一次项目。

### 路线一：Cloudflare Pages（自带 CDN，不买域名也能用）

1. Cloudflare 控制台 → Workers & Pages → Create → Pages → 连接到 Git
2. 授权 GitHub，选 `hahamc15342971950/fuwuqi`
3. 构建命令**留空**，输出目录填 `site`
4. 保存后自动出站，地址形如 `scmc-hub.pages.dev`

也可以走 CLI：在仓库 Settings → Secrets 里加 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`，手动触发 `cloudflare-pages.yml` 一次。

### 路线二：自己的域名反代 GitHub Pages

1. 域名 NS 改到 Cloudflare
2. DNS 加 `CNAME` 指向 `hahamc15342971950.github.io`，**开启橙色小云代理**
3. 仓库 Settings → Pages → Custom domain 填域名，勾 Enforce HTTPS
4. Cloudflare → SSL/TLS 设 **Full**，开 Always Use HTTPS、Brotli

> 免费版 Cloudflare 在国内节点质量不稳定，实测不一定比直连 github.io 快。要稳定还是得自建机器 + 境内 CDN。

## 仓库结构

```
fuwuqi/
├── site/                       静态站（Pages 部署内容）
│   ├── index.html              主页
│   ├── pack.html               整合包下载页（稳定版 / 旧版稳定版）
│   ├── scratch/                TurboWarp 构建产物
│   ├── mcjs/  shawarma/  qwop/  jipai/  fei/  duck/
│   └── _headers                Cloudflare 缓存头
├── server/                     NeoForge 服务端（1.21.1）
│   ├── mods/                   84 个模组
│   ├── install-neoforge-server.sh
│   ├── patch-sodium.py         Sodium 服务端化补丁
│   └── MODLIST.md              模组处理记录
├── config/
│   ├── app.ini                 Gitea 配置
│   ├── server.properties       MC 服务端配置
│   ├── status.py               状态服务
│   └── nginx-hub.conf          统一入口（8088）
├── scripts/
│   ├── start-all.sh            一键拉起全部服务
│   ├── start-mc.sh
│   └── setup-p2p.sh            Tailscale 组网
├── install.sh                  Paper 版一键部署（旧方案，保留）
└── .github/workflows/          Pages 自动部署
```

## Minecraft 服务端（NeoForge 1.21.1）

加载器 **NeoForge 21.1.262**，MC **1.21.1**，**84 个模组**（不装 KubeJS，创造水晶相关内容由 Dragonforged 模组实现）。

```bash
cd server
bash install-neoforge-server.sh        # 默认装到 ~/mc-neoforge
cd ~/mc-neoforge && ./start.sh
```

脚本会下载 NeoForge 安装器、装服务端依赖、放入模组、生成 `eula.txt` 与 `server.properties`。

### 模组处理

完整记录见 `server/MODLIST.md`，要点：

| 文件 | 处理 | 原因 |
| --- | --- | --- |
| `sable-2.0.7` | **原版保留，一个字节没动** | 载具、物理、传动的底座（由 2.0.5 升级） |
| `vista-5.5.6` | 保留，去掉 `ChunkMapTrackedEntityMixin` | 与 Sable 抢同一注入点，服务端 `Done` 后 1 秒 FATAL |
| `sodium-0.8.15` | 保留，摘掉 `GraphicsBootstrapper` | 该 provider 在 mods.toml 被读取前由 ServiceLoader 执行，专用服务端无 LWJGL；新版要求 NeoForge 21.1.262，服务端已同步升级 |
| `create_ltab-4.1.0` | 删除 | 与 4.1.1 同 modId 重复 |
| `createrailwaysnavigator` | 保留，已补前置 | 原来缺 DragonLib 会崩，现已补 `dragonlib-3.1.0-beta.2` |
| `dragonlib-3.1.0-beta.2` | 新增 | Create Railways Navigator 的必需前置 |
| `dragonforged-0.3.1` | 更新 | 由 0.2.0 升级到 0.3.1，创造水晶内容改由该模组实现 |
| `immersive_aircraft-1.7.0` | 新增 | 整合包新增，服务端同步 |
| `aeronautics_flashback` / `smsn` | 删除 | 按要求客户端与服务端都不保留 |
| `VanillaBackport` / `Platform` / `WebDisplays` / `MCEF` / `Create Auto Track` / `TinyCreate`·`Tiny Gates`·`Tiny Pipes`·`Tiny Redstone` | 新增 | 整合包本次更新加入的内容模组，服务端同步 |
| `irisveil` / `xaerominimap` / `xaeroworldmap` | 仅客户端 | 纯客户端表现类模组，未装到服务端 |
| `kubejs-neoforge` / `kubejs-create` | 仅客户端 | 服务端不用 KubeJS，创造水晶相关内容已由 `dragonforged` 模组实现 |

**客户端与服务端的差别**：客户端稳定版 105 个模组（在 98 模组基础上新增 Create: Waterparked 及前置、Aero Arsenal、Brass Cortex），旧版稳定版 98 个模组；服务端当前配置仍按 84 个模组运行。客户端里的 `iris`、`sodium-extra`、`irisveil`、`veil`、`xaerominimap`、`xaeroworldmap` 六个纯客户端模组和 `kubejs-neoforge`、`kubejs-create` 两个 KubeJS 模组没装到服务端；服务端另多了 `immersive_portals` 及其 Sable bridge。服务端有两份处理版——`sodium` 摘掉了窗口预检查服务文件，`vista` 去掉了与 Sable 冲突的 mixin。

创造水晶相关内容（创造水晶与 1～8 重、合成链）已由 `dragonforged` 模组实现，服务端不再使用 KubeJS 脚本。

## 自建部署与运维

```bash
git clone https://github.com/hahamc15342971950/fuwuqi.git
cd fuwuqi
sudo bash install.sh                    # 装 Gitea / JDK / 状态服务 / nginx
# sudo bash install.sh --no-scratch     # 跳过 Scratch 编译，省 15 分钟与 2GB 磁盘
```

服务拉起与恢复：

```bash
bash scripts/start-all.sh               # Gitea 3000、状态 9010、nginx 8088、MC 25565
```

nginx 配置在 `config/nginx-hub.conf`，独立启动，不依赖 `/etc/nginx/sites-enabled`：

```bash
sudo nginx -c ~/srv/nginx/hub.conf
```

| 模块 | 端口 | 路径 |
| --- | --- | --- |
| 个人主页 / 游戏 | 8088 | `/` |
| Gitea | 3000，SSH 2222 | `/git/` |
| MC 服务端 | 25565 | — |
| 状态接口 | 9010 | `/api/status` |

## 外网访问

服务器在内网时外面进不来，**主方案是 P2P 组网**，不需要公网 IP：

```bash
sudo bash scripts/setup-p2p.sh
```

装 Tailscale 后加入自己的加密私网，终端会打印 `100.x.x.x` 地址；手机电脑登录同一账号后，任何网络下都能访问网页、Git、Scratch 与 MC（`100.x.x.x:25565`）。

只暴露网页可以用 Cloudflare Tunnel；朋友连 MC 可以用 playit.gg 或 frp。

关于「免费 VPN」：在中国大陆，未经批准自建或经营跨境代理属于非法国际联网，这条不做也不提供方法。上面都是自用组网或合规内网穿透，用途是访问自己的机器。

## 默认账号

- Gitea：`scmc` / `SCmc@2026`，**装完请立刻在 `/git/user/settings` 改密码**
- MC 默认 `online-mode=false`（方便离线客户端），正版服请改 `true` 并重启

## 常见问题

**Gitea 打开 404 / 静态资源丢失**：`/git/` 必须由 nginx 剥前缀反代，`ROOT_URL` 要写成 `http://你的域名/git/`。

**MC 启动报 PKIX / 证书错误**：走透明代理或自签 CA 会导致下载校验失败，`user_jvm_args.txt` 里已加 `-Djavax.net.ssl.trustStore=/etc/ssl/certs/java/cacerts`。

**Sodium 在服务端报 `NoClassDefFoundError: org/lwjgl/Version`**：用 `server/patch-sodium.py` 处理，不要整个删掉——`create_submarine` 把它写成 required，`sable` 有版本检查，少了会连锁失败。

**Scratch 编译 OOM**：内存小于 4GB 建议 `--no-scratch`，直接用 turbowarp.org。

**80 端口被占用**：本机 nginx 绑的是 8088，不与系统自带 nginx 抢 80。

## 账号与存档（GitHub 当后端）

账号不是存在浏览器里，而是存在一个独立的数据仓库：[hahamc15342971950/scmc-data](https://github.com/hahamc15342971950/scmc-data)

- 一个账号一个文件：`users/<账号>.json`，里面是盐、密码哈希（PBKDF2-SHA256，12 万次）和全部存档键值
- 每次同步就是一次 commit，文件历史就是版本历史，改坏了可以回滚
- 读：`api.github.com` → 仓库 Pages（`hahamc15342971950.github.io/scmc-data`）→ `raw.githubusercontent.com` → jsDelivr，四个通道依次回退，国内网络总有一个能过
- 写：GitHub Contents API，需要一个细粒度 Token（只授权 scmc-data 这个仓库的 Contents 读写），Token 只存在本机浏览器
- 登录后整站 localStorage 自动切到该账号命名空间（`scmc.acct.data.<账号>.`），各小游戏共用一套存档，换账号互不串档
- 改存档 4 秒后自动 commit 一次；换设备登录同一账号即拉到最新进度

### 用法

1. 打开 [新建细粒度 Token](https://github.com/settings/personal-access-tokens/new)，只选 `scmc-data` 仓库，权限 `Contents: Read and write`，生成后复制
2. 站点右上角「登录」→ 注册：账号名 + 密码 + Token，会创建 `users/<账号>.json`
3. 另一台设备：只填账号 + 密码即可登录（只读，能拉到最新存档）；要往回写再填 Token

## 账号存档写入中转（Cloudflare Worker）

浏览器里没有可写的 GitHub Token 时，可以用 Cloudflare Worker 接管写入：`worker/scmc-worker.js` 是单文件 Worker，Token 放在 Worker 环境变量 `GH_TOKEN`，站点在账号面板「写入通道」里填 Worker 地址即可。
部署步骤与自检见 [`worker/README.md`](worker/README.md)。
