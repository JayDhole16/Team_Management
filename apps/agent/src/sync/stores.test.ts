import { describe, expect, it } from 'vitest';
import { createPrefsStore, createTokenStore, type FileIo, type SecretBox } from './stores';

function memoryIo(): FileIo & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  return {
    files,
    read: (p) => files.get(p) ?? null,
    write: (p, d) => void files.set(p, Buffer.from(d)),
    remove: (p) => void files.delete(p),
  };
}

/** Reversible stand-in for the OS keychain: the file never holds the token as is. */
const box = (available = true): SecretBox => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`),
  decryptString: (b) => {
    const text = b.toString();
    if (!text.startsWith('enc:')) throw new Error('cannot decrypt');
    return Buffer.from(text.slice(4), 'base64').toString();
  },
});

describe('token store', () => {
  it('keeps the device token encrypted on disk and reads it back after a restart', () => {
    const io = memoryIo();
    createTokenStore('/data/token.bin', box(), io).set('lkd_secret');
    expect(io.files.get('/data/token.bin')?.toString()).not.toContain('lkd_secret');
    expect(createTokenStore('/data/token.bin', box(), io).get()).toBe('lkd_secret');
  });

  it('without OS encryption: memory only, never a plain-text file', () => {
    const io = memoryIo();
    const store = createTokenStore('/data/token.bin', box(false), io);
    store.set('lkd_secret');
    expect(store.persistent).toBe(false);
    expect(store.get()).toBe('lkd_secret');
    expect(io.files.size).toBe(0);
  });

  it('a file it cannot decrypt is removed (sign in again)', () => {
    const io = memoryIo();
    io.files.set('/data/token.bin', Buffer.from('garbage'));
    expect(createTokenStore('/data/token.bin', box(), io).get()).toBeNull();
    expect(io.files.has('/data/token.bin')).toBe(false);
  });

  it('clear removes the file', () => {
    const io = memoryIo();
    const store = createTokenStore('/data/token.bin', box(), io);
    store.set('lkd_secret');
    store.clear();
    expect(store.get()).toBeNull();
    expect(io.files.size).toBe(0);
  });
});

describe('prefs store', () => {
  it('creates a random install id once and keeps it', () => {
    const io = memoryIo();
    const first = createPrefsStore('/data/agent.json', io).get();
    expect(first.installId).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.consentVersion).toBeNull();
    const again = createPrefsStore('/data/agent.json', io);
    expect(again.get().installId).toBe(first.installId);
    again.update({ consentVersion: '2026-12-v3' });
    expect(createPrefsStore('/data/agent.json', io).get().consentVersion).toBe('2026-12-v3');
  });

  it('a damaged file starts fresh', () => {
    const io = memoryIo();
    io.files.set('/data/agent.json', Buffer.from('{"installId": 42'));
    expect(createPrefsStore('/data/agent.json', io).get().consentVersion).toBeNull();
  });
});
