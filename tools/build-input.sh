#!/bin/sh
set -eu
cargo build --release --locked --target wasm32-unknown-unknown --manifest-path decoder/Cargo.toml
cp decoder/target/wasm32-unknown-unknown/release/comparison_input.wasm vendor/input/decoder.wasm
