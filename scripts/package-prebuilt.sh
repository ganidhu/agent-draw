#!/bin/sh
set -eu
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
case "${1:-}" in macos-arm64|linux-x86_64) platform="$1";; *) echo "Usage: scripts/package-prebuilt.sh PLATFORM BINARY OUT_DIR" >&2; exit 2;; esac
[ "$#" -eq 3 ] || exit 2
binary="$2"; out="$3"
[ -x "$binary" ] || { echo "Missing binary: $binary" >&2; exit 1; }
mkdir -p "$out"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
name="agent-draw-$platform"
mkdir "$tmp/$name"
cp -R "$ROOT/renderer" "$ROOT/examples" "$ROOT/package.json" "$ROOT/package-lock.json" "$ROOT/README.md" "$ROOT/AGENT-QUICKSTART.md" "$ROOT/install-prebuilt.sh" "$tmp/$name/"
cp "$binary" "$tmp/$name/draw"
chmod 755 "$tmp/$name/draw"
printf '%s\n' "$platform" > "$tmp/$name/PLATFORM"
printf '%s\n' "Extract, then run ./install-prebuilt.sh. Read AGENT-QUICKSTART.md." > "$tmp/$name/PREBUILT.txt"
if [ -d "$ROOT/licenses" ]; then cp -R "$ROOT/licenses" "$tmp/$name/"; fi
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$out/$name.tar.gz" -C "$tmp" "$name"
