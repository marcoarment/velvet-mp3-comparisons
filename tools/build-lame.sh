#!/bin/sh
# Build only the public library from a pristine release outside the checkout.
# Run in an Emscripten 3.1.73 environment from the project root.
set -eu
base=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
archive="$base/dist/sources/lame-3.100.tar.gz"
echo "ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e  $archive" | shasum -a 256 -c -
cd "$tmp"
tar -xzf "$archive" --strip-components=1
export CFLAGS="-O3 -DNDEBUG -Wno-error=implicit-function-declaration -Wno-error=incompatible-pointer-types"
emconfigure ./configure --host=wasm32-unknown-linux --disable-frontend --disable-decoder --disable-shared --disable-asm --enable-static
emmake make -j4 -C libmp3lame
emcc libmp3lame/.libs/libmp3lame.a -O3 --no-entry -sFILESYSTEM=0 -sALLOW_MEMORY_GROWTH=1 \
  -sEXPORTED_FUNCTIONS=_malloc,_free,_lame_init,_lame_close,_lame_set_num_channels,_lame_set_in_samplerate,_lame_set_brate,_lame_set_VBR,_lame_set_VBR_mean_bitrate_kbps,_lame_set_VBR_quality,_lame_init_params,_lame_encode_buffer_ieee_float,_lame_encode_flush,_lame_get_lametag_frame \
  -o "$base/vendor/lame/lame.wasm"
