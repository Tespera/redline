#!/bin/bash
# 打包扩展：把 extension/ 的内容压成 dist/redline-extension-<版本>.zip（解压后直接是可「加载已解压的扩展程序」的目录内容）。
# 用法：bash scripts/package.sh <版本>      版本必须和 extension/manifest.json 里的一致，免得发出去的包版本号对不上
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:?用法：bash scripts/package.sh <版本>}"
MANIFEST_VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$REPO/extension/manifest.json")"
if [[ "$VERSION" != "$MANIFEST_VERSION" ]]; then
  echo "版本不一致：要打包 $VERSION，manifest.json 里是 $MANIFEST_VERSION" >&2
  exit 1
fi
mkdir -p "$REPO/dist"
OUT="$REPO/dist/redline-extension-$VERSION.zip"
rm -f "$OUT"
(cd "$REPO/extension" && zip -qr -X "$OUT" . -x '.*' -x '*/.*' -x '__pycache__/*')
echo "$OUT"
