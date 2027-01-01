# Velvet MP3 listening test

[Start the blind listening test](https://marcoarment.github.io/velvet-mp3-comparisons/) · [CBR graphs](https://marcoarment.github.io/velvet-mp3/VELVET-COMPARISON.html#cbr) · [Music VBR](https://marcoarment.github.io/velvet-mp3/VELVET-COMPARISON.html#music) · [Browser encoder](https://marcoarment.github.io/velvet-mp3/encoder/)

Compare Velvet MP3 and LAME using a file or microphone recording. **Include Opus (VBR)** adds a third encoder. It starts off. The page runs the encoders in WebAssembly on the listener’s device. It has no server-side component, analytics or remote audio requests.

## Listening

Open [the live test](https://marcoarment.github.io/velvet-mp3-comparisons/) in Safari or Chrome, or build and open `dist/index.html` offline. Microphone access requires permission and a secure context. Some browsers restrict microphones in local files or embedded viewers.

1. Choose or drop a mono or stereo file. MP3 and M4A or MP4 with AAC or Apple Lossless (ALAC) are supported, including the audio track of a video. WAV, FLAC and other formats depend on browser support. Lossless audio avoids testing artifacts from an earlier lossy encode. Limits are 100 MB and 0.5 seconds to 10 minutes. A long file is decoded in memory, so use a shorter one on a memory-constrained phone.
2. Alternatively, tap **Record with microphone**. Stop after at least half a second or let the recording end automatically at 30 seconds. Cancel discards the take. Leaving the page during recording also discards it. The microphone is released before playback.
3. Preview a passage up to 30 seconds long. Choose an encoding preset and optionally enable Opus. The page starts at 128 kbps CBR with the two MP3 encoders.
4. Start the test. Tap **Reference** or any letter to play it. Switching keeps the loop position. Use the waveform to seek. A check appears after 0.3 seconds of playback. On a keyboard use **R**, **1**, **2**, optionally **3**, and **Space**.
5. Listen to all versions and choose the closest match or **No difference**. Reveal the encoders and measured rates. **Shuffle & retry** assigns the letters independently again, so the same order can recur. **Change setup** lets you reuse the source.

The test measures a listener’s preference relative to a known reference. It does not establish statistical significance. Identities are hidden in the interface until the vote. Someone inspecting the page with developer tools can find them. No votes or recordings are saved by the app.

## Encoding presets

| Preset | Velvet MP3 and LAME | Optional Opus (VBR) |
| --- | --- | --- |
| Constant bitrate | 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256 or 320 kbps | Same target |
| ABR (64k), ABR (80k), ABR (96k), ABR (112k), ABR (128k), ABR (160k), ABR (256k) | Both encoders target the selected average bitrate | Same target |
| VBR (V0) | Both use their V0 quality setting for music | Targets the measured LAME V0 file rate for that passage |

The V0 encoders make independent quality decisions, so file sizes can differ. Actual rates are shown after you vote.

## How the comparison works

- Web Audio tries to decode files first. If that fails, a local WebAssembly build of Symphonia handles MP3, AAC-LC and ALAC in a worker. Other AAC variants depend on the browser. Use unprotected files. Some decoders retain a short encoder delay or padding in the source. All versions use the same decoded passage. The microphone records mono PCM through an AudioWorklet with a ScriptProcessor fallback. The browser is asked to disable automatic gain, echo cancellation and noise suppression. Device processing can still vary.
- Each encoder receives the same 48 kHz samples and 150 ms of silence at each edge. LAME can choose a lower output sample rate at lower bitrates. Both MP3 streams are decoded locally at 48 kHz and aligned by waveform correlation to compensate for decoder-specific trimming. If alignment fails, try a different passage.
- Optional Opus uses libopus in audio mode with unconstrained VBR, complexity 10 and 20 ms frames. Its WASM decoder removes the reported lookahead. The Opus module ships in the offline page, but the two-way test skips Opus encoding and decoding.
- Each version is trimmed to the reference length. A single gain per version matches RMS without changing stereo balance. The player applies common peak headroom, 5 ms edge fades and a short gain transition when switching. All tracks loop on one Web Audio clock.
- MP3 rates divide all file bits, including headers and frame padding, by the padded input duration. Opus rates divide packet bits by packet duration, excluding container overhead. These are different accounting conventions. Very short clips can exaggerate the effect of headers and padding.

## Build and test

Use Node.js 24 or later, npm and the zip command. A fresh build needs network access for dependencies and the checksum-verified upstream LAME release archive. Subsequent builds reuse that archive in `dist/sources`.

```sh
npm ci --ignore-scripts
npm test
npx playwright install chromium webkit
npm run test:browser
```

For a build without tests, run `npm run build`. The standalone page embeds the worker, all WebAssembly and license text. The content security policy permits data URLs for embedded modules and blocks network connections. File-based browser tests run offline using generated test signals and simulated microphones.

## GitHub Pages

GitHub Pages serves the root of `main`. Run `npm run build:pages` after changing the site, then commit `index.html` and `sources/` with your changes. The standalone page and both source downloads are ready to serve without a server-side build. Keep `.nojekyll` in place.

For another static host, publish the contents of `dist/` over HTTPS so browsers can request microphone permission. The manual **Publish listening test** workflow is an alternative for repositories configured to publish from GitHub Actions.

## Source separation and rebuilding

Keep the dependency direction one way. This project imports Velvet’s release WebAssembly and public JavaScript adapter from `vendor/velvet/`. There is no build dependency on a Velvet checkout. Keep third-party codec code, dependencies, comparison bundles and source downloads out of the Velvet MP3 repository. To update Velvet, replace its binary and adapter together with the matching notices and rerun the tests.

The included Velvet WASM has SHA-256 `0fc277fa06586307ce1ecf526794dc3ae1b766f7685ccc7230744259948d3c85`. Its 0BSD and CC0 notices accompany the binary. The other packages are pinned in the lockfile.

- [LAME 3.100](https://deb.debian.org/debian/pool/main/l/lame/lame_3.100.orig.tar.gz) is built from the checksum-verified upstream archive under LGPL 2.0 or later. The browser adapter calls its exported C API. The page ships with the WASM binary, notices and a separate download for the original archive.
- [Symphonia 0.5.5](https://crates.io/crates/symphonia/0.5.5) provides the input fallback. The unmodified crates are pinned in `decoder/Cargo.lock`. Source links and the MPL 2.0 text are in `vendor/input/NOTICES`.
- [libopus-wasm 0.5.2](https://www.npmjs.com/package/libopus-wasm) packages libopus 1.6.1. The page includes the MIT wrapper and Xiph notices.

The normal page build uses the supplied WASM binaries. To rebuild them, unpack `sources/rebuild.zip` in a separate directory and run `npm ci --ignore-scripts` and `npm run build` first.

- For LAME, activate Emscripten 3.1.73 and run `tools/build-lame.sh`. The script builds in a temporary directory from the verified archive in `dist/sources/` and writes only the binary to `vendor/lame/`. To substitute a compatible build, replace `vendor/lame/lame.wasm` or change the bindings in `src/lame.js`.
- For the decoder, install Rust 1.92.0 with the `wasm32-unknown-unknown` target and run `tools/build-input.sh`.

After replacements, update the relevant notices and run `npm test` to rebuild the page and verify the encoder outputs.

The one-second format fixtures use the seeded noise from `tests/fixture.js` at 44.1 kHz stereo. Apple afconvert produced the M4A fixtures. FFmpeg produced the MP3 and the two MP4 files with a black video track. Browser tests exercise both normal import and forced local fallback.
