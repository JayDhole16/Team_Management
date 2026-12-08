import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The Mac scripts (docs/RESTRICTED_MODE.md) run as root on the client's Mac and are never run
// here: these checks read them, and parse them with `bash -n` where bash is installed.

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const SCRIPTS = [
  'scripts/mac/restricted-setup.sh',
  'scripts/mac/proxy-guard.sh',
  'scripts/mac-unblock.sh',
];
const read = (path: string) => readFileSync(`${root}${path}`, 'utf8');

/** Programs that must always be called by full path (root scripts: never trust PATH). */
const TOOLS = [
  'networksetup',
  'launchctl',
  'plutil',
  'scutil',
  'chown',
  'chmod',
  'dseditgroup',
  'mktemp',
  'stat',
  'sysadminctl',
];

const hasBash = spawnSync('bash', ['--version'], { encoding: 'utf8' }).status === 0;

describe.each(SCRIPTS)('%s', (path) => {
  const text = read(path);
  const code = text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');

  it('is strict bash with a fixed PATH', () => {
    expect(text.startsWith('#!/bin/bash\n')).toBe(true);
    expect(text).toContain('set -euo pipefail');
    expect(text).toContain('PATH=/usr/bin:/bin:/usr/sbin:/sbin');
    // Unix line endings, or bash on the Mac fails with "\r: command not found".
    expect(text).not.toContain('\r');
  });

  it('calls system programs by full path only', () => {
    for (const tool of TOOLS) {
      const bare = new RegExp(`(^|[\\s;|&(])${tool}\\s`, 'm');
      expect(bare.test(code), `${tool} without a full path`).toBe(false);
    }
  });

  it('has --print, which only shows the commands', () => {
    expect(text).toContain('--print');
    expect(text).toMatch(/would run/);
  });

  it('uses no bash 4 features (macOS ships bash 3.2)', () => {
    expect(code).not.toMatch(
      /declare -A|mapfile|readarray|\$\{[A-Za-z_]+,,\}|\$\{[A-Za-z_]+\^\^\}/,
    );
  });

  it.runIf(hasBash)('parses (bash -n)', () => {
    const r = spawnSync('bash', ['-n', `${root}${path}`], { encoding: 'utf8' });
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
});

describe('script rules', () => {
  it('the helper reads the setup file with plutil and never runs it', () => {
    const guard = read('scripts/mac/proxy-guard.sh');
    expect(guard).toContain('/usr/bin/plutil -extract user raw');
    expect(guard).not.toMatch(/^\s*(source|\.)\s/m);
    // Only our own proxy entries are turned off for other accounts.
    expect(guard).toContain('ours="Yes 127.0.0.1 $2"');
    // A missing or broken setup file turns our entries off instead of leaving them (no Mac
    // left without websites), using the port the LaunchDaemon passes.
    expect(guard).toContain('release "$svc" "$ARG_PORT" "no valid setup file"');
    expect(guard).not.toMatch(/^\s*\[ -f "\$MARKER" \].*\|\| exit 0/m);
    // Local-network names are not let past the filter.
    expect(guard).toContain('BYPASS="localhost 127.0.0.1"');
    expect(guard).not.toContain('*.local');
  });

  it('setup installs the helper safely and passes it the port', () => {
    const setup = read('scripts/mac/restricted-setup.sh');
    expect(setup).toContain('USER_NAME="$(/usr/bin/id -un "$USER_NAME")"');
    expect(setup).toContain('safe_source "$SOURCE" && safe_source "$SCRIPT_DIR"');
    expect(setup).toContain('/bin/mv -f "$TMP_GUARD" "$GUARD"');
    expect(setup).not.toContain('/bin/cp "$SCRIPT_DIR/proxy-guard.sh" "$GUARD"');
    expect(setup).toContain('<string>--port</string>');
  });

  it('setup refuses admin accounts and the admin running it, and defaults to log only', () => {
    const setup = read('scripts/mac/restricted-setup.sh');
    expect(setup).toContain('/usr/sbin/dseditgroup -o checkmember -m "$USER_NAME" admin');
    expect(setup).toContain('"${SUDO_USER:-}"');
    expect(setup).toMatch(/ENFORCE=0/);
    expect(setup).toContain('if [ "$ENFORCE" -eq 1 ]; then DRY_RUN=false; else DRY_RUN=true; fi');
  });

  it('unblock --own (own Mac) turns off only the proxies that point at the agent', () => {
    const unblock = read('scripts/mac-unblock.sh');
    expect(unblock).toContain('--own) OWN=1 ;;');
    expect(unblock).toContain("/usr/bin/grep -qx 'Server: 127.0.0.1'");
    expect(unblock).toContain('/usr/bin/grep -qx "Port: $OWN_PORT"');
    expect(unblock).toContain('run /usr/sbin/networksetup "-set${kind}proxystate" "$svc" off');
    // The own-Mac branch ends before the company steps (no launchctl, no rm).
    const own = unblock.slice(unblock.indexOf('if [ "$OWN" -eq 1 ]; then'));
    expect(own.slice(0, own.indexOf('exit 0'))).not.toMatch(/launchctl|\/bin\/rm/);
  });

  it('unblock removes the daemon, the proxies and the setup files', () => {
    const unblock = read('scripts/mac-unblock.sh');
    for (const step of [
      '/bin/launchctl bootout',
      '/bin/rm -f "$PLIST"',
      '-setwebproxystate "$svc" off',
      '-setsecurewebproxystate "$svc" off',
      '/bin/rm -rf "/Library/Application Support/LeadersKey"',
    ]) {
      expect(unblock).toContain(step);
    }
  });
});
