// Copies the face models the app uses from @vladmandic/human into an app's public folder, so
// they are served by our own server (no CDN at runtime). Usage: node copy-models.mjs <target dir>
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const MODELS = ['blazeface', 'facemesh', 'faceres'];
const target = process.argv[2];
if (!target) {
  console.error('Usage: node copy-models.mjs <target dir>');
  process.exit(1);
}
const require = createRequire(import.meta.url);
// The package does not export package.json; its node entry sits in dist/, next to models/.
const source = join(dirname(require.resolve('@vladmandic/human')), '..', 'models');
const out = resolve(target);
mkdirSync(out, { recursive: true });
let copied = 0;
for (const name of MODELS) {
  for (const ext of ['json', 'bin']) {
    const from = join(source, `${name}.${ext}`);
    const to = join(out, `${name}.${ext}`);
    if (existsSync(to) && statSync(to).size === statSync(from).size) continue;
    copyFileSync(from, to);
    copied++;
  }
}
console.log(`face models: ${copied} copied, ${MODELS.length * 2 - copied} up to date (${out})`);
