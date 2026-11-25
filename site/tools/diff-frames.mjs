/**
 * Compares the regression frames in captures/frames against the committed
 * baseline in tests/baseline (written by `__necto.frames()` in dev).
 * Reports the mean absolute difference per frame (0-255 scale) and the share
 * of pixels that moved by more than 24 levels; exits 1 if any frame exceeds
 * the threshold.
 *
 *   node tools/diff-frames.mjs [candidateDir] [baselineDir] [--max=1.5]
 */
import { readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const site = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const max = Number(process.argv.find((a) => a.startsWith("--max="))?.slice(6) ?? 1.5);
const cand = resolve(site, args[0] ?? "captures/frames");
const base = resolve(site, args[1] ?? "tests/baseline");

// Compare at a fixed size so a different device pixel ratio does not fail every frame.
const W = 960;
const H = 540;
const raw = (f) => sharp(f).resize(W, H, { fit: "fill" }).removeAlpha().raw().toBuffer();

let failed = 0;
const names = readdirSync(base).filter((f) => f.endsWith(".jpg")).sort();
for (const name of names) {
  const c = join(cand, name);
  if (!existsSync(c)) {
    console.log(`${name.padEnd(12)} MISSING`);
    failed++;
    continue;
  }
  const [a, b] = await Promise.all([raw(join(base, name)), raw(c)]);
  let sum = 0;
  let moved = 0;
  for (let i = 0; i < a.length; i += 3) {
    const d = (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3;
    sum += d;
    if (d > 24) moved++;
  }
  const mean = sum / (a.length / 3);
  const pct = (100 * moved) / (a.length / 3);
  const bad = mean > max;
  if (bad) failed++;
  console.log(`${name.padEnd(12)} mean ${mean.toFixed(3).padStart(7)}  moved ${pct.toFixed(2).padStart(6)}%${bad ? "  FAIL" : ""}`);
}
console.log(failed ? `${failed} of ${names.length} frames over ${max}` : `all ${names.length} frames within ${max}`);
process.exit(failed ? 1 : 0);
