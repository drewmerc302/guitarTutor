/**
 * Writes the generated sounds into v2/apps/web/public/samples: the WAV files,
 * manifest.json and LICENSES.md (see src/audio/sampleFiles.ts), and removes
 * the stale .wav, .json and .md files it did not just write (nothing else:
 * other files and directories are left alone). Deterministic: re-running it
 * reproduces byte-identical files.
 *
 *   pnpm --dir v2 exec tsx apps/web/scripts/gen-samples.ts
 */

import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { generateSampleFiles } from "../src/audio/sampleFiles";

const dir = fileURLToPath(new URL("../public/samples/", import.meta.url));
mkdirSync(dir, { recursive: true });

const files = generateSampleFiles();
const names = new Set(files.map((f) => f.name));
// Remove only stale generated outputs (wav, json, md files this run did not write): never other files or directories.
for (const old of readdirSync(dir, { withFileTypes: true })) {
  if (old.isFile() && /\.(wav|json|md)$/.test(old.name) && !names.has(old.name)) rmSync(`${dir}${old.name}`);
}
let total = 0;
for (const f of files) {
  writeFileSync(`${dir}${f.name}`, f.bytes);
  total += f.bytes.byteLength;
  console.log(`${f.name.padEnd(18)} ${String(f.bytes.byteLength).padStart(8)} bytes`);
}
console.log(`${files.length} files, ${total} bytes in ${dir}`);
