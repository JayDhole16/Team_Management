import { describe, expect, it } from 'vitest';
import {
  isTrueish,
  outerBundle,
  parseGuardPs,
  parseProxyFlagPids,
  parseScutilProxy,
  proxyPointsAt,
} from './mac-parse';

/** Recorded on macOS 15 (trimmed). */
const PS = `  412 /System/Library/CoreServices/Finder.app/Contents/MacOS/Finder
  430 /usr/libexec/trustd
  501 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome
  502 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/131.0/Helpers/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer)
  610 /Users/neha/Downloads/Hidden.app/Contents/Resources/Spotify.app/Contents/MacOS/Spotify
  700 /Users/neha/Applications/../Games.app/Contents/MacOS/Games
  711 -zsh
`;

const SCUTIL_OK = `<dictionary> {
  ExceptionsList : <array> {
    0 : localhost
    1 : 127.0.0.1
  }
  FTPPassive : 1
  HTTPEnable : 1
  HTTPPort : 28100
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 28100
  HTTPSProxy : 127.0.0.1
  ProxyAutoConfigEnable : 0
}
`;

const SCUTIL_OFF = `<dictionary> {
  ExceptionsList : <array> {
    0 : *.local
    1 : 169.254/16
  }
  FTPPassive : 1
  HTTPEnable : 0
  HTTPSEnable : 0
}
`;

describe('parseGuardPs', () => {
  it('keeps app processes with their outermost bundle, helpers included', () => {
    expect(parseGuardPs(PS)).toEqual([
      { pid: 412, bundlePath: '/System/Library/CoreServices/Finder.app', main: true },
      { pid: 501, bundlePath: '/Applications/Google Chrome.app', main: true },
      // A helper nested inside the bundle is not its main program.
      { pid: 502, bundlePath: '/Applications/Google Chrome.app', main: false },
      // An app hidden inside another bundle counts as that outer bundle.
      { pid: 610, bundlePath: '/Users/neha/Downloads/Hidden.app', main: false },
    ]);
  });

  it('ignores paths with .. and relative names', () => {
    expect(outerBundle('/Users/neha/Applications/../Games.app/Contents/MacOS/Games')).toBeNull();
    expect(outerBundle('Games.app/Contents/MacOS/Games')).toBeNull();
    expect(outerBundle('/usr/bin/top')).toBeNull();
  });
});

describe('parseScutilProxy', () => {
  it('reads the web proxies and skips nested lists', () => {
    const s = parseScutilProxy(SCUTIL_OK);
    expect(s).toEqual({
      httpEnabled: true,
      httpHost: '127.0.0.1',
      httpPort: 28100,
      httpsEnabled: true,
      httpsHost: '127.0.0.1',
      httpsPort: 28100,
      autoConfig: false,
      known: true,
    });
    expect(proxyPointsAt(s, 28100)).toBe(true);
    expect(proxyPointsAt(s, 28101)).toBe(false);
  });

  it('proxies off, pointing elsewhere, or overridden by a PAC file do not count', () => {
    expect(proxyPointsAt(parseScutilProxy(SCUTIL_OFF), 28100)).toBe(false);
    expect(
      proxyPointsAt(
        parseScutilProxy(SCUTIL_OK.replace('HTTPSProxy : 127.0.0.1', 'HTTPSProxy : 10.0.0.9')),
        28100,
      ),
    ).toBe(false);
    expect(
      proxyPointsAt(
        parseScutilProxy(
          SCUTIL_OK.replace('ProxyAutoConfigEnable : 0', 'ProxyAutoConfigEnable : 1'),
        ),
        28100,
      ),
    ).toBe(false);
    expect(proxyPointsAt(parseScutilProxy(''), 28100)).toBe(false);
  });
});

it('reads plutil booleans', () => {
  expect(isTrueish('true\n')).toBe(true);
  expect(isTrueish('1')).toBe(true);
  expect(isTrueish('false')).toBe(false);
  expect(isTrueish('')).toBe(false);
});

it('finds programs started with their own proxy switches, nothing else', () => {
  const ps = `  501 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --no-proxy-server
  502 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --proxy-server=socks5://x:1
  503 /Applications/Visual Studio Code.app/Contents/MacOS/Electron --proxy-pac-url http://x/p.pac
  504 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --type=renderer
  505 /usr/bin/grep --no-proxy-servers
`;
  expect([...parseProxyFlagPids(ps)]).toEqual([501, 502, 503]);
});

it('bundles are found whatever the case of ".app"; no network reads as unknown', () => {
  expect(outerBundle('/Applications/Odd.APP/Contents/MacOS/Odd')).toBe('/Applications/Odd.APP');
  const offline = parseScutilProxy(`<dictionary> {
  FTPPassive : 1
}
`);
  expect(offline.known).toBe(false);
  expect(parseScutilProxy(SCUTIL_OFF).known).toBe(true);
});
