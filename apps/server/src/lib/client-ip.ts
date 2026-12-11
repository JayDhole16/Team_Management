import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

/**
 * The caller's IP for rate limits and audit rows (Phase 11).
 *
 * Behind Cloudflare Tunnel every request comes from the local cloudflared, so `request.ip` is the
 * same for everyone and the per-IP limits would act globally. Cloudflare puts the real address in
 * `CF-Connecting-IP` and overwrites any value the client sent, so with `CLIENT_IP_HEADER` set we
 * read it from there. X-Forwarded-For is not used: Cloudflare appends to a client-supplied one.
 *
 * Safe only when the server cannot be reached except through the tunnel (production publishes
 * the port on 127.0.0.1). A missing, repeated or malformed header falls back to `request.ip`.
 */
export function clientIp(
  request: Pick<FastifyRequest, 'ip' | 'headers'>,
  header: string | undefined,
): string {
  if (header === undefined) return request.ip;
  const value = request.headers[header];
  if (typeof value !== 'string') return request.ip;
  const ip = value.trim();
  return isIP(ip) === 0 ? request.ip : ip;
}
