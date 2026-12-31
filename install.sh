#!/bin/sh
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
caller_path="$PATH"
export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"
native_only=false
case "${1:-}" in
  "") ;;
  --native-only) native_only=true ;;
  -h|--help) echo "usage: ./install.sh [--native-only]"; exit 0 ;;
  *) echo "draw: unknown option: $1" >&2; exit 2 ;;
esac
[ "$#" -le 1 ] || { echo "usage: ./install.sh [--native-only]" >&2; exit 2; }
for tool in blood node; do
  command -v "$tool" >/dev/null 2>&1 || { echo "draw: install $tool first (see README.md)" >&2; exit 1; }
done
if [ "$native_only" = false ]; then
  command -v npm >/dev/null 2>&1 || { echo "draw: install npm first, or use --native-only" >&2; exit 1; }
fi

BIN="$HOME/.local/bin"
SHARE="$HOME/.local/share"
RENDERER="$SHARE/agent-draw"
if [ -e "$RENDERER" ] && [ ! -L "$RENDERER" ]; then
  echo "draw: $RENDERER exists and is not a symlink; move it before installing" >&2
  exit 1
fi
if [ -d "$BIN/draw" ]; then
  echo "draw: $BIN/draw is a directory; move it before installing" >&2
  exit 1
fi

cd "$ROOT"
if [ "$native_only" = false ]; then
  # Use the local browser, rather than downloading another large copy.
  PUPPETEER_SKIP_DOWNLOAD=true npm ci --no-audit --no-fund
fi
blood check .
blood lint .
blood test
node --test renderer/design.test.mjs
blood build . -o draw

mkdir -p "$BIN" "$SHARE"
tmp="$(mktemp "$BIN/.draw.XXXXXX")"
trap 'rm -f "$tmp"' EXIT HUP INT TERM
cp "$ROOT/draw" "$tmp"
chmod 755 "$tmp"
ln -sfn "$ROOT/renderer" "$RENDERER"
mv -f "$tmp" "$BIN/draw"
trap - EXIT HUP INT TERM

echo "Installed draw -> $BIN/draw"
case ":$caller_path:" in *":$BIN:"*) ;; *) echo "Add $BIN to PATH." ;; esac
echo "Run: $BIN/draw guide"
node --input-type=module -e 'import {findChrome} from "./renderer/design.mjs"; if (!findChrome()) console.warn("Chrome/Chromium not found: native SVG still works. Set PUPPETEER_EXECUTABLE_PATH to a local browser for PNG/PDF and Mermaid.");'
