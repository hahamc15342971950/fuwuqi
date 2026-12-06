# SCMC Hub · 一体化服务器

一台机器上跑齐四件事：**Git 代码托管**、**Minecraft 服务端**、**Scratch 创作环境**、**个人主页**，外加一个实时状态接口。统一由一个 nginx 入口对外，systemd 托管，开机自启。

支持 x86_64 与 arm64（树莓派 4B 4GB 可跑，Scratch 编译另需约 2GB 空闲磁盘）。

## 组成

| 模块 | 实现 | 端口 / 路径 |
| --- | --- | --- |
| 个人主页 | 静态页 + 实时状态卡片 | `/` |
| Git 托管 | Gitea 1.22.6 + SQLite | `/git/`，SSH `:2222` |
| Minecraft | Paper 1.21.1 + JDK 21 | `:25565`，RCON `:25575` |
| Scratch | 自托管 TurboWarp 编辑器 | `/scratch/` |
| 状态接口 | Python 最小服务（MC 列表 ping + 健康检查） | `/api/status` |

nginx 把 `/git/` 反代到 Gitea 的 3000 端口并剥掉路径前缀；`/scratch/` 直接指向 TurboWarp 的构建产物；`/api/status` 转给 9010 端口的状态服务。

## 一键部署

```bash
git clone https://github.com/hahamc15342971950/fuwuqi.git
cd fuwuqi
sudo bash install.sh
# 跳过 Scratch 编译（省 15 分钟、2GB 磁盘）：
# sudo bash install.sh --no-scratch
```

装完会打印访问地址。默认装在 `/home/<当前用户>/srv`，可用环境变量改：

```bash
SCMC_SRV=/opt/scmc SCMC_ADMIN=scmc SCMC_PASS='你的密码' sudo -E bash install.sh
```

首次执行要做的事：下载 JDK 21、Gitea、Paper（约 400MB），创建 Gitea 管理员，编译 TurboWarp（最慢的一步）。

## 默认账号

- Gitea：`scmc` / `SCmc@2026`，**装完请立刻在 `/git/user/settings` 改密码**
- RCON：`25575`，密码在 `mc/server.properties`
- MC 默认 `online-mode=false`（方便离线版客户端）。正版服请改成 `true` 并重启。

## 外网访问

服务器在内网时，外面进不来。三种做法，按需要选：

1. **自己远程访问**：Tailscale / ZeroTier 组私有网络，装完就相当于把服务器拉进你的虚拟内网，手机电脑都能连，走的是你自己的设备间加密隧道。
2. **只暴露网页**：Cloudflare Tunnel（`cloudflared tunnel --url http://localhost:80`），拿到一个 https 域名，适合主页和 Gitea。
3. **朋友连 MC**：playit.gg 或 frp 这类内网穿透，免费版够几个人的小服；延迟敏感的话让朋友用同一家加速器节点。

关于「免费 VPN」：在中国大陆，未经批准自建或经营跨境代理属于非法国际联网业务，这条不做，也不提供搭建方法。上面三种都是自用组网或合规的内网穿透，用途是访问你自己的机器，不是跨境代理。

「加速器」这块实际能做的优化：

- Paper 已经默认做了大部分性能优化，`view-distance`/`simulation-distance` 设成 6 是为了 4GB 内存机器留余量
- 玩家多时把 `-Xmx` 提到 2G 以上，或换 `purpur`/`folia`
- 联机卡顿多半是上行带宽和跨运营商，穿透节点选同城/同省效果最好

## 运维

```bash
systemctl status scmc-mc scmc-gitea scmc-status
journalctl -u scmc-mc -f          # MC 实时日志
tail -f srv/logs/mc.out
sudo systemctl restart scmc-mc    # 改完 server.properties 后重启生效
```

备份只需要三样：`gitea/data/`（数据库）、`gitea/repos/`（仓库本体）、`mc/world*/`（存档）。

```bash
tar czf scmc-backup-$(date +%F).tar.gz srv/gitea/data srv/gitea/repos srv/mc/world*
```

## 目录

```
srv/
├── bin/gitea             Gitea 可执行
├── bin/status.py         状态服务
├── jdk21/                JDK 21
├── gitea/                custom/conf/app.ini、data、repos
├── mc/                   paper.jar、server.properties、world/
├── scratch/gui/          TurboWarp 源码与 build/
├── site/index.html       主页
└── logs/                 各服务日志
```

## 常见问题

**Gitea 打开是 404 / 静态资源丢失**：`/git/` 必须由 nginx 反代并剥前缀，`ROOT_URL` 要和对外路径一致（`http://你的域名/git/`）。

**MC 启动报 PKIX / 证书错误**：机器上装了自签 CA 或走了透明代理，Paper 下载 Mojang 服务端时会校验失败。`mc/start.sh` 里已经加了 `-Djavax.net.ssl.trustStore=/etc/ssl/certs/java/cacerts`，若仍失败，把系统 CA 导入 JDK：`keytool -importcert -noprompt -alias ca -file /path/ca.crt -keystore jdk21/lib/security/cacerts -storepass changeit`。

**Scratch 编译 OOM**：`NODE_OPTIONS=--max-old-space-size=2048` 已是 4GB 机器的上限，内存更小的机器建议 `--no-scratch`，改用官方 turbowarp.org。

**端口冲突**：80 被占用时改 `/etc/nginx/sites-available/scmc-hub` 的 `listen`，25565 被占用改 `server.properties` 的 `server-port`。
