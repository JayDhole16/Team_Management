import { randomUUID } from 'node:crypto';
import { z } from 'zod';

/** The part of Electron's `safeStorage` used here (macOS Keychain, Windows DPAPI). */
export interface SecretBox {
  isEncryptionAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

/** File access, injected so tests run without a disk. */
export interface FileIo {
  read(path: string): Buffer | null;
  /** Atomic write (temp file + rename). */
  write(path: string, data: Buffer | string): void;
  remove(path: string): void;
}

/** The device token. Never stored in plain text: if the OS cannot encrypt it, it is kept in
 *  memory only and the employee signs in again after a restart. */
export interface TokenStore {
  get(): string | null;
  set(token: string): void;
  clear(): void;
  /** False when the token cannot survive a restart. */
  readonly persistent: boolean;
}

export function createTokenStore(path: string, box: SecretBox, io: FileIo): TokenStore {
  const persistent = box.isEncryptionAvailable();
  let token: string | null = null;
  if (persistent) {
    const data = io.read(path);
    if (data) {
      try {
        token = box.decryptString(data);
      } catch {
        // Encrypted by another OS user or a damaged file: sign in again.
        io.remove(path);
      }
    }
  }
  return {
    persistent,
    get: () => token,
    set(next) {
      token = next;
      if (persistent) io.write(path, box.encryptString(next));
    },
    clear() {
      token = null;
      io.remove(path);
    },
  };
}

export function memoryTokenStore(initial: string | null = null): TokenStore {
  let token = initial;
  return {
    persistent: false,
    get: () => token,
    set: (next) => {
      token = next;
    },
    clear: () => {
      token = null;
    },
  };
}

const PrefsSchema = z.object({
  /** Random id of this install; the server keeps one device row per install. */
  installId: z.uuid(),
  /** The consent version accepted on the first-run screen, or null. */
  consentVersion: z.string().max(40).nullable(),
  /** When the first-run camera test reached the camera (ARCHITECTURE section 13, point 2).
   *  Missing in files written before Phase 9. */
  cameraTestedAt: z.string().max(40).nullable().default(null),
  /** The last idle check (or answered prompt), so a restart keeps the schedule. */
  lastIdleCheckAt: z.string().max(40).nullable().default(null),
  /** Phase 16: working-day notices already shown today (each pops up once). */
  shownNotices: z
    .object({ date: z.string().max(10), keys: z.array(z.string().max(120)).max(50) })
    .nullable()
    .default(null),
});
export type Prefs = z.infer<typeof PrefsSchema>;

/** Small non-secret settings (agent.json in the agent's data folder). */
export interface PrefsStore {
  get(): Prefs;
  update(patch: Partial<Prefs>): void;
}

export function createPrefsStore(path: string, io: FileIo): PrefsStore {
  let prefs: Prefs;
  try {
    prefs = PrefsSchema.parse(JSON.parse(io.read(path)?.toString('utf8') ?? 'null'));
  } catch {
    prefs = {
      installId: randomUUID(),
      consentVersion: null,
      cameraTestedAt: null,
      lastIdleCheckAt: null,
      shownNotices: null,
    };
    io.write(path, JSON.stringify(prefs));
  }
  return {
    get: () => prefs,
    update(patch) {
      prefs = { ...prefs, ...patch };
      io.write(path, JSON.stringify(prefs));
    },
  };
}

export function memoryPrefsStore(initial: Partial<Prefs> = {}): PrefsStore {
  let prefs: Prefs = {
    installId: randomUUID(),
    consentVersion: null,
    cameraTestedAt: null,
    lastIdleCheckAt: null,
    shownNotices: null,
    ...initial,
  };
  return {
    get: () => prefs,
    update: (patch) => {
      prefs = { ...prefs, ...patch };
    },
  };
}
