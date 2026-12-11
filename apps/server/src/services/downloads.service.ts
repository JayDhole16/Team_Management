import { createReadStream, readFileSync, type ReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DownloadsManifestSchema,
  INSTALLER_FILE_NAME,
  type DownloadFile,
  type DownloadsResponse,
} from '@lk/shared';
import type { Env } from '../config/env';
import { notFound } from '../lib/errors';

/**
 * Agent installers (Phase 11, ARCHITECTURE section 11). The files and `downloads.json` live in
 * DOWNLOADS_DIR (deploy/downloads, mounted read-only into the container) and are written by
 * `pnpm installers:collect`. Only names listed in the validated manifest are ever served, and the
 * names themselves must match the installer pattern, so no path can leave the folder.
 */

export const MANIFEST_FILE = 'downloads.json';

type DownloadsEnv = Pick<Env, 'DOWNLOADS_DIR' | 'APP_BASE_URL'>;

export type ManifestProblem = (message: string) => void;

/** The manifest, or no files when the folder, the file or its contents are missing or invalid. */
export async function readManifest(
  env: DownloadsEnv,
  onProblem: ManifestProblem = () => undefined,
): Promise<DownloadFile[]> {
  if (env.DOWNLOADS_DIR === undefined) return [];
  let raw: string;
  try {
    raw = await readFile(join(env.DOWNLOADS_DIR, MANIFEST_FILE), 'utf8');
  } catch {
    return [];
  }
  try {
    const parsed = DownloadsManifestSchema.safeParse(JSON.parse(raw));
    if (parsed.success) return parsed.data.files;
    onProblem(`${MANIFEST_FILE} does not match the expected format`);
  } catch {
    onProblem(`${MANIFEST_FILE} is not valid JSON`);
  }
  return [];
}

export async function listDownloads(
  env: DownloadsEnv,
  onProblem?: ManifestProblem,
): Promise<DownloadsResponse> {
  return {
    files: await readManifest(env, onProblem),
    installScripts: env.APP_BASE_URL !== undefined,
  };
}

async function findListed(
  env: DownloadsEnv,
  name: string,
  onProblem?: ManifestProblem,
): Promise<DownloadFile> {
  if (!INSTALLER_FILE_NAME.test(name)) throw notFound('Download');
  const file = (await readManifest(env, onProblem)).find((f) => f.name === name);
  if (!file) throw notFound('Download');
  return file;
}

/** An installer to stream, after checking it is listed and present with the listed size. */
export async function openDownload(
  env: DownloadsEnv,
  name: string,
  onProblem?: ManifestProblem,
): Promise<{ file: DownloadFile; stream: ReadStream }> {
  const file = await findListed(env, name, onProblem);
  // findListed returned, so DOWNLOADS_DIR is set.
  const path = join(env.DOWNLOADS_DIR ?? '', file.name);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile() || info.size !== file.size) {
    onProblem?.(`${file.name} is missing or differs from ${MANIFEST_FILE}`);
    throw notFound('Download');
  }
  return { file, stream: createReadStream(path) };
}

/** `sha256sum`-style line, read by the install scripts. */
export async function downloadChecksum(
  env: DownloadsEnv,
  name: string,
  onProblem?: ManifestProblem,
): Promise<string> {
  const file = await findListed(env, name, onProblem);
  return `${file.sha256}  ${file.name}\n`;
}

export type InstallScriptKind = 'mac' | 'windows';

const TEMPLATE_FILES: Record<InstallScriptKind, string> = {
  mac: 'install-mac.sh',
  windows: 'install-win.ps1',
};
const SERVER_URL_PLACEHOLDER = '__LK_SERVER_URL__';

function loadTemplate(kind: InstallScriptKind): string {
  const url = new URL(`../downloads/templates/${TEMPLATE_FILES[kind]}`, import.meta.url);
  // Shell scripts must keep LF line endings whatever the checkout did.
  return readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
}

const templates: Partial<Record<InstallScriptKind, string>> = {};

/**
 * The one-line install script with the server's public address filled in. APP_BASE_URL is
 * validated in config/env.ts (scheme, host and port only, no quotes or spaces), so it is safe to
 * place inside the scripts' quoted strings.
 */
export function installScript(env: DownloadsEnv, kind: InstallScriptKind): string {
  if (env.APP_BASE_URL === undefined) throw notFound('Install script');
  templates[kind] ??= loadTemplate(kind);
  return templates[kind].replaceAll(SERVER_URL_PLACEHOLDER, env.APP_BASE_URL);
}
