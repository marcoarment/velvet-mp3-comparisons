import { build } from "esbuild";
import { copyFileSync, readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const read = (path) => readFileSync(path, "utf8");
const base64 = (path) => readFileSync(path, "base64");
const bundle = async (path) =>
  (
    await build({
      entryPoints: [path],
      bundle: true,
      platform: "browser",
      format: "iife",
      external: ["node:module"],
      target: "es2022",
      write: false,
      minify: true,
      legalComments: "inline",
    })
  ).outputFiles[0];
const [app, worker] = await Promise.all([bundle("src/app.js"), bundle("src/worker.js")]);
const notices = [
  "vendor/velvet/LICENSE-0BSD",
  "vendor/velvet/LICENSE-CC0",
  "vendor/lame/LICENSE",
  "vendor/input/NOTICES",
  "node_modules/libopus-wasm/LICENSE",
  "licenses/opus.txt",
]
  .map((path) => path.replace("node_modules/", "") + "\n\n" + read(path))
  .join("\n\n")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;");
const css = read("src/style.css");
const page = read("src/index.html")
  .replace("/*STYLE*/", () => css)
  .replace("<!--LICENSES-->", () => notices)
  .replace("__VELVET__", base64("vendor/velvet/velvetmp3.wasm"))
  .replace("__INPUT__", base64("vendor/input/decoder.wasm"))
  .replace("__LAME__", base64("vendor/lame/lame.wasm"))
  .replace("__WORKER__", Buffer.from(worker.contents).toString("base64"))
  .replace("/*APP*/", () => app.text);
mkdirSync("dist/sources", { recursive: true });

// Keep the upstream release opaque and out of the encoder source tree.
const archive = "dist/sources/lame-3.100.tar.gz";
const hash = "ddfe36cab873794038ae2c1210557ad34857a4b6bdc515785d1da9e175b1da1e";
const verify = (data) => createHash("sha256").update(data).digest("hex") === hash;
if (!existsSync(archive) || !verify(readFileSync(archive))) {
  const res = await fetch("https://deb.debian.org/debian/pool/main/l/lame/lame_3.100.orig.tar.gz");
  if (!res.ok) throw Error("LAME source download failed: " + res.status);
  const data = Buffer.from(await res.arrayBuffer());
  if (!verify(data)) throw Error("Unexpected LAME source archive digest");
  writeFileSync(archive, data);
}
writeFileSync("dist/index.html", page);
const zip = "dist/sources/rebuild.zip";
rmSync(zip, { force: true });
execFileSync("zip", [
  "-qr",
  zip,
  "src",
  "tools",
  "vendor",
  "licenses",
  "tests",
  "package.json",
  "package-lock.json",
  "README.md",
  "playwright.config.js",
  "decoder/src",
  "decoder/Cargo.lock",
  "decoder/Cargo.toml",
]);
if (process.argv.includes("--pages")) {
  mkdirSync("sources", { recursive: true });
  for (const file of ["index.html", "sources/lame-3.100.tar.gz", "sources/rebuild.zip"]) {
    copyFileSync("dist/" + file, file);
  }
}
console.log(
  "Built dist/index.html (" + (Buffer.byteLength(page) / 1e6).toFixed(2) + " MB) with source downloads.",
);
