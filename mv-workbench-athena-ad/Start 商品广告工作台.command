#!/bin/bash
PORT=${MV_WORKBENCH_PORT:-8642}
DIR="$(cd "$(dirname "$0")" && pwd)"
PYTHON=$(command -v python3.13 || command -v python3.12 || command -v python3)

PID=$(lsof -ti :$PORT 2>/dev/null)
if [ -n "$PID" ]; then
  kill -9 $PID 2>/dev/null
fi
pkill -f "$DIR/server.py" 2>/dev/null
sleep 0.5

$PYTHON -c "import flask, flask_cors, requests, PIL" 2>/dev/null || {
  echo "正在安装工作台依赖..."
  $PYTHON -m pip install -r "$DIR/requirements.txt"
}

cd "$DIR"
nohup $PYTHON server.py > "$DIR/server.log" 2>&1 &
sleep 2
open "http://127.0.0.1:$PORT/ad-workbench.html"
