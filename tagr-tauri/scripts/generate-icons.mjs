/**
 * Icons from brand/logo-source.* when present, else the built-in tagr-app-icon.svg.
 * Usage: npm run icons
 */
import { existsSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { Resvg } from "@resvg/resvg-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const brand = join(root, "brand");
const iconsDir = join(root, "src-tauri/icons");
const publicDir = join(root, "public");
const builtinSvg = join(brand, "tagr-app-icon.svg");

mkdirSync(publicDir, { recursive: true });

function resolveSource() {
  const png = join(brand, "logo-source.png");
  if (existsSync(png)) return { path: png, kind: "png", label: "logo-source.png" };
  const svg = join(brand, "logo-source.svg");
  if (existsSync(svg)) return { path: svg, kind: "svg", label: "logo-source.svg" };
  if (existsSync(builtinSvg)) return { path: builtinSvg, kind: "svg", label: "tagr-app-icon.svg (built-in)" };
  return null;
}

function renderSvgPng(svgPath, size) {
  const resvg = new Resvg(readFileSync(svgPath), {
    fitTo: { mode: "width", value: size },
    font: { loadSystemFonts: true },
  });
  return resvg.render().asPng();
}

function writePngFromSource(source, outPath, size) {
  if (source.kind === "svg") {
    writeFileSync(outPath, renderSvgPng(source.path, size));
  } else if (process.platform === "darwin") {
    const r = spawnSync("sips", ["-z", String(size), String(size), source.path, "--out", outPath], {
      stdio: "pipe",
    });
    if (r.status !== 0) {
      throw new Error(`sips failed for ${outPath}: ${r.stderr?.toString() ?? "unknown"}`);
    }
  } else {
    copyFileSync(source.path, outPath);
  }
}

const source = resolveSource();
if (!source) {
  console.error("No logo source found. Add brand/logo-source.png or keep brand/tagr-app-icon.svg");
  process.exit(1);
}

const master = join(brand, "tagr-app-icon-1024.png");
if (source.kind === "svg") {
  writeFileSync(master, renderSvgPng(source.path, 1024));
} else {
  copyFileSync(source.path, master);
}

for (const [file, size] of [
  [join(iconsDir, "icon.png"), 512],
  [join(iconsDir, "128x128@2x.png"), 256],
  [join(iconsDir, "128x128.png"), 128],
  [join(iconsDir, "32x32.png"), 32],
  [join(publicDir, "favicon-32.png"), 32],
  [join(publicDir, "apple-touch-icon.png"), 180],
]) {
  writePngFromSource(source, file, size);
}

const tauri = spawnSync("npx", ["tauri", "icon", master], {
  cwd: join(root, "src-tauri"),
  stdio: "inherit",
});
if (tauri.status !== 0) process.exit(tauri.status ?? 1);

console.log(`Icons from ${source.label}`);