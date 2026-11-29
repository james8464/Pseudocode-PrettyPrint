#!/usr/bin/env bash
# Generate the desktop bundle icons from the PrettyPrint artwork on macOS.
set -euo pipefail

cd "$(dirname "$0")/.."
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
icons=desktop/src-tauri/icons
mkdir -p "$icons"
swift -module-cache-path "$work/modules" desktop/branding/render_icon.swift "$work/1024.png"

for size in 16 24 32 48 64 128 256 512; do
  sips -z "$size" "$size" "$work/1024.png" --out "$work/$size.png" >/dev/null
done

cp "$work/256.png" "$icons/icon.png"

python3 - "$work" "$icons" <<'PY_ICONS'
import struct
import sys
from pathlib import Path

folder, output = map(Path, sys.argv[1:])
representations = {
    b"icp4": 16, b"icp5": 32, b"ic07": 128, b"ic08": 256, b"ic09": 512,
    b"ic11": 32, b"ic12": 64, b"ic13": 256, b"ic14": 512, b"ic10": 1024,
}
blocks = []
for kind, size in representations.items():
    png = (folder / f"{size}.png").read_bytes()
    blocks.append(struct.pack(">4sI", kind, len(png) + 8) + png)
body = b"".join(blocks)
(output / "icon.icns").write_bytes(struct.pack(">4sI", b"icns", len(body) + 8) + body)

sizes = (16, 24, 32, 48, 64, 128, 256)
header = struct.pack("<HHH", 0, 1, len(sizes))
offset = len(header) + 16 * len(sizes)
directory = bytearray()
contents = bytearray()
for size in sizes:
    data = (folder / f"{size}.png").read_bytes()
    directory += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0,
                             1, 32, len(data), offset)
    contents += data
    offset += len(data)
(output / "icon.ico").write_bytes(header + directory + contents)
PY_ICONS
