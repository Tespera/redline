#!/bin/bash
# 安装 Redline 本地助手：复制到 ~/.redline/host/，并在本机已装的 Chromium 系浏览器里注册。
# 用法：./install.sh            安装或更新（可重复运行）
#       ./install.sh --uninstall 取消注册（~/.redline/ 里的截图和历史轮次保留）
set -euo pipefail

NAME="com.redline.host"
REPO="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR="$HOME/.redline"
HOST_DIR="$HOME_DIR/host"
AS="$HOME/Library/Application Support"

# 浏览器的「用户数据目录」；Chromium 系浏览器在其下的 NativeMessagingHosts/ 里找本地助手。
# 只给已经装了的浏览器注册（数据目录存在）。
BROWSERS=(
  "Chrome|$AS/Google/Chrome"
  "Chrome Beta|$AS/Google/Chrome Beta"
  "Chrome Canary|$AS/Google/Chrome Canary"
  "Chromium|$AS/Chromium"
  "ego lite|$AS/Citro Labs/ego lite"
  "Edge|$AS/Microsoft Edge"
  "Brave|$AS/BraveSoftware/Brave-Browser"
)

if [[ "${1:-}" == "--uninstall" ]]; then
  for entry in "${BROWSERS[@]}"; do
    dir="${entry#*|}/NativeMessagingHosts"
    if [[ -f "$dir/$NAME.json" ]]; then rm "$dir/$NAME.json"; echo "已取消注册：${entry%%|*}"; fi
  done
  echo "截图和历史轮次仍在 ${HOME_DIR}，不需要时可整个删掉。"
  exit 0
fi

# 浏览器启动本地助手时环境变量很少，PATH 里可能没有 python3，所以把解释器的绝对路径写死进启动脚本。
PY="$(command -v python3 || true)"
if [[ -z "$PY" ]]; then echo "没有找到 python3，请先安装 Python 3.9 或更高版本" >&2; exit 1; fi
PY="$("$PY" -c 'import sys, os; print(os.path.realpath(sys.executable))')"
"$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' || { echo "需要 Python 3.9 或更高版本：$PY" >&2; exit 1; }

# 扩展 ID 由 manifest.json 里固定的 key 算出，换目录、换浏览器都不变。
EXT_ID="$("$PY" - "$REPO/extension/manifest.json" <<'EOF'
import base64, hashlib, json, sys
key = json.load(open(sys.argv[1]))["key"]
h = hashlib.sha256(base64.b64decode(key)).hexdigest()[:32]
print("".join(chr(ord("a") + int(c, 16)) for c in h))
EOF
)"

mkdir -p "$HOST_DIR" "$HOME_DIR/shots" "$HOME_DIR/rounds"
cp "$REPO/host/redline-host.py" "$HOST_DIR/redline-host.py"
cat > "$HOST_DIR/redline-host" <<EOF
#!/bin/sh
exec "$PY" -I "$HOST_DIR/redline-host.py" "\$@"
EOF
chmod +x "$HOST_DIR/redline-host"

registered=0
for entry in "${BROWSERS[@]}"; do
  label="${entry%%|*}"; data="${entry#*|}"
  [[ -d "$data" ]] || continue
  mkdir -p "$data/NativeMessagingHosts"
  cat > "$data/NativeMessagingHosts/$NAME.json" <<EOF
{
  "name": "$NAME",
  "description": "Redline 本地助手：把截图和修改意见存进 ~/.redline/",
  "path": "$HOST_DIR/redline-host",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/"]
}
EOF
  echo "已注册：$label"
  registered=$((registered + 1))
done

if [[ $registered -eq 0 ]]; then echo "没有找到 Chromium 系浏览器的数据目录，未注册任何浏览器" >&2; exit 1; fi
echo "本地助手已安装到 ${HOST_DIR}（扩展 ID ${EXT_ID}）。"
echo "已经打开的浏览器不用重启；在扩展管理页刷新一下 Redline 即可。"
