#!/bin/bash
# 一键拉起本机全部服务：Gitea / 状态服务 / nginx / MC 服务端
S=/home/user/srv

check() { (echo > /dev/tcp/127.0.0.1/$1) 2>/dev/null && echo "OK" || echo "DOWN"; }

pgrep -f "$S/bin/gitea web" >/dev/null || { nohup $S/bin/gitea -c $S/gitea/custom/conf/app.ini web >>$S/logs/gitea.log 2>&1 & }
pgrep -f "$S/bin/status.py" >/dev/null || { nohup python3 $S/bin/status.py >>$S/logs/status.log 2>&1 & }
pgrep -f "hub.conf" >/dev/null || sudo -n nginx -c $S/nginx/hub.conf
pgrep -f "jdk21/bin/java" >/dev/null || { cd $S/mc-neo && nohup ./start.sh >>$S/logs/mc-run.log 2>&1 & }

sleep 4
echo "gitea:3000  $(check 3000)"
echo "status:9010 $(check 9010)"
echo "nginx:8088  $(check 8088)"
echo "mc:25565    $(check 25565)"
