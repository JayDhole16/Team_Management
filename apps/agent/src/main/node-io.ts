import { execFile } from 'node:child_process';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { RunCommand } from '../os/types';
import type { FileIo } from '../sync/stores';

/** Files in the agent's data folder. Writes go to a temp file first, then replace the old one. */
export const nodeFileIo: FileIo = {
  read(path) {
    try {
      return readFileSync(path);
    } catch {
      return null;
    }
  },
  write(path, data) {
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, data, { mode: 0o600 });
    renameSync(tmp, path);
  },
  remove(path) {
    rmSync(path, { force: true });
  },
};

/** Runs a program directly (no shell, so nothing is ever interpreted), with a time limit. */
export const runCommand: RunCommand = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      { timeout: 10_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(String(stdout))),
    );
  });
