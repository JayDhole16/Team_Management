#!/usr/bin/env node
// Copies the agent installers built by `pnpm --filter agent dist:mac` / `dist:win` into the
// server's downloads folder and writes downloads.json (Phase 11, docs/DEPLOYMENT.md).
//
//   pnpm installers:collect                      -> deploy/downloads
//   pnpm installers:collect -- --out <folder>    -> another folder (e.g. a USB stick)
//
// The Mac and Windows installers are built on different computers: run this on each one with the
// same output folder (or copy the folder across); entries for the other platform are kept. An older
// installer for the same platform, processor and kind is replaced and its file deleted.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const releaseDir = join(root, 'apps', 'agent', 'release');
const outArg = process.argv.indexOf('--out');
const outDir = resolve(
  outArg > -1 && process.argv[outArg + 1]
    ? process.argv[outArg + 1]
    : join(root, 'deploy', 'downloads'),
);

// Same pattern as INSTALLER_FILE_NAME in packages/shared/src/schemas/downloads.ts.
const NAME = /^Leaders-Key-Agent-(\d+\.\d+\.\d+)-(mac|win)-(arm64|x64)\.(dmg|zip|exe)$/;

const { version } = JSON.parse(await readFile(join(root, 'apps', 'agent', 'package.json'), 'utf8'));

function sha256(path) {
  return new Promise((ok, fail) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => ok(hash.digest('hex')))
      .on('error', fail);
  });
}

const built = (await readdir(releaseDir).catch(() => []))
  .map((name) => ({ name, m: NAME.exec(name) }))
  .filter(({ m }) => m && m[1] === version);

if (built.length === 0) {
  console.error(
    `No installers for agent version ${version} in apps/agent/release.\n` +
      'Build them first: AGENT_SERVER_URL=https://work.<domain> pnpm --filter agent dist:win (or dist:mac on a Mac).',
  );
  process.exit(1);
}

await mkdir(outDir, { recursive: true });
const manifestPath = join(outDir, 'downloads.json');
let files = [];
try {
  files = JSON.parse(await readFile(manifestPath, 'utf8')).files ?? [];
} catch {
  // No manifest yet.
}

for (const { name, m } of built) {
  const [, , os, arch, kind] = m;
  const platform = os === 'win' ? 'windows' : 'mac';
  const source = join(releaseDir, name);
  const info = await stat(source);
  const entry = {
    name,
    version,
    platform,
    arch,
    kind,
    size: info.size,
    sha256: await sha256(source),
    builtAt: info.mtime.toISOString(),
  };
  for (const old of files.filter(
    (f) => f.platform === platform && f.arch === arch && f.kind === kind && f.name !== name,
  )) {
    await rm(join(outDir, old.name), { force: true });
    console.log(`  removed the older ${old.name}`);
  }
  files = files.filter((f) => !(f.platform === platform && f.arch === arch && f.kind === kind));
  await copyFile(source, join(outDir, name));
  files.push(entry);
  console.log(
    `  ${name}  ${(info.size / 1024 / 1024).toFixed(1)} MB  sha256 ${entry.sha256.slice(0, 12)}…`,
  );
}

const order = { windows: 0, mac: 1 };
files.sort(
  (a, b) =>
    order[a.platform] - order[b.platform] ||
    a.arch.localeCompare(b.arch) ||
    a.kind.localeCompare(b.kind),
);
await writeFile(manifestPath, `${JSON.stringify({ files }, null, 2)}\n`);
console.log(`Wrote ${files.length} installer(s) to ${outDir}`);
console.log(
  'On the server PC they appear on /downloads at once (the folder is read on every request).',
);
