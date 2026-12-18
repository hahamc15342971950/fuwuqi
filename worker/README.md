# SCMC 存档写入中转（Cloudflare Worker）

账号存档的读走公开页面（`hahamc15342971950.github.io/scmc-data/users/账号.json`），
写入原本需要浏览器自带一个有 `Contents` 写权限的 GitHub Token。
这个 Cloudflare Worker 把写入接管下来：Token 只放在 Worker 的环境变量里，浏览器只把存档 POST 给 Worker。

```
浏览器 ──POST {user, doc}──▶ Worker（持有 GH_TOKEN）──PUT──▶ GitHub scmc-data/users/<账号>.json
```

## 部署（免费版够用，约 2 分钟）

1. 打开 <https://dash.cloudflare.com/> 登录，左侧 **Workers & Pages** → **Create** → **Create Worker**。
2. 名字随便填，比如 `scmc-save`，点 **Deploy**。
3. 点 **Edit code**，把编辑器里的模板全删掉，粘贴本目录 `scmc-worker.js` 的全部内容，再点 **Deploy**。
4. 回到 Worker 页面 → **Settings** → **Variables and Secrets** → **Add**：
   - 选 **Secret**，名字 `GH_TOKEN`，值填一个对 `hahamc15342971950/scmc-data` 有 **Contents 读写** 权限的 GitHub Token
   - （可选）变量 `ALLOWED_ORIGINS`，逗号分隔。默认已放行 `https://hahamc15342971950.github.io`、`http://127.0.0.1:8088`、`http://localhost:8088`
   - 改完点 **Deploy** 让变量生效
5. 记下 Worker 地址，形如 `https://scmc-save.你的名字.workers.dev`。

## 在站点里启用

1. 打开 <https://hahamc15342971950.github.io/fuwuqi/>，点右上角 **登录**。
2. 面板最下面 **写入通道（Worker 中转）**，粘贴 Worker 地址，点 **保存 Worker 地址**。
3. 之后登录、上传存档、注册新账号都走 Worker，浏览器里不需要再填 Token。
   该地址存在本机浏览器的 `localStorage["scmc.acct.worker"]`，换浏览器/设备要再填一次。

## 自检

- 浏览器打开 `https://<你的worker>/health`，应返回 `{"ok":true,"repo":"hahamc15342971950/scmc-data","hasToken":true}`。
- 面板里显示「可读写（Worker 中转）」，点「上传到 GitHub」应提示已提交并出现新的 commit。
- 如果提示 `GitHub 403: Resource not accessible by personal access token`，说明 Worker 里的 `GH_TOKEN` 本身没有写权限，需要换一个能写 `scmc-data` 的 Token。

## 安全性说明

- Worker 在覆盖已有账号文件前会校验 `salt` 与 `hash` 是否与原文件一致，不一致返回 403，避免任意覆盖别人的存档。
- 只接受来自白名单 Origin（站点域名 / 本机 8088）的请求；`OPTIONS` 预检自动放行。
- 接口只有 `GET /health` 与 `POST /save`，没有读取接口（读取继续走公开页面）。

## 开屏公告接口

- `GET /announce`：读取 scmc-data 仓库根目录 `announce.json` 并返回（带 CORS，`Cache-Control: no-store`）。
- 站点 `assets/announce.js` 打开时拉一次、之后每 60 秒拉一次；`active: false` 则不显示。
- 改公告只改 scmc-data 的 `announce.json`，commit 后最多 1 分钟生效。
