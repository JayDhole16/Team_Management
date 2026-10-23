import type { RunningApp } from './types';

const MAC_APP_EXECUTABLE = /^(.+?\.app)\/Contents\/MacOS\/[^/]+$/;

/**
 * Parses `ps -axo pid=,comm=` on macOS. Keeps programs inside an .app bundle (what the user
 * sees as apps), not daemons or command-line tools. Helper bundles nested inside another app
 * (e.g. "Google Chrome Helper.app" inside "Google Chrome.app") are skipped.
 */
export function parseMacPs(output: string): RunningApp[] {
  const apps: RunningApp[] = [];
  for (const line of output.split('\n')) {
    const m = /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    const [, pid = '', path = ''] = m;
    const bundle = MAC_APP_EXECUTABLE.exec(path);
    if (!bundle?.[1]) continue;
    const bundlePath = bundle[1];
    if (bundlePath.slice(0, -4).includes('.app/')) continue;
    const name = bundlePath.slice(bundlePath.lastIndexOf('/') + 1, -4);
    apps.push({ pid: Number(pid), name, path, bundlePath });
  }
  return apps;
}

/** Splits one CSV line with quoted fields ("a","b,c"), as `tasklist /fo csv` prints them. */
function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (ch === ',' && !quoted) {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Parses `tasklist /v /fo csv /nh` on Windows (image name, PID, session name, session#, memory,
 * status, user, CPU time, window title). Keeps processes that have a window title (what the
 * user sees as apps), one entry per process.
 */
export function parseWindowsTasklist(output: string): RunningApp[] {
  const apps: RunningApp[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const fields = splitCsvLine(line);
    const [name = '', pid = '', , , , , , , title = ''] = fields;
    if (!name || !/^\d+$/.test(pid)) continue;
    if (!title || title === 'N/A') continue;
    apps.push({ pid: Number(pid), name, path: null, bundlePath: null });
  }
  return apps;
}

/** `ps -axco comm=` on macOS: one program name per line (no paths, no arguments). */
export function parseMacProcessNames(output: string): string[] {
  return output
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

/** `tasklist /fo csv /nh` on Windows: the image name (first field) of every process. */
export function parseWindowsProcessNames(output: string): string[] {
  const names: string[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const [name = ''] = splitCsvLine(line);
    if (name) names.push(name);
  }
  return names;
}

/** Cumulative busy and total CPU time over all cores, from Node's os.cpus(). */
export function sumCpuTimes(
  cpus: readonly {
    times: { user: number; nice: number; sys: number; idle: number; irq: number };
  }[],
): { busy: number; total: number } {
  let busy = 0;
  let total = 0;
  for (const { times } of cpus) {
    const b = times.user + times.nice + times.sys + times.irq;
    busy += b;
    total += b + times.idle;
  }
  return { busy, total };
}
