import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_FACE_DUPLICATE_THRESHOLD,
  DEFAULT_FACE_MATCH_THRESHOLD,
  PROJECT_REQUESTS_PENDING_MAX,
  PlainLanguageSchema,
  SemverSchema,
} from '@lk/shared';
import { z } from 'zod';

const secret = z
  .string()
  .min(32, 'must be at least 32 characters (run pnpm env:setup --add-missing)');
const booleanFlag = z.enum(['true', 'false']).transform((v) => v === 'true');
/** An empty value (e.g. `VAPID_SUBJECT=` in .env) counts as not set. */
const optional = <S extends z.ZodType>(schema: S) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());
const base64url = (bytes: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/, 'must be base64url (run pnpm env:setup --add-missing)')
    .refine((v) => Buffer.from(v, 'base64url').length === bytes, `must be ${bytes} bytes`);

/** Local LLM settings. Exported on its own so scripts/llm-eval.ts can run without DB or JWT secrets. */
export const LlmEnvSchema = z.object({
  OLLAMA_BASE_URL: z.url().default('http://localhost:11434'),
  OLLAMA_MODEL: z.string().trim().min(1).default('qwen3.5:4b'),
  OLLAMA_NUM_CTX: z.coerce.number().int().min(512).max(32768).default(4096),
  /** Budget for one pipeline call, the one retry included. */
  OLLAMA_TIMEOUT_MS: z.coerce.number().int().min(5000).max(600_000).default(120_000),
  /**
   * How long Ollama keeps the model in memory after a call: -1 = until Ollama stops, or a
   * duration such as 30m or 8h. Ollama's own default (5m) meant a cold load of up to 100 s on the
   * dev laptop, longer than the timeout, after every quiet spell.
   */
  OLLAMA_KEEP_ALIVE: z
    .string()
    .trim()
    .regex(/^(-1|\d+[smh])$/, 'use -1 or a duration such as 30m or 8h')
    .default('-1'),
  /** Language of owner-facing plain text (PRD Q8: English). */
  PLAIN_LANGUAGE: PlainLanguageSchema.default('english'),
});
export type LlmEnv = z.infer<typeof LlmEnvSchema>;

const EnvSchema = LlmEnvSchema.extend({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgresql:// URL'),

  JWT_SECRET: secret,
  REFRESH_TOKEN_SECRET: secret,
  CODE_HASH_SECRET: secret,
  FACE_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'must be 64 hex characters (32 bytes)'),

  ACCESS_TOKEN_TTL_MIN: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  REGISTRATION_WINDOW_MIN: z.coerce.number().int().min(5).max(120).default(30),
  /** Registration needs the face scan (Phase 9). */
  FACE_ENROLLMENT_REQUIRED: booleanFlag.default(true),
  /** Normalised face distance at or below which the agent's check counts as a match. */
  FACE_MATCH_THRESHOLD: z.coerce.number().min(0.1).max(1.5).default(DEFAULT_FACE_MATCH_THRESHOLD),
  /** A new face this close to another active employee's is rejected as a duplicate. */
  FACE_DUPLICATE_THRESHOLD: z.coerce
    .number()
    .min(0.1)
    .max(1.5)
    .default(DEFAULT_FACE_DUPLICATE_THRESHOLD),
  /** Average CPU over 2 min that counts as background work (renders, exports; PRD Q7). */
  IDLE_CPU_PERCENT: z.coerce.number().int().min(5).max(100).default(40),
  CLAIM_GLOBAL_FAILURE_CAP: z.coerce.number().int().min(10).default(50),
  /** Project requests one client may have waiting for the owner's answer (Phase 19). */
  CLIENT_PENDING_REQUESTS_MAX: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(PROJECT_REQUESTS_PENDING_MAX),
  /** A session whose agent goes silent this long is closed at its last heartbeat (PRD: 3 min). */
  SESSION_AUTOCLOSE_AFTER_SEC: z.coerce.number().int().min(60).max(3600).default(180),
  /** A session that never got an agent heartbeat is closed this many hours after it started. */
  SESSION_NO_HEARTBEAT_MAX_HOURS: z.coerce.number().int().min(1).max(24).default(12),
  /**
   * Phase 16, development and tests only: the working-day rule times (break lengths, the 5 min
   * grace, 8 h and 9 h) are divided by this, so a tester need not wait 9 hours. Must be 1 in
   * production.
   */
  WORKDAY_TEST_SCALE: z.coerce.number().int().min(1).max(3600).default(1),
  /** Desktop agent heartbeat period (PRD A-2: 30 s). Well below the auto-close time. */
  HEARTBEAT_INTERVAL_SEC: z.coerce.number().int().min(10).max(60).default(30),
  /** An agent's sign-in ends after this many days without contact (sliding). */
  DEVICE_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /** Agents older than this are refused (ARCHITECTURE section 13, point 8). */
  AGENT_MIN_VERSION: SemverSchema.default('0.0.0'),
  /**
   * Fastify's trustProxy (X-Forwarded-For, X-Forwarded-Host). Leave false behind Cloudflare
   * Tunnel: use CLIENT_IP_HEADER there instead (Phase 11).
   */
  TRUST_PROXY: booleanFlag.default(false),
  /**
   * Header that carries the real client IP, set by the tunnel in front of the server and never
   * by the client (Cloudflare: `cf-connecting-ip`). Rate limits use it. Only safe when every
   * request reaches the server through that tunnel (production publishes the port on 127.0.0.1).
   */
  CLIENT_IP_HEADER: optional(
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]+$/, 'must be a header name such as cf-connecting-ip'),
  ),
  /**
   * The public address everyone uses (production: https://work.<client-domain>). Filled into the
   * agent install scripts. Scheme, host and optional port only; a trailing slash is dropped.
   */
  APP_BASE_URL: optional(
    z
      .string()
      .trim()
      .regex(
        /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?\/?$/,
        'must be like https://work.example.com (no path)',
      )
      .transform((v) => v.replace(/\/$/, '')),
  ),
  /** Production: the built web app (apps/web/dist) the server serves. Unset in development. */
  WEB_DIST_DIR: optional(z.string().trim().min(1)),
  /** Folder with the agent installers and downloads.json (deploy/downloads, Phase 11). */
  DOWNLOADS_DIR: optional(z.string().trim().min(1)),
  /** Web Push (PRD O-14). Push is on only when all three are set (pnpm env:setup makes the
   *  keys; the subject is `mailto:<owner email>`). */
  VAPID_PUBLIC_KEY: optional(base64url(65)),
  VAPID_PRIVATE_KEY: optional(base64url(32)),
  VAPID_SUBJECT: optional(
    z.string().regex(/^(mailto:\S+@\S+|https:\/\/\S+)$/, 'must be mailto:<email> or an https URL'),
  ),
});
export type Env = z.infer<typeof EnvSchema>;

/** Validates env vars. Error messages name the variable but never echo its value. */
function parseWith<S extends z.ZodType>(schema: S, source: Record<string, string | undefined>) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration (check .env): ${problems}`);
  }
  return result.data as z.infer<S>;
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const env = parseWith(EnvSchema, source);
  if (env.NODE_ENV === 'production' && env.WORKDAY_TEST_SCALE !== 1) {
    throw new Error(
      'Invalid environment configuration (check .env): WORKDAY_TEST_SCALE must be 1 in production',
    );
  }
  if (env.NODE_ENV === 'production' && env.APP_BASE_URL?.startsWith('http://')) {
    throw new Error(
      'Invalid environment configuration (check .env): APP_BASE_URL must be https in production',
    );
  }
  return env;
}

/** Path of the single .env at the repo root. */
export const ROOT_ENV_PATH = fileURLToPath(new URL('../../../../.env', import.meta.url));

/** Loads the repo-root .env (if present; real env vars win) and validates it. */
export function loadEnv(): Env {
  if (existsSync(ROOT_ENV_PATH)) process.loadEnvFile(ROOT_ENV_PATH);
  return parseEnv(process.env);
}

/** Only the LLM settings (for scripts that do not need the database or secrets). */
export function loadLlmEnv(): LlmEnv {
  if (existsSync(ROOT_ENV_PATH)) process.loadEnvFile(ROOT_ENV_PATH);
  return parseWith(LlmEnvSchema, process.env);
}
