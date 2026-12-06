#!/usr/bin/env bash
# P2P 组网（Tailscale）：不需要公网 IP，也不需要开放端口。
# 装上后你的手机、电脑和这台服务器自动组成一个加密私网，
# 在外网也能直接访问 http://<服务器名>/ 和 <服务器名>:25565。
#
# 用法：sudo bash setup-p2p.sh
# 卸载：sudo tailscale down && sudo apt remove tailscale

set -euo pipefail

log() { printf '\033[1;36m[P2P]\033[0m %s\n' "$*"; }

[ "$(id -u)" -eq 0 ] || { echo "请用 sudo 运行"; exit 1; }

if ! command -v tailscale >/dev/null 2>&1; then
  log "安装 Tailscale"
  curl -fsSL https://tailscale.com/install.sh | sh
fi

log "启动并申请加入你的 tailnet"
log "下面会打印一个登录链接，用浏览器打开并按提示确认即可（一次）"
tailscale up --ssh --accept-routes

log "本机 Tailscale 地址："
tailscale ip -4

cat <<'EOF'

------------------------------------------------------------
接下来在你自己要访问的设备上装 Tailscale 客户端（手机/电脑），
登录同一个账号，就能看到这台机器：

  网页      http://<上面显示的 IP>/
  Git       http://<IP>/git/
  Scratch   http://<IP>/scratch/
  MC 联机   <IP>:25565

Tailscale 是点对点加密组网，打洞直连，打不通时走中继，
属于自用私网，不是跨境代理。
------------------------------------------------------------
EOF
