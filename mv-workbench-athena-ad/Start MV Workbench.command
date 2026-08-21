#!/bin/bash
PORT=${MV_WORKBENCH_PORT:-8642}
DIR="$(cd "$(dirname "$0")" && pwd)"
REAL_PERSON_PORT=${REAL_PERSON_WORKBENCH_PORT:-8652}
REAL_PERSON_DIR=${REAL_PERSON_WORKBENCH_DIR:-"$DIR/../ken/real-person-asset-workbench"}
if [ ! -f "$REAL_PERSON_DIR/server.py" ] && [ -f "$DIR/../real-person-asset-workbench/server.py" ]; then
  REAL_PERSON_DIR="$DIR/../real-person-asset-workbench"
fi

# 优先用新版 python3，fallback 到系统 python3
PYTHON=$(command -v python3.13 || command -v python3.12 || command -v python3)

# 清理旧 MV 进程：只按端口和当前目录进程清理，避免误杀真人参考库
PID=$(lsof -ti :$PORT 2>/dev/null)
if [ -n "$PID" ]; then
  kill -9 $PID 2>/dev/null
fi
pkill -f "$DIR/server.py" 2>/dev/null
sleep 0.5

# 检查依赖，缺什么装什么
$PYTHON -c "import flask, flask_cors, requests, urllib3" 2>/dev/null || {
  echo "正在安装依赖..."
  $PYTHON -m pip install flask flask-cors requests urllib3 2>&1 | tail -8
}

# 启动服务器
cd "$DIR"
nohup $PYTHON server.py > "$DIR/server.log" 2>&1 &

# 可选启动真人参考库：两个工作台分开服务，MV 右上角 tab 会跳到 8652
if [ -f "$REAL_PERSON_DIR/server.py" ]; then
  RP_PID=$(lsof -ti :$REAL_PERSON_PORT 2>/dev/null)
  if [ -n "$RP_PID" ]; then
    kill -9 $RP_PID 2>/dev/null
  fi
  cd "$REAL_PERSON_DIR"
  REAL_PERSON_WORKBENCH_PORT=$REAL_PERSON_PORT nohup $PYTHON server.py > "$REAL_PERSON_DIR/server.log" 2>&1 &
fi

sleep 2
open "http://127.0.0.1:$PORT/mv-workbench.html"

# 关闭终端窗口
osascript -e 'tell application "Terminal" to close (every window whose name contains "Start MV Workbench")' 2>/dev/null
