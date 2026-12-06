#!/usr/bin/env bash
# SCMC 一体化服务器 · 一键部署
# Git(Gitea) + Minecraft(Paper) + Scratch(TurboWarp) + 个人主页 + 状态接口
#
# 用法：
#   sudo bash install.sh                # 默认装到 /home/<你>/srv
#   SCMC_SRV=/opt/scmc sudo -E bash install.sh
#   sudo bash install.sh --no-scratch   # 跳过 Scratch 编译（省 15 分钟与 2GB 磁盘）
#
# 支持 x86_64 / aarch64（树莓派 4B 可跑，建议 4GB 内存机型，Scratch 编译另需 2GB 空闲磁盘）

set -euo pipefail

SRV="${SCMC_SRV:-/home/${SUDO_USER:-$(id -un)}/srv}"
RUN_USER="${SCMC_USER:-${SUDO_USER:-$(id -un)}}"
GITEA_VER="1.22.6"
PAPER_URL="https://fill-data.papermc.io/v1/objects/39bd8c00b9e18de91dcabd3cc3dcfa5328685a53b7187a2f63280c22e2d287b9/paper-1.21.1-133.jar"
ADMIN_USER="${SCMC_ADMIN:-scmc}"
ADMIN_PASS="${SCMC_PASS:-SCmc@2026}"
WITH_SCRATCH=1
WITH_P2P=0

for arg in "$@"; do
  [ "$arg" = "--no-scratch" ] && WITH_SCRATCH=0
  [ "$arg" = "--p2p" ] && WITH_P2P=1
done

log() { printf '\033[1;36m[SCMC]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[SCMC] 失败：%s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "请用 sudo 运行"

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64) JDK_ARCH=x64; GITEA_ARCH=amd64 ;;
  aarch64|arm64) JDK_ARCH=aarch64; GITEA_ARCH=arm64 ;;
  *) die "不支持的架构：$ARCH" ;;
esac

log "架构 $ARCH，安装目录 $SRV，运行用户 $RUN_USER"

# ---------- 0. 依赖 ----------
command -v curl >/dev/null || die "缺少 curl：apt install -y curl"
command -v git  >/dev/null || die "缺少 git：apt install -y git"
command -v python3 >/dev/null || die "缺少 python3：apt install -y python3"
command -v nginx >/dev/null || die "缺少 nginx：apt install -y nginx"

if [ "$WITH_SCRATCH" = 1 ]; then
  command -v node >/dev/null || die "缺少 node（>=18）：curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt install -y nodejs"
  NODE_MAJOR="$(node -v | tr -dc '0-9' | cut -c1-2)"
  [ "$NODE_MAJOR" -ge 18 ] || die "node 版本过低（当前 $(node -v)），需要 >= 18"
fi

# ---------- 1. 目录 ----------
mkdir -p "$SRV"/{bin,gitea/custom/conf,gitea/data,gitea/repos,mc,site,logs,scratch}
chown -R "$RUN_USER":"$RUN_USER" "$SRV"

# ---------- 2. JDK 21 ----------
if [ ! -x "$SRV/jdk21/bin/java" ]; then
  log "下载 JDK 21 ($JDK_ARCH)"
  curl -fsSL --retry 3 -o /tmp/jdk21.tar.gz \
    "https://api.adoptium.net/v3/binary/latest/21/ga/linux/${JDK_ARCH}/jdk/hotspot/normal/eclipse"
  tar xzf /tmp/jdk21.tar.gz -C "$SRV"
  JDK_DIR="$(find "$SRV" -maxdepth 1 -type d -name 'jdk-21*' | head -1)"
  mv "$JDK_DIR" "$SRV/jdk21"
  rm -f /tmp/jdk21.tar.gz
fi
"$SRV/jdk21/bin/java" -version

# ---------- 3. Gitea ----------
if [ ! -x "$SRV/bin/gitea" ]; then
  log "下载 Gitea $GITEA_VER ($GITEA_ARCH)"
  curl -fsSL --retry 3 -o "$SRV/bin/gitea" \
    "https://dl.gitea.com/gitea/${GITEA_VER}/gitea-${GITEA_VER}-linux-${GITEA_ARCH}"
  chmod +x "$SRV/bin/gitea"
fi

# ---------- 4. Paper ----------
if [ ! -f "$SRV/mc/paper.jar" ]; then
  log "下载 Paper 1.21.1"
  curl -fsSL --retry 3 -o "$SRV/mc/paper.jar" "$PAPER_URL"
fi

# ---------- 5. 配置文件 ----------
log "写入配置"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

sed "s|__SRV__|$SRV|g" "$SCRIPT_DIR/config/app.ini" > "$SRV/gitea/custom/conf/app.ini"
cp "$SCRIPT_DIR/config/server.properties" "$SRV/mc/server.properties"
cp "$SCRIPT_DIR/config/index.html" "$SRV/site/index.html"
cp "$SCRIPT_DIR/config/status.py" "$SRV/bin/status.py"
sed "s|__SRV__|$SRV|g" "$SCRIPT_DIR/scripts/start-mc.sh" > "$SRV/mc/start.sh"
chmod +x "$SRV/mc/start.sh" "$SRV/bin/status.py"

[ -f "$SRV/mc/eula.txt" ] || echo "eula=true" > "$SRV/mc/eula.txt"

chown -R "$RUN_USER":"$RUN_USER" "$SRV"

# ---------- 6. 状态服务端口 ----------
sed -i 's|("127.0.0.1", 8080)|("127.0.0.1", 9010)|' "$SRV/bin/status.py" 2>/dev/null || true

# ---------- 7. nginx ----------
log "配置 nginx 统一入口"
cat > /etc/nginx/sites-available/scmc-hub <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    root $SRV/site;
    index index.html;
    client_max_body_size 1024m;

    location /git/ {
        proxy_pass http://127.0.0.1:3000/;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 300s;
        proxy_buffering off;
    }

    location = /api/status {
        proxy_pass http://127.0.0.1:9010/status;
        proxy_set_header Host \$host;
        add_header Cache-Control "no-store";
    }

    location /scratch/ {
        alias $SRV/scratch/gui/build/;
        index index.html;
        try_files \$uri \$uri/ /scratch/index.html;
    }

    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
EOF
ln -sf /etc/nginx/sites-available/scmc-hub /etc/nginx/sites-enabled/scmc-hub
rm -f /etc/nginx/sites-enabled/default
nginx -t || die "nginx 配置校验失败"
systemctl reload nginx 2>/dev/null || nginx -s reload

# ---------- 8. systemd ----------
log "注册 systemd 服务"
for unit in scmc-gitea scmc-mc scmc-status; do
  sed -e "s|__SRV__|$SRV|g" -e "s|__USER__|$RUN_USER|g" \
    "$SCRIPT_DIR/systemd/$unit.service" > "/etc/systemd/system/$unit.service"
done
systemctl daemon-reload
systemctl enable --now scmc-gitea scmc-mc scmc-status

# ---------- 9. Gitea 管理员 ----------
sleep 20
if ! sudo -u "$RUN_USER" env GITEA_WORK_DIR="$SRV/gitea" "$SRV/bin/gitea" admin user list \
     --config "$SRV/gitea/custom/conf/app.ini" 2>/dev/null | grep -q "$ADMIN_USER"; then
  log "创建 Gitea 管理员 $ADMIN_USER"
  sudo -u "$RUN_USER" env GITEA_WORK_DIR="$SRV/gitea" "$SRV/bin/gitea" admin user create \
    --username "$ADMIN_USER" --password "$ADMIN_PASS" \
    --email "$ADMIN_USER@scmc.local" --admin --must-change-password=false \
    --config "$SRV/gitea/custom/conf/app.ini"
fi

# ---------- 10. Scratch ----------
if [ "$WITH_SCRATCH" = 1 ] && [ ! -f "$SRV/scratch/gui/build/index.html" ]; then
  log "编译 TurboWarp（首次约 10-15 分钟，可另开终端看 $SRV/logs/scratch-build.log）"
  sudo -u "$RUN_USER" bash -c "
    cd '$SRV/scratch'
    [ -d gui ] || git clone --depth 1 https://github.com/TurboWarp/scratch-gui.git gui
    cd gui
    export NODE_OPTIONS='--openssl-legacy-provider --max-old-space-size=2048'
    export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
    # 必须用官方源：镜像站的 uglify-es 包校验值不一致，会 EINTEGRITY
    npm ci --registry=https://registry.npmjs.org --no-audit --no-fund && npm run build
  " >> "$SRV/logs/scratch-build.log" 2>&1 || log "Scratch 编译失败，详见日志（不影响其他服务）"
fi

# ---------- 11. P2P 组网（可选） ----------
if [ "$WITH_P2P" = 1 ]; then
  log "安装 P2P 组网（Tailscale）"
  bash "$SCRIPT_DIR/scripts/setup-p2p.sh" || log "P2P 安装未完成，可稍后手动执行 scripts/setup-p2p.sh"
fi

# ---------- 12. 结果 ----------
IP="$(hostname -I | awk '{print $1}')"
cat <<EOF

============================================================
 部署完成
------------------------------------------------------------
 主页        http://${IP}/
 Git         http://${IP}/git/      账号 ${ADMIN_USER} / ${ADMIN_PASS}
 Scratch     http://${IP}/scratch/
 Minecraft   ${IP}:25565           版本 1.21.1 (Paper)
 状态接口    http://${IP}/api/status
 SSH(Git)    端口 2222
------------------------------------------------------------
 管理：systemctl status scmc-mc scmc-gitea scmc-status
 日志：journalctl -u scmc-mc -f   /   tail -f ${SRV}/logs/mc.out
============================================================
EOF
