#!/usr/bin/env bash
# Fetch the Tiny Tapeout DevKit firmware used by the emulator tests (pinned release).
set -euo pipefail

TAG="${TT_FIRMWARE_TAG:-v3.1.3}"
DEST="${TT_FIRMWARE_DIR:-$(cd "$(dirname "$0")/.." && pwd)/.cache/tt-micropython-firmware}"

if [ -d "$DEST/src/ttboard" ]; then
  echo "tt-micropython-firmware already present at $DEST"
  exit 0
fi

mkdir -p "$(dirname "$DEST")"
git clone --depth 1 --branch "$TAG" https://github.com/TinyTapeout/tt-micropython-firmware.git "$DEST"
echo "tt-micropython-firmware $TAG fetched to $DEST"
