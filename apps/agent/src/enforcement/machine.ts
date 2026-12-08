import { DEFAULT_PROXY_PORT } from '@lk/shared';
import { z } from 'zod';

/** Written by scripts/mac/restricted-setup.sh (run once with sudo by the owner's admin). */
export const MACHINE_DIR = '/Library/Application Support/LeadersKey';
export const MACHINE_FILE = `${MACHINE_DIR}/machine.json`;

/** macOS short account name. */
const MAC_USER_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/;

export const MachineFileSchema = z
  .object({
    version: z.literal(1),
    /** The employee's macOS account; restricted mode applies to this account only. */
    user: z.string().regex(MAC_USER_RE),
    port: z.number().int().min(1024).max(65535).default(DEFAULT_PROXY_PORT),
    /** true: log only (the setup script without --enforce). */
    dryRun: z.boolean().default(true),
  })
  .strip();

export interface MachineSetup {
  /** A valid marker that only an admin could have written. */
  companySetup: boolean;
  user: string | null;
  port: number;
  dryRun: boolean;
  /** Why the marker was not accepted (logged, never shown to the employee). */
  problem: string | null;
}

/** The parts of `fs.lstatSync` used here. */
export interface FileFacts {
  uid: number;
  mode: number;
  isFile: boolean;
  isDirectory: boolean;
  isSymbolicLink: boolean;
}

export interface MachineFs {
  /** lstat (does not follow links), or null when missing. */
  lstat(path: string): FileFacts | null;
  read(path: string): string | null;
}

const NOT_SET_UP = (problem: string | null): MachineSetup => ({
  companySetup: false,
  user: null,
  port: DEFAULT_PROXY_PORT,
  dryRun: true,
  problem,
});

/** Another OS: there is no admin setup (Windows has no root-owned files to trust). */
export const notSetUp = (): MachineSetup => NOT_SET_UP(null);

/** Owned by root and not writable by anyone else: a standard user cannot have made it. */
function rootOnly(f: FileFacts | null, kind: 'file' | 'dir'): boolean {
  if (!f || f.isSymbolicLink) return false;
  if (kind === 'file' ? !f.isFile : !f.isDirectory) return false;
  return f.uid === 0 && (f.mode & 0o022) === 0;
}

/**
 * Reads the admin setup marker. Without a valid, root-owned marker this Mac is "not set up" and
 * nothing is restricted. `devFile` (development only, never in a packaged agent) points at a
 * test marker anywhere, without the ownership check, so the filter can be tried with `curl -x`
 * without touching system settings.
 */
export function readMachineSetup(fs: MachineFs, devFile: string | null = null): MachineSetup {
  const path = devFile ?? MACHINE_FILE;
  if (!devFile) {
    const dir = fs.lstat(MACHINE_DIR);
    if (!dir) return NOT_SET_UP(null);
    if (!rootOnly(dir, 'dir')) return NOT_SET_UP('setup folder not owned by root');
    const file = fs.lstat(path);
    if (!file) return NOT_SET_UP(null);
    if (!rootOnly(file, 'file')) return NOT_SET_UP('setup file not owned by root');
  }
  const text = fs.read(path);
  if (text === null) return NOT_SET_UP(null);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return NOT_SET_UP('setup file is not valid');
  }
  const parsed = MachineFileSchema.safeParse(json);
  if (!parsed.success) return NOT_SET_UP('setup file is not valid');
  return {
    companySetup: true,
    user: parsed.data.user,
    port: parsed.data.port,
    dryRun: parsed.data.dryRun,
    problem: null,
  };
}
