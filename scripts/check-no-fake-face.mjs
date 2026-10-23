// Build guard (Phase 9 security review M2): a real build must never contain the e2e stand-in
// face engine, which "recognises" anyone. Fails when VITE_LK_E2E is set or when the marker
// string is found in the built JavaScript. Usage: node check-no-fake-face.mjs <dist dir>
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MARKER = 'lk-fake-face-engine'; // FAKE_ENGINE_NAME in packages/face/src/fake-engine.ts
const dir = process.argv[2];
if (!dir) {
  console.error('Usage: node check-no-fake-face.mjs <dist dir>');
  process.exit(1);
}
if (process.env.VITE_LK_E2E) {
  console.error('VITE_LK_E2E is set: refusing to make a real build with the e2e face engine.');
  process.exit(1);
}

function* jsFiles(path) {
  for (const name of readdirSync(path)) {
    const full = join(path, name);
    if (statSync(full).isDirectory()) yield* jsFiles(full);
    else if (/\.(c|m)?js$/.test(name)) yield full;
  }
}

const root = resolve(dir);
let checked = 0;
for (const file of jsFiles(root)) {
  checked++;
  if (readFileSync(file, 'utf8').includes(MARKER)) {
    console.error(`The e2e face engine is in the build: ${file}`);
    process.exit(1);
  }
}
if (checked === 0) {
  console.error(`No built JavaScript found in ${root}`);
  process.exit(1);
}
console.log(`face build guard: ${checked} files checked, no e2e face engine`);
