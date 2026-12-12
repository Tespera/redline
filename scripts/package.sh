#!/bin/bash
# 打包扩展：把 extension/ 的内容压成 dist/redline-extension-<版本>.zip（解压后直接是可「加载已解压的扩展程序」的目录内容）。
# 用法：bash scripts/package.sh <版本> [--store]      版本必须和 extension/manifest.json 里的一致，免得发出去的包版本号对不上
#   --store  打 Chrome 应用商店用的包 dist/redline-extension-<版本>-store.zip：去掉 manifest 里的 key。
#            key 只用来让「加载已解压的扩展」时 ID 固定；商店给扩展分配自己的 ID，包里带别人的 key 会被拒或被忽略。
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:?用法：bash scripts/package.sh <版本> [--store]}"
STORE="${2:-}"
MANIFEST_VERSION="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$REPO/extension/manifest.json")"
if [[ "$VERSION" != "$MANIFEST_VERSION" ]]; then
  echo "版本不一致：要打包 $VERSION，manifest.json 里是 $MANIFEST_VERSION" >&2
  exit 1
fi
mkdir -p "$REPO/dist"
SRC="$REPO/extension"
OUT="$REPO/dist/redline-extension-$VERSION.zip"
if [[ "$STORE" == "--store" ]]; then
  OUT="$REPO/dist/redline-extension-$VERSION-store.zip"
  TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
  cp -R "$SRC/." "$TMP/"
  python3 -c 'import json,sys; p=sys.argv[1]; m=json.load(open(p)); m.pop("key",None); json.dump(m,open(p,"w"),indent=2,ensure_ascii=False)' "$TMP/manifest.json"
  SRC="$TMP"
fi
rm -f "$OUT"
(cd "$SRC" && zip -qr -X "$OUT" . -x '.*' -x '*/.*' -x '__pycache__/*')
echo "$OUT"
