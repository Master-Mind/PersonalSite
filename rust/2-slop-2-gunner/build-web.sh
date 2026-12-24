#!/usr/bin/env bash
# Builds the web version into public/assets/2-slop-2-gunner/rust. The Assets
# workflow on GitHub also runs this, because Cloudflare's build machines have no
# Rust.
#
# Needs wasm-opt (from binaryen) and a wasm-bindgen that matches Cargo.lock.
set -euo pipefail
cd "$(dirname "$0")"

out=../../public/assets/2-slop-2-gunner/rust
wanted=$(grep -A1 '^name = "wasm-bindgen"$' Cargo.lock | sed -n 's/^version = "\(.*\)"/\1/p')
installed=$(wasm-bindgen --version 2>/dev/null | cut -d' ' -f2 || true)
if [ "$installed" != "$wanted" ]; then
  echo "Needs wasm-bindgen $wanted, found ${installed:-none}. Install it with:" >&2
  echo "  cargo install wasm-bindgen-cli --version $wanted" >&2
  exit 1
fi

mkdir -p "$out"
cargo build -p slop-game --profile web --target wasm32-unknown-unknown
target=$(cargo metadata --no-deps --format-version 1 | sed 's/.*"target_directory":"\([^"]*\)".*/\1/')
wasm-bindgen --target web --no-typescript --out-name game --out-dir "$out" \
  "$target/wasm32-unknown-unknown/web/2-slop-2-gunner.wasm"
wasm-opt -O3 --strip-debug --strip-producers "$out/game_bg.wasm" -o "$out/game_bg.wasm"
ls -l "$out"
