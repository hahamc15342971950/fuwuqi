# SCMC 存档写入中转 + 隧道中继（Cloudflare Worker）

账号存档的读走公开页面（`hahamc15342971950.github.io/scmc-data/users/账号.json`），
写入原本需要浏览器自带一个有 `Contents` 写权限的 GitHub Token。
这个 Cloudflare Worker 把写入接管下来：Token 只放在 Worker 的环境变量里，浏览器只把存档 POST 给 Worker。

```
浏览器 ──POST {user, doc}──▶ Worker（持有 GH_TOKEN）──PUT──▶ GitHub scmc-data/users/<账号>.json
```

同时它也是 SCMC 隧道的 WebSocket 中继（Durable Object `TunnelRoom`）：

```
玩家 TCP ─▶ bridge:25665 ─WSS─▶ Worker /player ─▶ TunnelRoom ─WSS─▶ Electron 客户端 /tunnel ─TCP─▶ 127.0.0.1:25565
```

## 部署（免费版够用）

### 方式 A：Wrangler（推荐，自动带 Durable Object 绑定与迁移）

```bash
cd worker
npx wrangler login
npx wrangler deploy
npx wrangler secret put GH_TOKEN        # 对 scmc-data 有 Contents 读写权限的 GitHub Token
# 可选：
# npx wrangler secret put TUNNEL_ENTRY_TOKEN   # 入口桥 /entry /player 的共享令牌
```

本目录 `wrangler.toml` 已写好 `TUNNEL → TunnelRoom` 的 Durable Object 绑定和 `v1` 迁移。

### 方式 B：Cloudflare 面板手动部署

1. 打开 <https://dash.cloudflare.com/> 登录，左侧 **Workers & Pages** → 选中现有 Worker（`scmc-data`）→ **Edit code**。
2. 把编辑器里的代码全删掉，粘贴本目录 `scmc-worker.js` 的全部内容，先 **Deploy**。
3. 回 Worker 页面 → **Settings** → **Bindings** → **Add** → **Durable Object**：
   - **Variable name** 填 `TUNNEL`
   - 新建/选择一个 Durable Object 命名空间；若界面要求类名（Class name）填 `TunnelRoom`
   - 保存后点 **Deploy**（面板首次绑定会自动生成对应 migration）
4. **Settings** → **Variables and Secrets** → **Add**：
   - 选 **Secret**，名字 `GH_TOKEN`，值填一个对 `hahamc15342971950/scmc-data` 有 **Contents 读写** 权限的 GitHub Token
   - （可选）`TUNNEL_ENTRY_TOKEN`：入口桥和 Worker 共享的令牌，防止陌生人往 `/player` 灌连接
   - （可选）`TUNNEL_ENTRY_PORT`：展示给客户端的入口端口，默认 `25665`
   - （可选）`PUBLIC_ENTRY`：没有 bridge 控制连接时展示的公网入口，例如 `你的IP:25665`
   - （可选）`TUNNEL_ALLOWED_KEYS`：逗号分隔的身份证白名单，留空接受任何合法 10 位身份证
   - （可选）`ALLOWED_ORIGINS`，逗号分隔。默认已放行 `https://hahamc15342971950.github.io`、`http://127.0.0.1:8088`、`http://localhost:8088`
   - 改完点 **Deploy** 让变量生效

> 不绑定 `TUNNEL` 时，存档和开屏公告功能照常工作，但 `/tunnel`、`/entry`、`/player`、`/tunnel/status` 会返回 503。
> Durable Object 需要 Worker 的免费/付费计划支持；当前免费计划已包含 SQLite 版 Durable Object。

## 隧道接口

| 路径 | 谁连 | 作用 |
| --- | --- | --- |
| `GET /tunnel?key=10位身份证` | Electron 客户端 | WebSocket 注册为当前在线入口；同一身份证重连顶掉旧连接，不同身份证返回 close 4003 |
| `GET /entry?token=...` | 入口桥 `bridge.js` | 控制连接，上报公网入口地址，转发给客户端显示 |
| `GET /player?token=...` | 入口桥 `bridge.js` | 每个玩家一条 WebSocket，承载原始 MC 字节 |
| `GET /tunnel/status` | 任意浏览器 | 返回 `{ok,server,online,idKey,players,bytesIn,bytesOut,uptimeSec,entry,entryPort,...}` |

- 帧格式沿用 `type(1) | channel(4 BE) | len(4 BE) | payload`（`T.OPEN=1/OPENED=2/DATA=3/CLOSE=4/PING=5/PONG=6`）
- WSS 已由 TLS 加密，Worker 模式不再套 AES-256-CTR
- 全局只有一个 Durable Object 实例 `idFromName('scmc')`，内存态随连接存活；断线后客户端和入口桥都会每 5 秒自动重连

## 在站点里启用存档写入

1. 打开 <https://hahamc15342971950.github.io/fuwuqi/>，点右上角 **登录**。
2. 面板最下面 **写入通道（Worker 中转）**，粘贴 Worker 地址，点 **保存 Worker 地址**。
3. 之后登录、上传存档、注册新账号都走 Worker，浏览器里不需要再填 Token。
   该地址存在本机浏览器的 `localStorage["scmc.acct.worker"]`，换浏览器/设备要再填一次。

## 自检

- 浏览器打开 `https://<你的worker>/health`，应返回 `{"ok":true,"repo":"hahamc15342971950/scmc-data","hasToken":true,"tunnel":true}`。
- 打开 `https://<你的worker>/tunnel/status`，未启动客户端时应为 `{"ok":true,"online":false,...}`；启动 Electron 客户端后 `online` 变 `true`。
- 面板里显示「可读写（Worker 中转）」，点「上传到 GitHub」应提示已提交并出现新的 commit。
- 如果提示 `GitHub 403: Resource not accessible by personal access token`，说明 Worker 里的 `GH_TOKEN` 本身没有写权限，需要换一个能写 `scmc-data` 的 Token。

## 安全性说明

- Worker 在覆盖已有账号文件前会校验 `salt` 与 `hash` 是否与原文件一致，不一致返回 403，避免任意覆盖别人的存档。
- 存档接口只接受来自白名单 Origin（站点域名 / 本机 8088）的请求；`OPTIONS` 预检自动放行。
- 存档接口只有 `GET /health` 与 `POST /save`（外加 `/announce` 公告）。
- 隧道：建议设置 `TUNNEL_ENTRY_TOKEN`，否则知道 Worker 地址的人可以连 `/player`；`/tunnel` 的身份证认证规则与原 serverSCMC 相同（同身份证顶号、异身份证拒绝）。

## 开屏公告接口

- `GET /announce`：读取 scmc-data 仓库根目录 `announce.json` 并返回（带 CORS，`Cache-Control: no-store`）。
- 站点 `assets/announce.js` 打开时拉一次、之后每 60 秒拉一次；`active: false` 则不显示。
- 改公告只改 scmc-data 的 `announce.json`，commit 后最多 1 分钟生效。