#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

echo "=================================================="
echo "  极简进销存 (Simple Inventory) - 启动脚本"
echo "=================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js 22.14+ LTS。"
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "[错误] 需要 Node.js 22.14+（当前 $(node -v)），以支持内置 node:sqlite。"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[1/3] 首次运行，正在安装依赖..."
  npm install
fi

if [ ! -f "client/dist/index.html" ] || [ ! -f "server/dist/app.mjs" ]; then
  echo "[2/3] 正在构建前端与服务端产物..."
  npm run build
fi

export PORT="${PORT:-3000}"
echo "[3/3] 服务启动中：http://localhost:${PORT}"

if command -v open >/dev/null 2>&1; then
  (sleep 1 && open "http://localhost:${PORT}") &
elif command -v xdg-open >/dev/null 2>&1; then
  (sleep 1 && xdg-open "http://localhost:${PORT}") &
fi

exec npm start
