import { z } from 'zod';
import type { RunCommand } from '../os/types';
import { parseScutilProxy, proxyPointsAt } from './mac-parse';
import { ProxyRefusedError, type SystemProxy } from './system-proxy';

const NETWORKSETUP = '/usr/sbin/networksetup';

/** `networksetup -listallnetworkservices`: enabled services ("*" marks a disabled one). */
export function parseNetworkServices(out: string): string[] {
  return out
    .split('\n')
    .slice(1) // "An asterisk (*) denotes that a network service is disabled."
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim() !== '' && !l.startsWith('*'))
    .slice(0, 50);
}

const WebProxySchema = z.object({
  enabled: z.boolean(),
  server: z.string().max(255),
  port: z.number().int().min(0).max(65535),
});
type WebProxy = z.infer<typeof WebProxySchema>;

/** `networksetup -getwebproxy` / `-getsecurewebproxy`. */
export function parseWebProxy(out: string): WebProxy {
  const server = /^Server: ?(.*)$/m.exec(out)?.[1]?.trim() ?? '';
  const port = Number(/^Port: ?(\d+)/m.exec(out)?.[1] ?? '0');
  return {
    enabled: /^Enabled: Yes\s*$/m.test(out),
    server: server.slice(0, 255),
    port: Number.isInteger(port) && port <= 65535 ? port : 0,
  };
}

/** `networksetup -getautoproxyurl`: on or off (the URL itself is left as it is). */
export function parseAutoProxyEnabled(out: string): boolean {
  return /^Enabled: Yes\s*$/m.test(out);
}

/** `networksetup -getproxyautodiscovery`. */
export function parseAutoDiscovery(out: string): boolean {
  return /Auto Proxy Discovery: On/i.test(out);
}

const pointsAt = (p: WebProxy, port: number) =>
  p.enabled && p.server === '127.0.0.1' && p.port === port;

/** The same setting (server and port only count while it is on). */
const sameProxy = (a: WebProxy, b: WebProxy) =>
  a.enabled === b.enabled && (!a.enabled || (a.server === b.server && a.port === b.port));

const ServiceBackupSchema = z.object({
  service: z.string().min(1).max(200),
  web: WebProxySchema,
  secure: WebProxySchema,
  autoProxy: z.boolean(),
  autoDiscovery: z.boolean(),
});
export const MacProxyBackupSchema = z.object({ services: z.array(ServiceBackupSchema).max(50) });
export type MacProxyBackup = z.infer<typeof MacProxyBackupSchema>;

/**
 * Puts the web proxies back when the agent dies: it waits on stdin, and "done" means the agent
 * already did it. Arguments: the port, then 9 per service (name, web on/server/port, secure
 * web on/server/port, setup script on, auto-discovery on). Only services whose proxies still
 * point at 127.0.0.1:port are touched.
 */
export const MAC_WATCHDOG_SCRIPT = `PATH=/usr/bin:/bin:/usr/sbin:/sbin
IFS= read -r line
[ "$line" = done ] && exit 0
port="$1"; shift
ns=/usr/sbin/networksetup
ours() { printf '%s\\n' "$1" | /usr/bin/grep -q '^Enabled: Yes' && printf '%s\\n' "$1" | /usr/bin/grep -qx 'Server: 127.0.0.1' && printf '%s\\n' "$1" | /usr/bin/grep -qx "Port: $port"; }
while [ "$#" -ge 9 ]; do
  svc="$1"; we="$2"; ws="$3"; wp="$4"; se="$5"; ss="$6"; sp="$7"; ap="$8"; ad="$9"; shift 9
  t=0
  if ours "$($ns -getwebproxy "$svc" 2>/dev/null)"; then
    t=1
    if [ "$we" = 1 ]; then $ns -setwebproxy "$svc" "$ws" "$wp"; else $ns -setwebproxystate "$svc" off; fi
  fi
  if ours "$($ns -getsecurewebproxy "$svc" 2>/dev/null)"; then
    t=1
    if [ "$se" = 1 ]; then $ns -setsecurewebproxy "$svc" "$ss" "$sp"; else $ns -setsecurewebproxystate "$svc" off; fi
  fi
  if [ "$t" = 1 ] && [ "$ap" = 1 ]; then $ns -setautoproxystate "$svc" on; fi
  if [ "$t" = 1 ] && [ "$ad" = 1 ]; then $ns -setproxyautodiscovery "$svc" on; fi
done
`;

/**
 * The watchdog's arguments for every service the agent changes. A service without a saved copy
 * (no backup: the settings already pointed at the filter) gets its proxies turned off.
 */
export function watchdogArgs(
  port: number,
  services: readonly string[],
  backup: MacProxyBackup | null,
): string[] {
  const args = [String(port)];
  for (const service of services) {
    const s = backup?.services.find((b) => b.service === service);
    args.push(
      service,
      s?.web.enabled ? '1' : '0',
      s?.web.server || '-',
      String(s?.web.port ?? 0),
      s?.secure.enabled ? '1' : '0',
      s?.secure.server || '-',
      String(s?.secure.port ?? 0),
      s?.autoProxy ? '1' : '0',
      s?.autoDiscovery ? '1' : '0',
    );
  }
  return args;
}

export interface WatchdogChild {
  /** The agent restored the settings itself: the watchdog exits without doing anything. */
  done(): void;
}

/** The refusal networksetup prints for an account that is not an admin. */
const REFUSED_RE = /admin|authoriz|privilege|password|not permitted/i;

/**
 * A personal Mac (Phase 10b, best effort): networksetup as the employee on every enabled
 * network service. macOS lets only admin accounts do this; for others it is refused and the
 * owner is told (PROXY_NOT_SET) while app checks go on.
 */
export class MacSystemProxy implements SystemProxy {
  private watchdog: WatchdogChild | null = null;

  constructor(
    private readonly deps: {
      run: RunCommand;
      spawnWatchdog: (args: string[]) => WatchdogChild;
    },
  ) {}

  private async services(): Promise<string[]> {
    return parseNetworkServices(await this.deps.run(NETWORKSETUP, ['-listallnetworkservices']));
  }

  async backup(port: number): Promise<MacProxyBackup | null> {
    const services: MacProxyBackup['services'] = [];
    let anyOurs = false;
    for (const service of await this.services()) {
      const web = parseWebProxy(await this.deps.run(NETWORKSETUP, ['-getwebproxy', service]));
      const secure = parseWebProxy(
        await this.deps.run(NETWORKSETUP, ['-getsecurewebproxy', service]),
      );
      if (pointsAt(web, port) || pointsAt(secure, port)) anyOurs = true;
      services.push({
        service,
        web,
        secure,
        autoProxy: parseAutoProxyEnabled(
          await this.deps.run(NETWORKSETUP, ['-getautoproxyurl', service]),
        ),
        autoDiscovery: parseAutoDiscovery(
          await this.deps.run(NETWORKSETUP, ['-getproxyautodiscovery', service]),
        ),
      });
    }
    // Left over from a crash: putting "back" would keep pointing at the filter.
    return anyOurs ? null : { services };
  }

  async set(port: number, backup: unknown): Promise<void> {
    const saved = MacProxyBackupSchema.nullable().catch(null).parse(backup);
    const p = String(port);
    try {
      const services = await this.services();
      this.watchdog?.done();
      this.watchdog = this.deps.spawnWatchdog(watchdogArgs(port, services, saved));
      for (const service of services) {
        await this.deps.run(NETWORKSETUP, ['-setwebproxy', service, '127.0.0.1', p]);
        await this.deps.run(NETWORKSETUP, ['-setsecurewebproxy', service, '127.0.0.1', p]);
        const was = saved?.services.find((s) => s.service === service);
        // A setup script or auto-discovery would be used before the web proxy.
        if (!was || was.autoProxy) {
          await this.deps.run(NETWORKSETUP, ['-setautoproxystate', service, 'off']);
        }
        if (!was || was.autoDiscovery) {
          await this.deps.run(NETWORKSETUP, ['-setproxyautodiscovery', service, 'off']);
        }
      }
    } catch (err) {
      const text = `${String((err as { stdout?: unknown } | null)?.stdout ?? '')} ${
        (err as Error | null)?.message ?? ''
      }`;
      if (REFUSED_RE.test(text)) throw new ProxyRefusedError('networksetup refused');
      throw err;
    }
  }

  async restore(port: number, backup: unknown): Promise<void> {
    const saved = MacProxyBackupSchema.nullable().catch(null).parse(backup);
    for (const service of await this.services()) {
      const was = saved?.services.find((s) => s.service === service);
      let touched = false;
      const web = parseWebProxy(await this.deps.run(NETWORKSETUP, ['-getwebproxy', service]));
      if (pointsAt(web, port)) {
        touched = true;
        await this.deps.run(
          NETWORKSETUP,
          was?.web.enabled && was.web.server
            ? ['-setwebproxy', service, was.web.server, String(was.web.port)]
            : ['-setwebproxystate', service, 'off'],
        );
      }
      const secure = parseWebProxy(
        await this.deps.run(NETWORKSETUP, ['-getsecurewebproxy', service]),
      );
      if (pointsAt(secure, port)) {
        touched = true;
        await this.deps.run(
          NETWORKSETUP,
          was?.secure.enabled && was.secure.server
            ? ['-setsecurewebproxy', service, was.secure.server, String(was.secure.port)]
            : ['-setsecurewebproxystate', service, 'off'],
        );
      }
      // What the agent turned off comes back on where it put the proxies back just now, or
      // where they already match the saved copy (put back by the watchdog or the emergency
      // script). Proxies someone else changed meanwhile are left alone, and so is this.
      const putBack =
        touched || (was !== undefined && sameProxy(web, was.web) && sameProxy(secure, was.secure));
      if (putBack && was?.autoProxy) {
        await this.deps.run(NETWORKSETUP, ['-setautoproxystate', service, 'on']);
      }
      if (putBack && was?.autoDiscovery) {
        await this.deps.run(NETWORKSETUP, ['-setproxyautodiscovery', service, 'on']);
      }
    }
    this.watchdog?.done();
    this.watchdog = null;
  }

  async inUse(port: number): Promise<boolean | null> {
    try {
      const settings = parseScutilProxy(await this.deps.run('/usr/sbin/scutil', ['--proxy']));
      return settings.known ? proxyPointsAt(settings, port) : null;
    } catch {
      return null;
    }
  }
}
