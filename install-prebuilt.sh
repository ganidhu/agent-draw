#!/bin/sh
set -eu
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
case "$(uname -s):$(uname -m)" in
  Darwin:arm64) platform=macos-arm64 ;;
  Linux:x86_64) platform=linux-x86_64 ;;
  *) echo "Unsupported platform." >&2; exit 1 ;;
esac
[ -f "$ROOT/PLATFORM" ] && [ "$(cat "$ROOT/PLATFORM")" = "$platform" ] || { echo "Wrong prebuilt package for $platform." >&2; exit 1; }
native=false
case "${1:-}" in "") ;; --native-only) native=true;; *) echo "Usage: ./install-prebuilt.sh [--native-only]" >&2; exit 2;; esac
[ "$#" -le 1 ] || exit 2
command -v node >/dev/null || { echo "Install Node.js 20+ first." >&2; exit 1; }
node -e 'if (+process.versions.node.split(".")[0] < 20) process.exit(1)' || { echo "Node.js 20+ required." >&2; exit 1; }
if [ "$native" = false ]; then command -v npm >/dev/null || { echo "Install npm or use --native-only." >&2; exit 1; }; fi
BIN="$HOME/.local/bin"
SHARE="$HOME/.local/share"
LINK="$SHARE/agent-draw"
[ ! -e "$LINK" ] || [ -L "$LINK" ] || { echo "Existing renderer is not a symlink: $LINK" >&2; exit 1; }
[ ! -d "$BIN/draw" ] || { echo "Existing draw path is a directory." >&2; exit 1; }
mkdir -p "$BIN" "$SHARE"
target="$(mktemp -d "$SHARE/agent-draw-prebuilt.XXXXXX")"
tempbin="$(mktemp "$BIN/.draw.XXXXXX")"
old_link=""
if [ -L "$LINK" ]; then old_link="$(readlink "$LINK")"; fi
switched=false
rollback() {
  if [ "$switched" = true ]; then
    if [ -n "$old_link" ]; then ln -sfn "$old_link" "$LINK"; else rm -f "$LINK"; fi
  fi
  rm -rf "$target"
  rm -f "$tempbin"
}
trap rollback EXIT HUP INT TERM
cp -R "$ROOT/renderer" "$ROOT/package.json" "$ROOT/package-lock.json" "$target/"
if [ "$native" = false ]; then (cd "$target" && PUPPETEER_SKIP_DOWNLOAD=true npm ci --no-audit --no-fund); fi
cp "$ROOT/draw" "$tempbin"
chmod 755 "$tempbin"
"$tempbin" guide >/dev/null
ln -sfn "$target/renderer" "$LINK"
switched=true
mv -f "$tempbin" "$BIN/draw"
trap - EXIT HUP INT TERM
echo "Installed $BIN/draw (no compilation)."
echo "Run: $BIN/draw guide"
