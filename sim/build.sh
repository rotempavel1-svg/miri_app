#!/bin/bash
# מהדר את bama/bama.ino לבמה המדומה. צריך clang ו-wasm-ld (ב-Ubuntu: apt install clang lld)
set -e; cd "$(dirname "$0")"
clang++ --target=wasm32 -std=c++17 -O2 -ffreestanding -fno-builtin -fno-exceptions -fno-rtti -nostdlib -Wall -Wno-unused-function -I. \
  -fvisibility=hidden -Wl,--no-entry -Wl,--export-dynamic -Wl,--strip-all -o /tmp/stage.wasm stage.cpp
echo "// נוצר על ידי sim/build.sh מתוך bama/bama.ino ו-sim/stage.cpp. לא לערוך ביד
const STAGE_WASM = '$(base64 -w0 /tmp/stage.wasm)';" > stage.js
ls -l /tmp/stage.wasm stage.js
