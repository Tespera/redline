#!/bin/bash
# 一条命令跑完整的端到端测试：起两个示例页（React 5199、静态稿 5198），跑 tests/e2e.py，结束后关掉示例页。
# 用法：bash tests/run-e2e.sh [产物目录]      发版前的检查也用它
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$(mktemp -d -t redline-e2e)}"
cd "$REPO"
for port in 5199 5198; do
  if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then echo "端口 $port 已被占用，先关掉占用它的进程" >&2; exit 1; fi
done
node_modules/.bin/vite tests/fixtures/react-app --port 5199 --strictPort >/dev/null 2>&1 &
REACT=$!
python3 -m http.server 5198 --bind 127.0.0.1 -d tests/fixtures/static >/dev/null 2>&1 &
STATIC=$!
trap 'kill $REACT $STATIC 2>/dev/null || true' EXIT
for _ in $(seq 1 100); do
  curl -sf -o /dev/null http://localhost:5199/ && curl -sf -o /dev/null http://127.0.0.1:5198/index.html && break
  sleep 0.2
done
python3 tests/e2e.py "$OUT"
