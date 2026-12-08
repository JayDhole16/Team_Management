/** A program of this macOS account that runs from inside an .app bundle. */
export interface GuardProcess {
  pid: number;
  /** The outermost .app folder, e.g. /Applications/Google Chrome.app (also for its helpers). */
  bundlePath: string;
  /** The bundle's own program (Contents/MacOS), not a helper nested inside it. */
  main?: boolean;
  /** A main program started with its own proxy switches (e.g. Chrome --no-proxy-server). */
  proxyFlags?: boolean;
}

/** The outermost "….app" folder of an executable path, or null when it is not inside one. */
export function outerBundle(execPath: string): string | null {
  if (!execPath.startsWith('/') || /\/\.\.?(\/|$)/.test(execPath)) return null;
  const at = execPath.search(/\.app\//i);
  return at === -1 ? null : execPath.slice(0, at + 4);
}

/**
 * Parses `ps -xo pid=,comm=` (this account's processes only; `comm` is the executable path).
 * Unlike the idle check's parser, helpers nested inside another bundle are kept and counted
 * with their outermost bundle, so an app hidden inside another folder's bundle is still seen.
 */
export function parseGuardPs(output: string): GuardProcess[] {
  const out: GuardProcess[] = [];
  for (const line of output.split('\n')) {
    const m = /^\s*(\d+)\s+(\/.*?)\s*$/.exec(line);
    if (!m?.[1] || !m[2]) continue;
    const bundlePath = outerBundle(m[2]);
    if (!bundlePath) continue;
    const rest = m[2].slice(bundlePath.length);
    const main = rest.startsWith('/Contents/MacOS/') && !/\.app\//i.test(rest);
    out.push({ pid: Number(m[1]), bundlePath, main });
  }
  return out;
}

/** Switches that make a Chromium or Electron app ignore the Mac's proxy settings. */
const PROXY_SWITCH_RE =
  /(?:^|\s)--(?:no-proxy-server|proxy-server|proxy-pac-url|proxy-auto-detect|proxy-bypass-list)(?:[=\s]|$)/;

/**
 * Parses `ps -xwwo pid=,args=`: the pids whose command line has one of those switches. Nothing
 * else of the command line is kept.
 */
export function parseProxyFlagPids(output: string): Set<number> {
  const out = new Set<number>();
  for (const line of output.split('\n')) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m?.[1] && m[2] !== undefined && PROXY_SWITCH_RE.test(m[2])) out.add(Number(m[1]));
  }
  return out;
}

/** The Mac's proxy settings for the current network, from `scutil --proxy`. */
export interface ProxySettings {
  httpEnabled: boolean;
  httpHost: string | null;
  httpPort: number | null;
  httpsEnabled: boolean;
  httpsHost: string | null;
  httpsPort: number | null;
  /** A PAC file or auto-discovery would override the fixed proxy. */
  autoConfig: boolean;
  /** The output has web proxy keys at all. Without a network (asleep, Wi-Fi reconnecting) it
   *  has none: that reading says nothing about tampering. */
  known: boolean;
}

/** Parses the `<dictionary> { Key : value … }` output of `scutil --proxy` (top-level keys). */
export function parseScutilProxy(output: string): ProxySettings {
  const values = new Map<string, string>();
  let depth = 0;
  for (const raw of output.split('\n')) {
    const line = raw.trim();
    if (line.endsWith('{')) {
      depth += 1;
      // A key whose value is a nested dictionary or array (ExceptionsList): skip its contents.
      continue;
    }
    if (line === '}') {
      depth -= 1;
      continue;
    }
    if (depth !== 1) continue;
    const m = /^([A-Za-z0-9]+)\s*:\s*(.*)$/.exec(line);
    if (m?.[1] && m[2] !== undefined) values.set(m[1], m[2]);
  }
  const num = (key: string) => {
    const v = values.get(key);
    return v !== undefined && /^\d{1,5}$/.test(v) ? Number(v) : null;
  };
  const on = (key: string) => values.get(key) === '1';
  return {
    httpEnabled: on('HTTPEnable'),
    httpHost: values.get('HTTPProxy') ?? null,
    httpPort: num('HTTPPort'),
    httpsEnabled: on('HTTPSEnable'),
    httpsHost: values.get('HTTPSProxy') ?? null,
    httpsPort: num('HTTPSPort'),
    autoConfig: on('ProxyAutoConfigEnable') || on('ProxyAutoDiscoveryEnable'),
    known: values.has('HTTPEnable') || values.has('HTTPSEnable'),
  };
}

/** Web and secure-web proxy both point at the agent, and nothing overrides them. */
export function proxyPointsAt(s: ProxySettings, port: number): boolean {
  const local = (h: string | null) => h === '127.0.0.1' || h === 'localhost';
  return (
    s.httpEnabled &&
    s.httpsEnabled &&
    local(s.httpHost) &&
    local(s.httpsHost) &&
    s.httpPort === port &&
    s.httpsPort === port &&
    !s.autoConfig
  );
}

/** `plutil -extract LSBackgroundOnly raw` prints true / 1 / YES for a background-only app. */
export const isTrueish = (raw: string): boolean => /^(true|1|yes)$/i.test(raw.trim());
