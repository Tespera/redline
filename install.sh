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

# 输出语言跟随系统首选语言（和扩展的「跟随系统」一致）：中文显示中文，其余显示英文。
# 终端的 LANG 常被设成 en_US，不能代表用户的语言，所以先看 macOS 的首选语言列表。
SYS_LANG="$(defaults read -g AppleLanguages 2>/dev/null | sed -n '2s/[^A-Za-z-]//gp' || true)"
[[ -n "$SYS_LANG" ]] || SYS_LANG="${LC_ALL:-${LANG:-}}"
say() { if [[ "$SYS_LANG" == zh* ]]; then echo "$1"; else echo "$2"; fi; }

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
    if [[ -f "$dir/$NAME.json" ]]; then rm "$dir/$NAME.json"; say "已取消注册：${entry%%|*}" "Unregistered: ${entry%%|*}"; fi
  done
  say "截图和历史轮次仍在 ${HOME_DIR}，不需要时可整个删掉。" "Screenshots and past rounds are still in ${HOME_DIR}; delete the folder if you no longer need them."
  exit 0
fi

# 浏览器启动本地助手时环境变量很少，PATH 里可能没有 python3，所以把解释器的绝对路径写死进启动脚本。
PY="$(command -v python3 || true)"
if [[ -z "$PY" ]]; then say "没有找到 python3，请先安装 Python 3.9 或更高版本" "python3 not found. Install Python 3.9 or later first." >&2; exit 1; fi
PY="$("$PY" -c 'import sys, os; print(os.path.realpath(sys.executable))')"
"$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' || { say "需要 Python 3.9 或更高版本：$PY" "Python 3.9 or later is required: $PY" >&2; exit 1; }

# 两个来源的 Redline 都要能连上本地助手：
# - 从 GitHub 下载、以「加载已解压的扩展」装的：ID 由 manifest.json 里固定的 key 算出，换目录、换浏览器都不变；
# - 从 Chrome 应用商店装的：ID 由商店分配，固定为下面这个。
STORE_ID="jhckmdhngcnndhnppleeeopfidepjgge"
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
  "description": "Redline local helper: saves screenshots and feedback to ~/.redline/",
  "path": "$HOST_DIR/redline-host",
  "type": "stdio",
  "allowed_origins": ["chrome-extension://$EXT_ID/", "chrome-extension://$STORE_ID/"]
}
EOF
  say "已注册：$label" "Registered: $label"
  registered=$((registered + 1))
done

if [[ $registered -eq 0 ]]; then say "没有找到 Chromium 系浏览器的数据目录，未注册任何浏览器" "No Chromium browser data folder found, so no browser was registered." >&2; exit 1; fi
say "本地助手已安装到 ${HOST_DIR}（扩展 ID ${EXT_ID}）。" "Local helper installed to ${HOST_DIR} (extension ID ${EXT_ID})."
say "已经打开的浏览器不用重启；在扩展管理页刷新一下 Redline 即可。" "No need to restart an open browser; just reload Redline on the extensions page."
