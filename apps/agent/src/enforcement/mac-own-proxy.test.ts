import { describe, expect, it } from 'vitest';
import {
  MAC_WATCHDOG_SCRIPT,
  MacSystemProxy,
  parseAutoDiscovery,
  parseAutoProxyEnabled,
  parseNetworkServices,
  parseWebProxy,
  watchdogArgs,
} from './mac-own-proxy';
import { ProxyRefusedError } from './system-proxy';

const SERVICES = `An asterisk (*) denotes that a network service is disabled.
Wi-Fi
USB 10/100/1000 LAN
*Thunderbolt Bridge
`;
const off = 'Enabled: No\nServer: \nPort: 0\nAuthenticated Proxy Enabled: 0\n';
const ours = 'Enabled: Yes\nServer: 127.0.0.1\nPort: 28100\nAuthenticated Proxy Enabled: 0\n';

/** networksetup as a table of settings per service. */
function fakeMac(refuse = false) {
  const settings: Record<string, Record<string, string>> = {
    'Wi-Fi': {
      web: off,
      secure: off,
      auto: 'URL: (null)\nEnabled: No\n',
      disc: 'Auto Proxy Discovery: On\n',
    },
    'USB 10/100/1000 LAN': {
      web: 'Enabled: Yes\nServer: proxy.office\nPort: 8080\n',
      secure: off,
      auto: 'URL: http://x/p.pac\nEnabled: Yes\n',
      disc: 'Auto Proxy Discovery: Off\n',
    },
  };
  const calls: string[][] = [];
  const watchdogs: { args: string[]; done: boolean }[] = [];
  const run = async (file: string, args: readonly string[]) => {
    calls.push([file, ...args]);
    const [cmd, svc = '', a, b] = args;
    const s = settings[svc];
    switch (cmd) {
      case '-listallnetworkservices':
        return SERVICES;
      case '-getwebproxy':
        return s?.web ?? '';
      case '-getsecurewebproxy':
        return s?.secure ?? '';
      case '-getautoproxyurl':
        return s?.auto ?? '';
      case '-getproxyautodiscovery':
        return s?.disc ?? '';
    }
    if (refuse) {
      throw Object.assign(new Error('Command failed'), {
        stdout: '** Error: Command requires admin privileges.',
      });
    }
    if (!s) throw new Error('unknown service');
    if (cmd === '-setwebproxy') s.web = `Enabled: Yes\nServer: ${a}\nPort: ${b}\n`;
    if (cmd === '-setsecurewebproxy') s.secure = `Enabled: Yes\nServer: ${a}\nPort: ${b}\n`;
    if (cmd === '-setwebproxystate') s.web = off;
    if (cmd === '-setsecurewebproxystate') s.secure = off;
    if (cmd === '-setautoproxystate') s.auto = `URL: x\nEnabled: ${a === 'on' ? 'Yes' : 'No'}\n`;
    if (cmd === '-setproxyautodiscovery')
      s.disc = `Auto Proxy Discovery: ${a === 'on' ? 'On' : 'Off'}\n`;
    return '';
  };
  const system = new MacSystemProxy({
    run,
    spawnWatchdog: (args) => {
      const w = { args, done: false };
      watchdogs.push(w);
      return { done: () => (w.done = true) };
    },
  });
  return { system, settings, calls, watchdogs };
}

describe('personal Mac proxy (networksetup)', () => {
  it('parses networksetup output', () => {
    expect(parseNetworkServices(SERVICES)).toEqual(['Wi-Fi', 'USB 10/100/1000 LAN']);
    expect(parseWebProxy(ours)).toEqual({ enabled: true, server: '127.0.0.1', port: 28100 });
    expect(parseWebProxy(off)).toEqual({ enabled: false, server: '', port: 0 });
    expect(parseAutoProxyEnabled('URL: http://x\nEnabled: Yes\n')).toBe(true);
    expect(parseAutoDiscovery('Auto Proxy Discovery: Off')).toBe(false);
  });

  it('sets every enabled service, then puts back exactly what was there', async () => {
    const t = fakeMac();
    const before = structuredClone(t.settings);
    const backup = await t.system.backup(28100);
    await t.system.set(28100, backup);
    expect(t.settings['Wi-Fi']?.web).toContain('Server: 127.0.0.1');
    expect(t.settings['USB 10/100/1000 LAN']?.secure).toContain('Port: 28100');
    expect(t.settings['USB 10/100/1000 LAN']?.auto).toContain('Enabled: No');
    expect(t.settings['Wi-Fi']?.disc).toContain('Off');
    expect(t.watchdogs[0]?.args).toEqual([
      '28100',
      'Wi-Fi',
      '0',
      '-',
      '0',
      '0',
      '-',
      '0',
      '0',
      '1',
      'USB 10/100/1000 LAN',
      '1',
      'proxy.office',
      '8080',
      '0',
      '-',
      '0',
      '1',
      '0',
    ]);
    // Full paths only.
    expect(t.calls.every(([file]) => file === '/usr/sbin/networksetup')).toBe(true);

    await t.system.restore(28100, backup);
    expect(parseWebProxy(t.settings['Wi-Fi']?.web ?? '')).toMatchObject({ enabled: false });
    expect(parseWebProxy(t.settings['USB 10/100/1000 LAN']?.web ?? '')).toEqual({
      enabled: true,
      server: 'proxy.office',
      port: 8080,
    });
    expect(t.settings['USB 10/100/1000 LAN']?.auto).toContain('Enabled: Yes');
    expect(t.settings['Wi-Fi']?.disc).toBe(before['Wi-Fi']?.disc);
    expect(t.watchdogs[0]?.done).toBe(true);
  });

  it('settings someone else changed meanwhile are left alone', async () => {
    const t = fakeMac();
    const backup = await t.system.backup(28100);
    await t.system.set(28100, backup);
    const wifi = t.settings['Wi-Fi'];
    if (!wifi) throw new Error('no Wi-Fi');
    wifi.web = 'Enabled: Yes\nServer: mine\nPort: 3128\n';
    wifi.secure = 'Enabled: Yes\nServer: mine\nPort: 3128\n';
    await t.system.restore(28100, backup);
    expect(wifi.web).toContain('Server: mine');
    expect(wifi.disc).toContain('Off'); // not touched either: the settings were not ours
  });

  it('after the watchdog put the proxies back, the next start turns auto-discovery on again', async () => {
    const t = fakeMac();
    const backup = await t.system.backup(28100);
    await t.system.set(28100, backup);
    // What the watchdog does when the agent dies: only the web proxies.
    const wifi = t.settings['Wi-Fi'];
    if (!wifi) throw new Error('no Wi-Fi');
    wifi.web = off;
    wifi.secure = off;
    await t.system.restore(28100, backup);
    expect(wifi.disc).toContain('On');
  });

  it('a backup is never taken from settings that already point at the filter', async () => {
    const t = fakeMac();
    const wifi = t.settings['Wi-Fi'];
    if (wifi) wifi.web = ours;
    expect(await t.system.backup(28100)).toBeNull();
  });

  it('a standard account is refused', async () => {
    const t = fakeMac(true);
    const backup = await t.system.backup(28100);
    await expect(t.system.set(28100, backup)).rejects.toBeInstanceOf(ProxyRefusedError);
  });

  it('the watchdog script uses full paths and only touches proxies on 127.0.0.1:port', () => {
    expect(MAC_WATCHDOG_SCRIPT).toContain('ns=/usr/sbin/networksetup');
    expect(MAC_WATCHDOG_SCRIPT).toContain("grep -qx 'Server: 127.0.0.1'");
    expect(MAC_WATCHDOG_SCRIPT).toContain('[ "$line" = done ] && exit 0');
    expect(MAC_WATCHDOG_SCRIPT).toContain('$ns -setproxyautodiscovery "$svc" on');
    // No saved copy (the settings already pointed at the filter): every service is turned off.
    expect(watchdogArgs(28100, ['Wi-Fi'], null)).toEqual([
      '28100',
      'Wi-Fi',
      '0',
      '-',
      '0',
      '0',
      '-',
      '0',
      '0',
      '0',
    ]);
  });
});
