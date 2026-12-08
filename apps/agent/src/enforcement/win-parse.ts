import { z } from 'zod';

/** WinINET proxy flags (INTERNET_PER_CONN_FLAGS). */
export const WIN_PROXY_DIRECT = 1;
export const WIN_PROXY_MANUAL = 2;
export const WIN_PROXY_SCRIPT = 4;
export const WIN_PROXY_AUTO_DETECT = 8;

/** Local addresses never go through the filter (and never loop back into it). */
export const WIN_BYPASS = '<local>;localhost;127.0.0.1;[::1]';

/** The current user's proxy settings for the LAN connection, as the helper reads them. */
export const WinProxySchema = z.object({
  flags: z.number().int().min(0).max(0xffff),
  server: z.string().max(2000).nullable(),
  bypass: z.string().max(4000).nullable(),
  autoConfigUrl: z.string().max(2000).nullable(),
});
export type WinProxy = z.infer<typeof WinProxySchema>;

/**
 * The settings send web traffic to the filter on this port. Same rule as Test-LkOurs in
 * win-helper.ps1 and scripts/win-unblock.ps1: the manual proxy is on and every entry of the
 * server list ("127.0.0.1:28100" or "http=…;https=…") is 127.0.0.1:port.
 */
export function winProxyIsOurs(p: WinProxy, port: number): boolean {
  if ((p.flags & WIN_PROXY_MANUAL) === 0 || !p.server) return false;
  let seen = false;
  for (const part of p.server.split(';')) {
    let target = part.trim();
    if (target === '') continue;
    const eq = target.indexOf('=');
    if (eq >= 0) target = target.slice(eq + 1).trim();
    if (target.replace(/^https?:\/\//i, '') !== `127.0.0.1:${port}`) return false;
    seen = true;
  }
  return seen;
}

/**
 * Browsers actually use the filter: ours, and neither a setup script nor automatic detection
 * (which Windows tries before the manual proxy) is turned on.
 */
export function winProxyInUse(p: WinProxy, port: number): boolean {
  return winProxyIsOurs(p, port) && (p.flags & (WIN_PROXY_SCRIPT | WIN_PROXY_AUTO_DETECT)) === 0;
}

/**
 * Chromium-based programs (Chrome, Edge, Electron apps) told to skip the system proxy. Windows
 * programs also take "-switch" and "/switch", and switch names in any case.
 */
export const WIN_PROXY_SWITCH_RE =
  /(?:^|[\s"])(?:--|-|\/)(?:no-proxy-server|proxy-server|proxy-pac-url|proxy-auto-detect|proxy-bypass-list)(?:[=\s"]|$)/i;

export const WinAppsSchema = z
  .array(
    z.object({
      pid: z.number().int().positive(),
      path: z.string().min(3).max(1024),
    }),
  )
  .max(2000);

export const WinSignersSchema = z
  .array(
    z.object({
      path: z.string(),
      publisher: z.string().max(1000).nullable(),
      failed: z.boolean(),
    }),
  )
  .max(100);

export const WinPidsSchema = z.array(z.number().int().positive()).max(2000);

/** A line from the helper: "LK1 " and JSON. Anything else it prints is ignored. */
export const HelperLineSchema = z.union([
  z.object({ ready: z.literal(true), pid: z.number().int().optional() }),
  z.object({ id: z.number().int(), ok: z.literal(true), data: z.unknown() }),
  z.object({ id: z.number().int(), ok: z.literal(false), error: z.string().optional() }),
]);
export type HelperLine = z.infer<typeof HelperLineSchema>;

export function parseHelperLine(line: string): HelperLine | null {
  const text = line.replace(/\r$/, '');
  if (!text.startsWith('LK1 ')) return null;
  try {
    const parsed = HelperLineSchema.safeParse(JSON.parse(text.slice(4)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Lowercase full path, the key one program is grouped under (Windows paths ignore case). */
export const winPathKey = (path: string): string => path.toLowerCase();

/** "code.exe" from "C:\…\Code.exe". */
export function exeOf(path: string): string {
  return path.slice(path.search(/[^\\/]*$/)).toLowerCase();
}
