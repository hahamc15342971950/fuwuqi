#!/usr/bin/env bash
# NeoForge 1.21.1 服务端一键部署（对应 1.21.1-NeoForge 整合包）
#
# 用法：
#   bash install-neoforge-server.sh              # 装到 ~/mc-neoforge
#   MC_DIR=/opt/mc bash install-neoforge-server.sh
#
# 需要 Java 21（脚本会自动检查），内存建议 >= 4GB。

set -euo pipefail

MC_DIR="${MC_DIR:-$HOME/mc-neoforge}"
MC_VER="1.21.1"
NF_VER="21.1.250"
INSTALLER_URL="https://maven.neoforged.net/releases/net/neoforged/neoforge/${NF_VER}/neoforge-${NF_VER}-installer.jar"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log() { printf '\033[1;36m[NeoForge]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m失败：%s\033[0m\n' "$*" >&2; exit 1; }

command -v java >/dev/null || die "没装 Java，先装 JDK 21"
JVER=$(java -version 2>&1 | head -1 | sed -E 's/.*"([0-9]+).*/\1/')
[ "${JVER:-0}" -ge 21 ] || die "Java 版本 $JVER 不够，NeoForge 1.21.1 需要 21"

mkdir -p "$MC_DIR"
cd "$MC_DIR"

# 1. 安装 NeoForge 服务端
if [ ! -f "libraries/net/neoforged/neoforge/${NF_VER}/unix_args.txt" ] && [ ! -f "run.sh" ]; then
  log "下载 NeoForge 安装器 ${NF_VER}"
  curl -fSL --retry 3 -o installer.jar "$INSTALLER_URL"
  log "安装服务端（会下载约 200MB 依赖）"
  java -jar installer.jar --installServer
  rm -f installer.jar installer.jar.log
fi

# 2. 放入模组与 KubeJS
log "复制模组（$(ls "$SCRIPT_DIR/mods" | wc -l) 个）"
mkdir -p mods
cp -f "$SCRIPT_DIR/mods/"*.jar mods/ 2>/dev/null || true

# 如果你把自己整合包里的原版 sodium 直接拷进来，先跑一次这个：
#   python3 "$SCRIPT_DIR/patch-sodium.py" mods/sodium-neoforge-*.jar mods/sodium-server.jar && \
#   mv -f mods/sodium-server.jar mods/sodium-neoforge-服务端.jar
# 说明见 MODLIST.md：只删窗口预检查，其余原样。

log "复制 KubeJS 脚本"
rm -rf kubejs
cp -r "$SCRIPT_DIR/kubejs" kubejs

# 3. 首次运行必需文件
[ -f eula.txt ] || cat > eula.txt <<'EOF'
# 运行即表示同意 https://aka.ms/MinecraftEULA
eula=true
EOF

[ -f server.properties ] || cat > server.properties <<'EOF'
server-port=25565
motd=\u00a76SCMC\u00a7f \u00a77| 1.21.1 NeoForge
max-players=20
online-mode=false
gamemode=survival
difficulty=normal
pvp=true
allow-flight=true
view-distance=8
simulation-distance=6
spawn-protection=0
enable-command-block=true
EOF

# 4. 启动脚本（Aikar 参数，4GB 机器按 3G 堆）
cat > start.sh <<'EOF'
#!/usr/bin/env bash
cd "$(dirname "$0")"
exec java -Xms1G -Xmx3G \
  -XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 \
  -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch \
  -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M \
  -XX:G1ReservePercent=20 -XX:InitiatingHeapOccupancyPercent=15 \
  -Dfile.encoding=UTF-8 \
  @libraries/net/neoforged/neoforge/21.1.250/unix_args.txt nogui
EOF
chmod +x start.sh

cat <<EOF

============================================================
 NeoForge 服务端就绪：$MC_DIR
 启动：cd "$MC_DIR" && ./start.sh
 模组：$(ls mods | wc -l) 个
 KubeJS：kubejs/server_scripts/creative_crystal_recipes.js
------------------------------------------------------------
 首次启动要生成世界，76 模组大概要 2-5 分钟，看到 "Done" 才算成功。
 内存不足就把 start.sh 里的 -Xmx3G 调小，但低于 2G 大概率起不来。
============================================================
EOF
