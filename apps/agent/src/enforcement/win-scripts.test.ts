import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The Windows helper and the emergency script (Phase 10b). Read and parsed here; on Windows the
// emergency script also runs with -Print, which only reads the settings and changes nothing.

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const HELPER = 'apps/agent/src/enforcement/win-helper.ps1';
const UNBLOCK = 'scripts/win-unblock.ps1';
const read = (path: string) => readFileSync(`${root}${path}`, 'utf8');

const block = (text: string) => {
  const start = text.indexOf('# --- WININET BEGIN');
  const end = text.indexOf('# --- WININET END ---');
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end).replace(/\r\n/g, '\n');
};

const isWindows = process.platform === 'win32';
const ps = join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
);

describe('Windows scripts', () => {
  it('the proxy code is the same in the helper and the emergency script', () => {
    expect(block(read(HELPER))).toBe(block(read(UNBLOCK)));
  });

  it.each([HELPER, UNBLOCK])('%s needs no admin rights and fetches nothing', (path) => {
    const text = read(path);
    expect(text).not.toMatch(
      /RunAs|Invoke-Expression|\biex\b|Invoke-WebRequest|WebClient|DownloadString/i,
    );
    expect(text).not.toMatch(/HKLM:|HKEY_LOCAL_MACHINE/i);
    expect(text).toContain('Set-StrictMode -Version 2');
  });

  it('the helper never reads window titles or passes command lines on', () => {
    const text = read(HELPER);
    expect(text).not.toMatch(/GetWindowText(?!Length)/);
    expect(text).not.toMatch(/MainWindowTitle/);
    // Command lines are only matched inside the helper; only process ids come back.
    expect(text).toContain('$pattern.IsMatch($_.CommandLine)');
    expect(text).toContain('ForEach-Object { [int]$_.ProcessId }');
    // The safety net: an armed helper puts the settings back when stdin closes, and its guard
    // (outside the agent's process group) runs the emergency script after the agent ends.
    expect(text).toMatch(/if \(\$null -ne \$armed\) \{\s+try \{ \[void\]\(Restore-LkProxy/);
    expect(text).toContain('$info.CreateNoWindow = $true');
    expect(text).toContain("-WaitForPid ' + $agentPid");
  });

  it('the guard acts only after the agent ended, and only if it left the proxy set', () => {
    const text = read(UNBLOCK);
    // One per agent process, holding a handle to it (a reused process id is never the agent).
    expect(text).toContain(
      "New-Object Threading.Mutex($false, ('Local\\LeadersKeyGuard-' + $WaitForPid))",
    );
    expect(text).toContain('[Diagnostics.Process]::GetProcessById($WaitForPid)');
    expect(text).toContain('while (-not $agent.WaitForExit(2000))');
    expect(text).toContain('if (-not (Test-Path -LiteralPath $StateFile)) { exit 0 }');
    // It waits before compiling the proxy code, so a waiting guard stays small.
    expect(text.indexOf('$agent.WaitForExit')).toBeLessThan(text.indexOf('# --- WININET BEGIN'));
    // The helper starts it like itself (no script execution policy) and waits until it watches.
    const helper = read(HELPER);
    expect(helper).toContain("'& ([ScriptBlock]::Create([IO.File]::ReadAllText('");
    expect(helper).toContain('$guardOk = $guardReady.WaitOne(8000) -and (Test-LkGuard $agentPid)');
    expect(helper).not.toContain('-ExecutionPolicy Bypass -File');
  });

  it.runIf(isWindows)(
    'the guard leaves at once when the agent put the settings back itself',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'lk-guard-'));
      // A stand-in for the agent that keeps running for the whole test.
      const agent = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
        stdio: 'ignore',
      });
      const state = join(dir, 'own-proxy.json');
      let guard: ReturnType<typeof spawn> | undefined;
      try {
        writeFileSync(state, '{}');
        guard = spawn(
          ps,
          [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            join(root, UNBLOCK),
            '-StateFile',
            state,
            '-WaitForPid',
            String(agent.pid),
          ],
          { stdio: 'ignore' },
        );
        const running = guard;
        const exited = new Promise<number | null>((resolve) => running.on('exit', resolve));
        await new Promise((resolve) => setTimeout(resolve, 4_000));
        expect(running.exitCode).toBeNull(); // still watching
        rmSync(state);
        expect(await exited).toBe(0);
        expect(agent.exitCode).toBeNull();
      } finally {
        // The settings file goes first: a guard still waiting then never acts.
        rmSync(dir, { recursive: true, force: true });
        guard?.kill();
        agent.kill();
      }
    },
    60_000,
  );

  it('only settings that point at the filter are ever put back', () => {
    const text = read(UNBLOCK);
    expect(text).toContain('if (-not (Test-LkOurs (Get-LkProxy) $port)) { return $false }');
    expect(text).toContain("$runOnceName = 'LeadersKeyRestoreProxy'");
  });

  it.runIf(isWindows).each([HELPER, UNBLOCK])('%s parses', (path) => {
    const r = spawnSync(
      ps,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('${join(root, path).replace(/'/g, "''")}',[ref]$t,[ref]$e);$e.Count`,
      ],
      { encoding: 'utf8', timeout: 60_000 },
    );
    expect(r.stdout.trim()).toBe('0');
  });

  it.runIf(isWindows)(
    '-Print shows the settings and the saved copy, and changes nothing',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'lk-unblock-'));
      try {
        const state = join(dir, 'own-proxy.json');
        writeFileSync(
          state,
          JSON.stringify({
            version: 1,
            port: 28100,
            backup: { flags: 1, server: null, bypass: null, autoConfigUrl: null },
            setAt: '2026-12-08T05:00:00.000Z',
            lastAliveAt: '2026-12-08T05:00:00.000Z',
          }),
        );
        const r = spawnSync(
          ps,
          [
            '-NoProfile',
            '-NonInteractive',
            '-ExecutionPolicy',
            'Bypass',
            '-File',
            join(root, UNBLOCK),
            '-Print',
            '-StateFile',
            state,
          ],
          { encoding: 'utf8', timeout: 60_000 },
        );
        expect(r.status).toBe(0);
        expect(r.stdout).toContain('Saved settings found');
        expect(r.stdout).toContain('Proxy settings now:');
        expect(r.stdout).toContain('Nothing was changed (-Print).');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    90_000,
  );
});
