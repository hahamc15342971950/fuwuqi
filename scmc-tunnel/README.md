# SCMC 隧道 · Cloudflare Worker + Electron 客户端（WS→TCP）+ 入口桥（TCP→WS）

把本机 Minecraft 的 `25565` 通过 Cloudflare Worker 的 WebSocket 中继给公网玩家。
**Electron 客户端负责把 Worker 的 WebSocket 帧还原成对本机 `127.0.0.1:25565` 的 TCP 连接（WS→TCP）**；
公网机器上的入口桥负责把玩家的 TCP 连接转成 WebSocket（TCP→WS）。

```
玩家 ──TCP──▶ 入口桥 bridge.js:25665 ──WSS──▶ Worker /player ──▶ TunnelRoom（Durable Object）
                                                                        │ WSS
                                                                        ▼
本机 MC 127.0.0.1:25565 ◀──TCP── Electron 客户端（/tunnel，WS→TCP）◀──┘
```

- Worker 源码：`../worker/scmc-worker.js`（与存档、公告功能在同一个 Worker 里，需要绑定 Durable Object `TUNNEL` → `TunnelRoom`）
- 入口桥：`bridge/bridge.js`（默认监听 TCP `25665`）
- 旧版独立中继 `server/server.js`（TCP 7000 + AES-256-CTR + 玩家 25665）仍保留在 `server/`，新部署建议直接用 Worker 模式。

## 身份证

Electron 客户端首次启动生成 **10 位随机密钥**，存本地（`userData/identity.json`），界面上显示，可复制、可重建。

- 这串就是这台机器在 SCMC 上的身份
- Worker 的 `TunnelRoom` 收到后与连接绑定；同一身份证重连会顶掉旧连接，不同身份证抢同一个人口会被拒绝（WebSocket close 码 `4003`）
- Worker 环境变量 `TUNNEL_ALLOWED_KEYS` 留空表示接受任何格式合法的身份证；填上逗号分隔白名单就只认列出的

## 协议

1. **WSS**：客户端连接 `wss://<worker>/tunnel?key=<10位身份证>`，入口桥连接 `wss://<worker>/entry?token=<令牌>` 与 `/player?token=<令牌>`。
2. WSS 已由 TLS 加密，不再套 AES-256-CTR；控制消息是 JSON 文本帧，数据是二进制帧。
3. 数据帧格式与旧版一致：

```
type(1) | channel(4 BE) | len(4 BE) | payload
type: 1 OPEN / 2 OPENED / 3 DATA / 4 CLOSE / 5 PING / 6 PONG
```

4. 控制消息：
   - Worker → 客户端：`{"type":"welcome","entryPort":25665,"entry":"你的入口地址:25665"}`
   - Worker → 客户端：`{"type":"entry","address":"..."}`（入口桥上线/更新地址时）
   - 入口桥 → Worker：`{"type":"entry","address":"你的公网IP或域名:25665","port":25665}`

一条 WSS 连接上用 `channel` 复用所有玩家；客户端只主动出站，**不需要在 Minecraft 服务器所在机器上开任何公网端口**。

## 1. 更新 Worker（一次性）

按 [`../worker/README.md`](../worker/README.md) 部署新 `scmc-worker.js`，并在 Worker 设置里添加：
- Durable Object 绑定：变量名 `TUNNEL`，类名 `TunnelRoom`
- 可选 Secret `TUNNEL_ENTRY_TOKEN`（入口桥共享令牌，推荐设置）
- 可选变量 `TUNNEL_ENTRY_PORT`（默认 `25665`）

部署后在浏览器打开 `https://<worker>/tunnel/status` 应看到 `{"ok":true,"online":false,...}`。

## 2. 启动 Electron 客户端（WS→TCP，本机 MC 所在电脑）

```bash
cd scmc-tunnel/app
npm install            # 国内建议：ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
npm start              # 开发运行
npm run dist:linux     # 打 AppImage + deb
```

Windows 包在 GitHub Actions 的 `windows-latest` 上打（Linux 上打 Windows 安装包需要 wine）：

```bash
gh workflow run tunnel-build.yml
```

界面里填：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| SCMC Worker 地址 | `scmc-data.83166954.workers.dev` | 你的 Worker 域名，可带 `wss://` |
| 端口 | `443` | Worker 是 `wss://`，保持 443；本地测试可填 `ws://127.0.0.1:8787` 地址后端口忽略 |
| 本机 MC 端口 | `25565` | Worker 发来 OPEN 后，客户端连接 `127.0.0.1:<这个端口>` 并把数据转回隧道 |

点「开始上传」后状态变成在线，界面会显示入口桥上报的「公网入口地址」，复制给玩家即可。
客户端收到 WebSocket 的 `OPEN/DATA/CLOSE` 帧后，会在本机建立/写入/关闭对应的 TCP 连接——这就是 **WS→TCP** 功能。

### 界面

- **身份证**：10 位大写，可复制；重新生成会换身份
- **连接**：SCMC Worker 地址、端口、本机 MC 端口
- **状态**：在线玩家、公网入口、上行/下行字节
- **日志**：连接 Worker、隧道建立、入口桥更新、通道建立、断开与错误
- 断线后 5 秒自动重连；身份证被占用（4003）或被白名单拒绝（4002）不会无限重试

## 3. 启动入口桥（TCP→WS，有公网 IP / 端口转发的机器）

入口桥可以跑在云主机、FRP 穿透机器或任何玩家能连到的机器上。Node 22+ 无需装依赖；Node 18/20 先在 `bridge/` 目录 `npm install`。

```bash
cd scmc-tunnel/bridge
node bridge.js
```

配置在 `bridge/config.json`（也可用环境变量覆盖）：

| 字段 | 环境变量 | 默认 | 说明 |
| --- | --- | --- | --- |
| `worker` | `SCMC_WORKER` | `wss://scmc-data.83166954.workers.dev` | Worker 地址 |
| `token` | `SCMC_ENTRY_TOKEN` | 空 | 与 Worker 的 `TUNNEL_ENTRY_TOKEN` 一致；Worker 没设就留空 |
| `listenHost` | `SCMC_LISTEN_HOST` | `0.0.0.0` | TCP 监听地址 |
| `entryPort` | `SCMC_ENTRY_PORT` | `25665` | 玩家 TCP 入口端口 |
| `publicAddress` | `SCMC_PUBLIC_ENTRY` | `主机名:25665` | 显示给客户端复制给玩家的公网地址，例如 `1.2.3.4:25665` 或 `mc.example.com:25665` |

记得在防火墙/安全组放行 TCP `25665`。入口桥会：
1. 启动 TCP 监听；
2. 连接 `wss://<worker>/entry` 上报 `publicAddress`；
3. 每个玩家 TCP 连入时开一条 `wss://<worker>/player`，把 TCP 字节作为二进制消息发给 Worker，把 Worker 返回的二进制消息写回 TCP。

## 本地联调

旧版独立中继的端到端测试见 `test/e2e.js`（需要先启动 `server/server.js`）。
Worker 模式已用本地 WebSocket 房间模拟 Durable Object 跑通：`Tunnel` → 房间 → `bridge.js` → 假 MC，玩家 TCP 数据与上游回包双向一致。

## 安全说明

- Worker 模式整条链路使用 TLS（WSS）；`/entry` 与 `/player` 建议设置 `TUNNEL_ENTRY_TOKEN`
- 入口端口本身是裸 TCP，和直连 MC 服的暴露程度相当，靠 `online-mode` 或白名单控人
- 身份证只是"这台机器叫什么"，不是密码；Worker 只校验格式和是否被其他身份证占用，可用 `TUNNEL_ALLOWED_KEYS` 加白名单
- Worker / Durable Object 能看到中继的 Minecraft 流量（它必须转发这些数据）

## 为什么用 Worker

Cloudflare Worker 不能监听 TCP 端口，所以玩家侧保留一个 30 行的入口桥把 TCP 包成 WebSocket；中继本身交给 Workers + Durable Object，不再需要单独维护 serverSCMC 进程，存档、公告、隧道共用一个 Worker。

---

本项目页面、脚本与文档由**豆包（AI）**编写，署名 **hahamc（lsy）**。