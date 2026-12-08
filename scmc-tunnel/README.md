# SCMC 隧道 · serverSCMC + Electron 客户端

把本机 Minecraft 的 `25565` 加密上传到一台能对外提供入口的机器，由 **serverSCMC** 中继给公网玩家。

```
玩家  ──TCP──▶  serverSCMC:25665  ──加密隧道──▶  Electron 客户端  ──▶  127.0.0.1:25565
                （中继 + 解密）      （身份证认证）      （Win / Linux）
```

> **GitHub Pages 不能当中继。** 它只能托管静态网页，不能跑常驻进程、不能监听端口、也不支持 TCP。
> 站点 `https://hahamc15342971950.github.io/fuwuqi/` 是这个体系的门面（`/tunnel/` 页面），真正的中继必须跑在一台机器上。

## 身份证

客户端首次启动生成 **10 位随机密钥**，存本地（`userData/identity.json`），界面上显示，可复制、可重建。

- 这串就是这台机器在 SCMC 上的身份
- serverSCMC 收到后与连接绑定；同一身份证重连会顶掉旧连接，不同身份证抢同一个人口会被拒绝（`status=3`）
- 服务端 `allowedKeys` 留空表示接受任何格式合法的身份证；填上白名单就只认列出的

## 协议

握手是明文（只传身份证和随机数），之后全部加密：

```
C→S   "SCMC1" + key(10)
S→C   status(1) + entryPort(2) + serverNonce(16)     status: 0 ok / 1 格式错 / 2 已在线 / 3 入口被占
C→S   clientNonce(16)
```

加密：`AES-256-CTR`，收/发两个方向密钥独立，由 `SHA256("SCMC|" + key + 双方随机数)` 派生。

帧格式：

```
type(1) | channel(4) | len(4) | payload
type: 1 OPEN / 2 OPENED / 3 DATA / 4 CLOSE / 5 PING / 6 PONG
```

一条 TCP 连接上用 `channel` 复用所有玩家，客户端只主动出站，所以不需要在路由器上开端口。

## 部署 serverSCMC

需要一台**能被客户端连到**的机器（有公网 IP 最省事）。Node 18+。

```bash
cd scmc-tunnel/server
node server.js
```

配置在 `config.json`：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `tunnelPort` | 7000 | 客户端注册口 |
| `entryPort` | 25665 | 玩家入口，对外暴露这个端口 |
| `localTarget` | 25565 | 告诉客户端去连哪个本机端口 |
| `allowedKeys` | `[]` | 身份证白名单，空则全收 |
| `statusPort` | 9100 | 状态接口 `127.0.0.1:9100/` |

systemd：

```bash
sudo cp scmc-server.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now scmc-server
```

入口端口如果和本机已有的 MC 冲突（比如中继机自己也开服），把 `entryPort` 改成 `25665` 或别的空闲口。

## 客户端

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

产物在 Actions 的 artifact 里，也可以在仓库 Releases 里下载。

## 界面

- **身份证**：10 位大写，可复制；重新生成会换身份
- **连接**：填 serverSCMC 地址与端口、本机 MC 端口
- **状态**：在线玩家、公网入口、上行/下行字节
- **日志**：连接、通道建立、断开与错误

## 安全说明

- 隧道内是加密的，但入口端口本身是裸 TCP，和直连 MC 服的暴露程度相当，靠 `online-mode` 或白名单控人
- 身份证会在握手时明文传输。它只是"这台机器叫什么"，不是密码；真正的数据密钥是双方随机数派生的，每次连接都不同
- 服务端只能看到解密后的 Minecraft 流量（它必须中继这些数据），不要用它传输 MC 之外的东西

## 为什么不用 frp

frp 需要额外的配置文件和进程管理，而这个体系只需要「身份证 + 一个入口端口」。自研协议把认证、中继、加密、状态四件事收在一条链路上，客户端一个界面就能管完。
