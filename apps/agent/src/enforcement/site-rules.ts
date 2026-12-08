import { isIpLiteral, normalizeDomain, normalizeHost } from '@lk/shared';

/** The computer itself: always allowed (the browser normally skips the proxy for these). */
function isLoopback(host: string): boolean {
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    host === '::1' ||
    host === '[::1]'
  );
}

/** "[::1]" and "::1" are the same address. */
const unbracket = (host: string) =>
  host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;

export interface SiteCheck {
  /** The host as matched (lowercase, punycode), or null when it is not a valid host name. */
  host: string | null;
  /** On the list, or always allowed. */
  listed: boolean;
}

/**
 * Which websites are on the list. A domain entry also allows its subdomains (`github.com`
 * allows `api.github.com`, never `evilgithub.com`). IP addresses are not on any list, except the
 * server's own address. Lookups walk the host's parent domains in a Set, so a long list is cheap.
 */
export class SiteRules {
  private readonly domains: Set<string>;
  private readonly always: Set<string>;

  /** `alwaysHosts`: the Leaders Key server and dashboard host names. */
  constructor(domains: readonly string[], alwaysHosts: readonly string[]) {
    this.domains = new Set(
      domains.map((d) => normalizeDomain(d)).filter((d): d is string => d !== null),
    );
    this.always = new Set(
      alwaysHosts
        .map((h) => normalizeHost(unbracket(h)))
        .filter((h): h is string => h !== null)
        .map(unbracket),
    );
  }

  check(rawHost: string): SiteCheck {
    const host = normalizeHost(unbracket(rawHost.trim()));
    if (!host) return { host: null, listed: false };
    const bare = unbracket(host);
    if (isLoopback(bare) || this.always.has(bare)) return { host: bare, listed: true };
    if (isIpLiteral(bare)) return { host: bare, listed: false };
    // api.github.com, then github.com, then com.
    for (let suffix = bare; ;) {
      if (this.domains.has(suffix)) return { host: bare, listed: true };
      const dot = suffix.indexOf('.');
      if (dot === -1) return { host: bare, listed: false };
      suffix = suffix.slice(dot + 1);
    }
  }
}
