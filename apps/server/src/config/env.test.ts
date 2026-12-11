import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

const base = {
  DATABASE_URL: 'postgresql://u:secret-pw@localhost:5432/db',
  JWT_SECRET: 'j'.repeat(64),
  REFRESH_TOKEN_SECRET: 'r'.repeat(64),
  CODE_HASH_SECRET: 'c'.repeat(64),
  FACE_ENCRYPTION_KEY: 'ab'.repeat(32),
};

describe('parseEnv', () => {
  it('applies defaults', () => {
    const env = parseEnv(base);
    expect(env).toMatchObject({
      PORT: 4000,
      HOST: '0.0.0.0',
      NODE_ENV: 'development',
      REGISTRATION_WINDOW_MIN: 30,
      FACE_ENROLLMENT_REQUIRED: true,
      FACE_MATCH_THRESHOLD: 0.75,
      FACE_DUPLICATE_THRESHOLD: 0.75,
      IDLE_CPU_PERCENT: 40,
      ACCESS_TOKEN_TTL_MIN: 15,
      TRUST_PROXY: false,
      SESSION_AUTOCLOSE_AFTER_SEC: 180,
      SESSION_NO_HEARTBEAT_MAX_HOURS: 12,
      HEARTBEAT_INTERVAL_SEC: 30,
      DEVICE_TOKEN_TTL_DAYS: 30,
      AGENT_MIN_VERSION: '0.0.0',
    });
  });

  it('refuses a working-day test scale in production (Phase 16)', () => {
    expect(parseEnv(base).WORKDAY_TEST_SCALE).toBe(1);
    expect(parseEnv({ ...base, WORKDAY_TEST_SCALE: '60' }).WORKDAY_TEST_SCALE).toBe(60);
    expect(() => parseEnv({ ...base, NODE_ENV: 'production', WORKDAY_TEST_SCALE: '60' })).toThrow(
      /WORKDAY_TEST_SCALE must be 1 in production/,
    );
    expect(parseEnv({ ...base, NODE_ENV: 'production' }).WORKDAY_TEST_SCALE).toBe(1);
  });

  it('checks the desktop agent settings', () => {
    expect(parseEnv({ ...base, AGENT_MIN_VERSION: '1.4.0' }).AGENT_MIN_VERSION).toBe('1.4.0');
    expect(() => parseEnv({ ...base, AGENT_MIN_VERSION: 'latest' })).toThrow(/AGENT_MIN_VERSION/);
    // Above 60 s the owner would see "agent not running" (90 s) between two heartbeats.
    expect(() => parseEnv({ ...base, HEARTBEAT_INTERVAL_SEC: '90' })).toThrow(
      /HEARTBEAT_INTERVAL_SEC/,
    );
  });

  it('coerces numbers and boolean flags', () => {
    const env = parseEnv({ ...base, PORT: '5001', FACE_ENROLLMENT_REQUIRED: 'false' });
    expect(env.PORT).toBe(5001);
    expect(env.FACE_ENROLLMENT_REQUIRED).toBe(false);
  });

  it('names a missing DATABASE_URL', () => {
    expect(() => parseEnv({ ...base, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it('rejects short secrets and a malformed face key', () => {
    expect(() => parseEnv({ ...base, CODE_HASH_SECRET: 'short' })).toThrow(/CODE_HASH_SECRET/);
    expect(() => parseEnv({ ...base, FACE_ENCRYPTION_KEY: 'zz'.repeat(32) })).toThrow(
      /FACE_ENCRYPTION_KEY/,
    );
  });

  it('never echoes the value of a bad variable', () => {
    let message = '';
    try {
      parseEnv({ ...base, DATABASE_URL: 'mysql://u:secret-pw@x/db', JWT_SECRET: 'tiny-secret' });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('DATABASE_URL');
    expect(message).toContain('JWT_SECRET');
    expect(message).not.toContain('secret-pw');
    expect(message).not.toContain('tiny-secret');
  });
});

describe('deployment settings (Phase 11)', () => {
  it('are optional', () => {
    const env = parseEnv({ ...base, CLIENT_IP_HEADER: '', APP_BASE_URL: '' });
    expect(env.CLIENT_IP_HEADER).toBeUndefined();
    expect(env.APP_BASE_URL).toBeUndefined();
    expect(env.WEB_DIST_DIR).toBeUndefined();
    expect(env.DOWNLOADS_DIR).toBeUndefined();
  });

  it('normalise the client IP header and the public address', () => {
    const env = parseEnv({
      ...base,
      CLIENT_IP_HEADER: 'CF-Connecting-IP',
      APP_BASE_URL: 'https://work.example.com/',
    });
    expect(env.CLIENT_IP_HEADER).toBe('cf-connecting-ip');
    expect(env.APP_BASE_URL).toBe('https://work.example.com');
    expect(parseEnv({ ...base, APP_BASE_URL: 'http://localhost:5173' }).APP_BASE_URL).toBe(
      'http://localhost:5173',
    );
  });

  it('refuse an address with a path, quotes or another scheme', () => {
    for (const bad of [
      'https://work.example.com/app',
      "https://work.example.com'; rm -rf /",
      'ftp://work.example.com',
      'work.example.com',
    ]) {
      expect(() => parseEnv({ ...base, APP_BASE_URL: bad })).toThrow(/APP_BASE_URL/);
    }
    expect(() => parseEnv({ ...base, CLIENT_IP_HEADER: 'x forwarded' })).toThrow(
      /CLIENT_IP_HEADER/,
    );
  });

  it('require https for the public address in production', () => {
    expect(() =>
      parseEnv({ ...base, NODE_ENV: 'production', APP_BASE_URL: 'http://work.example.com' }),
    ).toThrow(/APP_BASE_URL must be https/);
    expect(
      parseEnv({ ...base, NODE_ENV: 'production', APP_BASE_URL: 'https://work.example.com' })
        .APP_BASE_URL,
    ).toBe('https://work.example.com');
  });
});

describe('Web Push (VAPID) settings', () => {
  const pub = Buffer.alloc(65, 4).toString('base64url');
  const priv = Buffer.alloc(32, 7).toString('base64url');

  it('are optional; empty values count as not set', () => {
    const env = parseEnv({
      ...base,
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
      VAPID_SUBJECT: '',
    });
    expect(env.VAPID_PUBLIC_KEY).toBeUndefined();
    expect(env.VAPID_SUBJECT).toBeUndefined();
  });

  it('accept a P-256 key pair and a mailto: or https subject', () => {
    const env = parseEnv({
      ...base,
      VAPID_PUBLIC_KEY: pub,
      VAPID_PRIVATE_KEY: priv,
      VAPID_SUBJECT: 'mailto:owner@example.com',
    });
    expect(env.VAPID_PUBLIC_KEY).toBe(pub);
    expect(parseEnv({ ...base, VAPID_SUBJECT: 'https://leaderskey.example' }).VAPID_SUBJECT).toBe(
      'https://leaderskey.example',
    );
  });

  it('refuse a wrong key size or subject without echoing the key', () => {
    let message = '';
    try {
      parseEnv({ ...base, VAPID_PRIVATE_KEY: pub, VAPID_SUBJECT: 'owner@example.com' });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('VAPID_PRIVATE_KEY');
    expect(message).toContain('VAPID_SUBJECT');
    expect(message).not.toContain(pub);
  });
});

describe('LLM settings', () => {
  it('defaults to a 4B model, a 4096 context and English plain language (PRD Q8)', () => {
    expect(parseEnv(base)).toMatchObject({
      OLLAMA_BASE_URL: 'http://localhost:11434',
      OLLAMA_MODEL: 'qwen3.5:4b',
      OLLAMA_NUM_CTX: 4096,
      OLLAMA_TIMEOUT_MS: 120_000,
      PLAIN_LANGUAGE: 'english',
    });
  });

  it('accepts hinglish and rejects bad values by name', () => {
    expect(parseEnv({ ...base, PLAIN_LANGUAGE: 'hinglish' }).PLAIN_LANGUAGE).toBe('hinglish');
    expect(() => parseEnv({ ...base, PLAIN_LANGUAGE: 'french' })).toThrow(/PLAIN_LANGUAGE/);
    expect(() => parseEnv({ ...base, OLLAMA_NUM_CTX: '100' })).toThrow(/OLLAMA_NUM_CTX/);
    expect(() => parseEnv({ ...base, OLLAMA_BASE_URL: 'not a url' })).toThrow(/OLLAMA_BASE_URL/);
  });
});
