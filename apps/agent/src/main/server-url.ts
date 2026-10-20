import { isIP } from 'node:net';

/** Private LAN ranges (the dev MacBook talks to the dev laptop over Wi-Fi, docs/DEV_ENVIRONMENT.md). */
function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  const [a = -1, b = -1] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isLocalHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '');
  return h === 'localhost' || h === '::1' || (isIP(h) === 4 && h.startsWith('127.'));
}

/**
 * The server address baked into the agent. HTTPS everywhere. Plain http only when allowed
 * (development runs, and test builds made with AGENT_ALLOW_HTTP=1) and only for this computer
 * or a private LAN address. Returns the cleaned origin (no path, no trailing slash), or throws
 * with a readable reason.
 */
export function validateServerUrl(raw: string, options: { allowHttp: boolean }): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Server address is not a valid URL: ${raw}`);
  }
  if (url.username || url.password) throw new Error('Server address must not contain a login');
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol !== 'http:' || !options.allowHttp) {
    throw new Error('Server address must start with https://');
  }
  const host = url.hostname;
  const plainIp = isIP(host) === 4 && isPrivateIpv4(host);
  if (!isLocalHost(host) && !plainIp) {
    throw new Error('Plain http is only allowed for localhost or a private LAN address; use https');
  }
  return url.origin;
}
