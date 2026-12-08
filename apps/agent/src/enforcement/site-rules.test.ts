import { describe, expect, it } from 'vitest';
import { SiteRules } from './site-rules';

const rules = new SiteRules(['github.com', 'vercel.app', 'Bad Entry'], ['work.example.com']);

describe('SiteRules', () => {
  it('a domain allows itself and its subdomains only', () => {
    expect(rules.check('github.com')).toEqual({ host: 'github.com', listed: true });
    expect(rules.check('api.github.com').listed).toBe(true);
    expect(rules.check('a.b.github.com').listed).toBe(true);
    expect(rules.check('evilgithub.com').listed).toBe(false);
    expect(rules.check('github.com.evil.io').listed).toBe(false);
    expect(rules.check('com').listed).toBe(false);
  });

  it('matches without case and with a trailing dot', () => {
    expect(rules.check('API.GitHub.COM.').listed).toBe(true);
  });

  it('always allows the server and the computer itself', () => {
    expect(rules.check('work.example.com').listed).toBe(true);
    for (const host of ['localhost', 'app.localhost', '127.0.0.1', '127.1.2.3', '::1', '[::1]']) {
      expect(rules.check(host).listed, host).toBe(true);
    }
    // Only that host, not its neighbours.
    expect(rules.check('other.example.com').listed).toBe(false);
  });

  it('IP addresses are not on any list unless they are the server', () => {
    expect(rules.check('140.82.112.3')).toEqual({ host: '140.82.112.3', listed: false });
    expect(rules.check('[2606:50c0::1]').listed).toBe(false);
    const lan = new SiteRules([], ['192.168.1.20']);
    expect(lan.check('192.168.1.20').listed).toBe(true);
    expect(lan.check('192.168.1.21').listed).toBe(false);
  });

  it('international names are compared as punycode', () => {
    const idn = new SiteRules(['bücher.de'], []);
    expect(idn.check('xn--bcher-kva.de').listed).toBe(true);
    expect(idn.check('www.bücher.de').listed).toBe(true);
  });

  it('a host that is not a valid name is never listed', () => {
    expect(rules.check('')).toEqual({ host: null, listed: false });
    expect(rules.check('git hub.com')).toEqual({ host: null, listed: false });
    // Rewritten by URL parsers to an IP address: refused rather than guessed.
    expect(rules.check('0x7f.1').host).toBeNull();
  });
});
