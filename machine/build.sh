#!/usr/bin/env bash
# Builds the machine image for the page: the root file system as a file store
# (docs/image/flat), and the saved state the page starts from
# (docs/image/state.bin.zst with docs/image/info.json). It also puts the
# emulator (docs/v86) and the terminal (docs/xterm) beside the page.
#
# Needs: docker (with buildx for linux/386), node 20 or newer, npm, git, zstd,
#        python3 with the zstandard module.
# usage: machine/build.sh [SITE_FOLDER]       default: docs
#   LAB_SKIP_DOCKER_BUILD=1   use the image that is there already (LAB_IMAGE)
#   LAB_NO_SAVE=1             start and check the machine, save nothing
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
SITE="$(mkdir -p "${1:-$DIR/../docs}" && cd "${1:-$DIR/../docs}" && pwd)"
WORK="${LAB_WORK:-$DIR/work}"
V86_VERSION="${V86_VERSION:-0.5.476}"               # npm package: the emulator
V86_COMMIT="${V86_COMMIT:-9457e7a}"                 # git commit: the BIOS files
XTERM_VERSION="${XTERM_VERSION:-6.0.0}"
FIT_VERSION="${FIT_VERSION:-0.11.0}"
IMAGE="${LAB_IMAGE:-lab/webgoat-v86:latest}"

mkdir -p "$SITE/v86" "$SITE/xterm" "$SITE/image" "$WORK/v86"

echo "== 1/4 emulator and terminal files"
if [ ! -f "$WORK/v86/libv86.mjs" ] || [ ! -f "$SITE/v86/libv86.js" ] || [ ! -f "$SITE/xterm/xterm.js" ]; then
  tmp="$(mktemp -d)"
  (cd "$tmp" && npm pack --silent "v86@$V86_VERSION" "@xterm/xterm@$XTERM_VERSION" "@xterm/addon-fit@$FIT_VERSION" >/dev/null \
    && mkdir v86 xterm fit && tar xzf v86-*.tgz -C v86 && tar xzf xterm-xterm-*.tgz -C xterm && tar xzf xterm-addon-fit-*.tgz -C fit)
  git clone --quiet --filter=blob:none --no-checkout https://github.com/copy/v86.git "$tmp/src"
  git -C "$tmp/src" checkout --quiet "$V86_COMMIT" -- bios/seabios.bin bios/vgabios.bin bios/COPYING.LESSER
  cp "$tmp/v86/package/build/libv86.mjs" "$tmp/v86/package/build/v86.wasm" "$tmp/src/bios/seabios.bin" "$tmp/src/bios/vgabios.bin" "$WORK/v86/"
  cp "$tmp/v86/package/build/libv86.js" "$tmp/v86/package/build/v86.wasm" "$tmp/src/bios/seabios.bin" "$tmp/src/bios/vgabios.bin" "$SITE/v86/"
  cp "$tmp/v86/package/LICENSE" "$SITE/v86/LICENSE-v86.txt"
  cp "$tmp/src/bios/COPYING.LESSER" "$SITE/v86/LICENSE-bios.txt"
  cp "$tmp/xterm/package/lib/xterm.js" "$tmp/xterm/package/css/xterm.css" "$tmp/fit/package/lib/addon-fit.js" "$SITE/xterm/"
  cp "$tmp/xterm/package/LICENSE" "$SITE/xterm/LICENSE-xterm.txt"
  rm -rf "$tmp"
fi

echo "== 2/4 system image"
if [ -z "${LAB_SKIP_DOCKER_BUILD:-}" ]; then
  for attempt in 1 2 3 4; do
    if docker build --platform linux/386 --target vm --tag "$IMAGE" "$DIR"; then break; fi
    [ "$attempt" = 4 ] && { echo "docker build failed"; exit 1; }
    sleep $((attempt * 60))
  done
fi
docker rm -f lab-machine-export >/dev/null 2>&1 || true
docker create --platform linux/386 --name lab-machine-export "$IMAGE" >/dev/null
docker export lab-machine-export > "$WORK/rootfs.tar"
docker rm lab-machine-export >/dev/null

echo "== 3/4 file store"
rm -rf "$WORK/flat" "$WORK/fs.json"
python3 "$DIR/tools/pack-rootfs.py" "$WORK/rootfs.tar" "$WORK"
rm -f "$WORK/rootfs.tar"
# GitHub accepts no file over 100 MB, and the page fetches a file of the machine whole
big="$(find "$WORK/flat" -type f -size +95M)"
[ -z "$big" ] || { echo "a file of the machine is over 95 MB: $big"; exit 1; }

echo "== 4/4 start once, check, and save the state"
rm -rf "$SITE/image" && mkdir -p "$SITE/image"
mv "$WORK/flat" "$SITE/image/flat"
node "$DIR/build-state.mjs" "$WORK/v86" "$WORK/fs.json" "$SITE/image" ${LAB_NO_SAVE:+--no-save}
touch "$SITE/.nojekyll"

echo "== done"
cat "$SITE/image/info.json" 2>/dev/null || true
echo "the site holds $(find "$SITE" -type f -printf '%s\n' | awk '{s+=$1} END {print s}') bytes in $(find "$SITE" -type f | wc -l) files"
