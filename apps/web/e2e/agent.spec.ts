import { execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAKE_ENGINE_NAME } from '@lk/face';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';
import {
  blockedAttemptsViaApi,
  createDirectTaskViaApi,
  createEmployeeViaApi,
  E2E_API_PORT,
  E2E_OWNER,
  E2E_WEB_PORT,
  loginAs,
  setOwnModeViaApi,
  takeBreakInAgent,
  takeBreakOnWeb,
} from './fixtures';

// BUILD_PLAN Phase 8: "stop/resume in the tray matches the web dashboard". Runs the real
// Electron agent (built from apps/agent) against this run's API, with its own data folder.
// The tray menu calls the same actions as the agent window's buttons, so the window is used.

const agentDir = fileURLToPath(new URL('../../agent', import.meta.url));
const electronPath = createRequire(join(agentDir, 'package.json'))('electron') as unknown as string;

test.describe('desktop agent', () => {
  let app: ElectronApplication | undefined;
  let userData: string | undefined;

  test.beforeAll(() => {
    // A normal build (as packaged): the real face library, never the e2e stand-in engine.
    const env = { ...process.env };
    delete env.VITE_LK_E2E;
    execSync('pnpm build', { cwd: agentDir, stdio: 'pipe', env });
    const assets = join(agentDir, 'dist', 'renderer', 'assets');
    for (const f of readdirSync(assets).filter((name) => name.endsWith('.js'))) {
      if (readFileSync(join(assets, f), 'utf8').includes(FAKE_ENGINE_NAME)) {
        throw new Error(`the e2e face engine leaked into the agent build (${f})`);
      }
    }
  });

  test.afterEach(async () => {
    await app?.close();
    if (userData) rmSync(userData, { recursive: true, force: true });
  });

  test('sign in, Start day, Stop/Resume and End day on the agent match the web both ways', async ({
    page,
    request,
  }) => {
    // The web -> agent direction waits for the agent's next 30 s sync.
    test.setTimeout(180_000);
    const { email, password } = await createEmployeeViaApi(request, { name: 'Agent Tester' });
    userData = mkdtempSync(join(tmpdir(), 'lk-agent-e2e-'));
    app = await electron.launch({
      executablePath: electronPath,
      args: [agentDir],
      env: {
        // Without ELECTRON_RUN_AS_NODE (set when the tests run inside VS Code's terminal),
        // which would start Electron as plain Node.
        ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) => key !== 'ELECTRON_RUN_AS_NODE'),
        ),
        LK_AGENT_SERVER_URL: `http://127.0.0.1:${E2E_API_PORT}`,
        LK_AGENT_WEB_URL: `http://localhost:${E2E_WEB_PORT}`,
        LK_AGENT_USER_DATA: userData,
      },
    });
    const agent = await app.firstWindow();

    // First run: consent, then sign-in. Nothing starts until Start day (decided 2026-10-21).
    await agent.getByLabel('I have read this and I agree.').check();
    await agent.getByRole('button', { name: 'Continue' }).click();
    await agent.getByLabel('Email').fill(email);
    await agent.getByLabel('Password').fill(password);
    await agent.getByRole('button', { name: 'Sign in' }).click();
    await expect(agent.getByText('Signed in as Agent Tester')).toBeVisible();
    await expect(agent.getByText('Day not started', { exact: true })).toBeVisible();
    await agent.getByRole('button', { name: 'Start day' }).click();
    await expect(agent.getByText('Working', { exact: true })).toBeVisible();
    await expect(agent.getByText('Connected')).toBeVisible();

    // The web shows the same session, with the agent's heartbeat.
    await loginAs(page, email, password, '/me');
    await expect(page.getByText('Working', { exact: true })).toBeVisible();
    // If the page loaded just before the first heartbeat landed, My Day only refreshes after a
    // minute: reload until the heartbeat shows instead of racing that timer.
    await expect(async () => {
      await page.reload();
      await expect(page.getByText('Agent running')).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 40_000 });

    // Agent -> web: live, without reloading the page (socket `session:changed`).
    await takeBreakInAgent(agent);
    await expect(agent.getByText('On break', { exact: true })).toBeVisible();
    await expect(page.getByText('On break', { exact: true })).toBeVisible();
    await agent.getByRole('button', { name: 'Resume work' }).click();
    await expect(agent.getByText('Working', { exact: true })).toBeVisible();
    await expect(page.getByText('Working', { exact: true })).toBeVisible();

    // Web -> agent: at the agent's next sync.
    await takeBreakOnWeb(page);
    await expect(page.getByText('On break', { exact: true })).toBeVisible();
    await expect(agent.getByText('On break', { exact: true })).toBeVisible({ timeout: 45_000 });
    await page.getByRole('button', { name: 'Resume' }).click();
    await expect(agent.getByText('Working', { exact: true })).toBeVisible({ timeout: 45_000 });

    // End day on the agent (with a confirm): Day ended on both, with the summary.
    await expect(page.getByText('Working', { exact: true })).toBeVisible();
    await agent.getByRole('button', { name: 'End day' }).click();
    await agent.getByRole('button', { name: 'End day' }).last().click();
    await expect(agent.getByText('Day ended', { exact: true })).toBeVisible();
    await expect(agent.getByText(/^Today you worked /)).toBeVisible();
    await expect(page.getByText('Day ended', { exact: true })).toBeVisible();
    // Start work again (with a confirm).
    await agent.getByRole('button', { name: 'Start work again' }).click();
    await agent.getByRole('button', { name: 'Start work again' }).last().click();
    await expect(agent.getByText('Working', { exact: true })).toBeVisible();
    await expect(page.getByText('Working', { exact: true })).toBeVisible();

    // Sign out on the agent ends the session everywhere. While working it asks first (the time
    // away is a break, 2026-12-11): a native question Playwright cannot click, so the main
    // process answers Continue and the question is checked.
    const asked = await answerNativeQuestions(app);
    await agent.getByRole('button', { name: 'Sign out' }).click();
    await expect(agent.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByText('On break', { exact: true })).toBeVisible();
    expect(await asked()).toContainEqual(
      expect.objectContaining({ message: 'Signing out stops your work and starts a break.' }),
    );
  });

  test('presence check with the real face library: nobody at the camera, owner alerted, answered', async ({
    page,
    request,
  }) => {
    // Loading the face models the first time compiles GPU shaders (can take a minute).
    test.setTimeout(240_000);
    const { email, password } = await createEmployeeViaApi(request, { name: 'Presence Tester' });
    userData = mkdtempSync(join(tmpdir(), 'lk-agent-e2e-'));
    app = await electron.launch({
      executablePath: electronPath,
      args: [agentDir],
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) => key !== 'ELECTRON_RUN_AS_NODE'),
        ),
        LK_AGENT_SERVER_URL: `http://127.0.0.1:${E2E_API_PORT}`,
        LK_AGENT_WEB_URL: `http://localhost:${E2E_WEB_PORT}`,
        LK_AGENT_USER_DATA: userData,
        // Chromium's test camera (a moving pattern, no face) and the run-check-now hook.
        LK_AGENT_FAKE_CAMERA: '1',
        LK_AGENT_E2E: '1',
      },
    });
    const agent = await app.firstWindow();
    await agent.getByLabel('I have read this and I agree.').check();
    await agent.getByRole('button', { name: 'Continue' }).click();
    await agent.getByLabel('Email').fill(email);
    await agent.getByLabel('Password').fill(password);
    await agent.getByRole('button', { name: 'Sign in' }).click();
    // First run: the camera test is offered (the OS camera prompt appears while they are here).
    await expect(agent.getByRole('heading', { name: 'Camera test' })).toBeVisible();
    await agent.getByRole('button', { name: 'Start day' }).click();
    await expect(agent.getByText('Working', { exact: true })).toBeVisible();

    // The real check: models load, the camera opens in the check window, no face is found.
    await app.evaluate(async () => {
      const hook = (globalThis as { __lkAgent?: { runIdleCheckNow(): Promise<void> } }).__lkAgent;
      await hook?.runIdleCheckNow();
    });
    await expect(agent.getByRole('heading', { name: 'Are you there?' })).toBeVisible({
      timeout: 120_000,
    });
    await expect(agent.getByText('Nobody could be seen at the camera.')).toBeVisible();

    // The owner sees it with the employee's name.
    await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
    await page.goto('/owner/alerts');
    await expect(page.getByText('Presence Tester').filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('Nobody at the camera').first()).toBeVisible();

    // "I'm here" acknowledges it; the owner sees the answer.
    await agent.getByRole('button', { name: "I'm here" }).click();
    await expect(agent.getByRole('heading', { name: 'Are you there?' })).toHaveCount(0);
    // The owner's list refreshes live (socket `alert:acked`).
    const card = page.locator('section').filter({ hasText: /answered .Are you there\?. at/ });
    await expect(card).toBeVisible({ timeout: 20_000 });
    // Acknowledge it, so later tests start without open alerts.
    await card.getByRole('button', { name: 'Acknowledge' }).click();

    // Sign out ends the session first: with Own laptops On (the default), closing the agent in a
    // session would tell the owner "the desktop agent was closed during a work session".
    await answerNativeQuestions(app);
    await agent.getByRole('button', { name: 'Sign out' }).click();
    await expect(agent.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  });

  test('a company MacBook employee on this (Windows) agent: nothing restricted, owner alerted', async ({
    page,
    request,
  }) => {
    test.skip(process.platform === 'darwin', 'checks the agent on a computer that is not a Mac');
    test.setTimeout(120_000);
    const { email, password } = await createEmployeeViaApi(request, {
      name: 'Mac On Windows',
      deviceMode: 'COMPANY_MACBOOK',
    });
    userData = mkdtempSync(join(tmpdir(), 'lk-agent-e2e-'));
    app = await electron.launch({
      executablePath: electronPath,
      args: [agentDir],
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) => key !== 'ELECTRON_RUN_AS_NODE'),
        ),
        LK_AGENT_SERVER_URL: `http://127.0.0.1:${E2E_API_PORT}`,
        LK_AGENT_WEB_URL: `http://localhost:${E2E_WEB_PORT}`,
        LK_AGENT_USER_DATA: userData,
      },
    });
    const agent = await app.firstWindow();
    await agent.getByLabel('I have read this and I agree.').check();
    await agent.getByRole('button', { name: 'Continue' }).click();
    await agent.getByLabel('Email').fill(email);
    await agent.getByLabel('Password').fill(password);
    await agent.getByRole('button', { name: 'Sign in' }).click();
    await expect(agent.getByText('Signed in as Mac On Windows')).toBeVisible();
    // Another computer follows the own-laptop switch, which starts On: paused until Start day.
    await expect(agent.getByTestId('restricted-line')).toContainText(
      'Restricted mode: paused (no work session) on this laptop.',
    );

    // The agent reported at sign-in: the owner sees a device mismatch.
    await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
    await page.goto('/owner/alerts?kind=TAMPER');
    const alert = page.locator('li').filter({ hasText: 'Mac On Windows' });
    await expect(alert).toContainText('Company MacBook setting does not match this computer');
    await expect(alert).toContainText('Signed in on a Windows computer');
    await alert.getByRole('button', { name: 'Acknowledge' }).click();
  });

  test('work types (Phase 15): a field worker is sent to the website; a freelancer picks a task', async ({
    request,
  }) => {
    test.setTimeout(120_000);
    const field = await createEmployeeViaApi(request, {
      name: 'Field On Agent',
      workType: 'FIELD',
    });
    const freelancer = await createEmployeeViaApi(request, {
      name: 'Freelancer On Agent',
      workType: 'FREELANCER',
    });
    const title = `Agent task ${Date.now() % 100_000}`;
    await createDirectTaskViaApi(request, freelancer.email, title);
    userData = mkdtempSync(join(tmpdir(), 'lk-agent-e2e-'));
    app = await electron.launch({
      executablePath: electronPath,
      args: [agentDir],
      env: {
        ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) => key !== 'ELECTRON_RUN_AS_NODE'),
        ),
        LK_AGENT_SERVER_URL: `http://127.0.0.1:${E2E_API_PORT}`,
        LK_AGENT_WEB_URL: `http://localhost:${E2E_WEB_PORT}`,
        LK_AGENT_USER_DATA: userData,
      },
    });
    const agent = await app.firstWindow();
    await agent.getByLabel('I have read this and I agree.').check();
    await agent.getByRole('button', { name: 'Continue' }).click();

    // A field worker has no desktop agent: the server's message, and no sign-in.
    await agent.getByLabel('Email').fill(field.email);
    await agent.getByLabel('Password').fill(field.password);
    await agent.getByRole('button', { name: 'Sign in' }).click();
    await expect(
      agent.getByText(
        'Field workers use the Leaders Key website on their phone, not the desktop agent.',
      ),
    ).toBeVisible();

    // A freelancer: never restricted, and "Working on" once the day has started.
    await agent.getByLabel('Email').fill(freelancer.email);
    await agent.getByLabel('Password').fill(freelancer.password);
    await agent.getByRole('button', { name: 'Sign in' }).click();
    await expect(agent.getByText('Signed in as Freelancer On Agent')).toBeVisible();
    await expect(agent.getByTestId('restricted-line')).toContainText(
      'Restricted mode: not used (freelancer).',
    );
    await agent.getByRole('button', { name: 'Start day' }).click();
    await expect(agent.getByText('Working', { exact: true })).toBeVisible();
    const workingOn = agent.getByLabel('Working on');
    await expect(workingOn).toBeEnabled();
    await workingOn.selectOption({ label: `${title} · not started` });
    await expect(agent.getByText(/^Time on this task:/)).toBeVisible();
  });

  test('own laptops On: the development agent only logs during a session and never touches the proxy', async ({
    request,
  }) => {
    // Phase 10b on this Windows laptop, with the developer's own account: an unpackaged agent
    // runs only the website filter on 127.0.0.1 (CLAUDE.md rule 6). The real blocking is a
    // manual check on a test account.
    test.skip(process.platform !== 'win32', 'reads the Windows proxy settings');
    test.setTimeout(180_000);
    const proxyBefore = windowsProxySettings();
    const { email, password } = await createEmployeeViaApi(request, { name: 'Own Laptop Tester' });
    await setOwnModeViaApi(request, 'ENFORCE');
    try {
      userData = mkdtempSync(join(tmpdir(), 'lk-agent-e2e-'));
      app = await electron.launch({
        executablePath: electronPath,
        args: [agentDir],
        env: {
          ...Object.fromEntries(
            Object.entries(process.env).filter(
              ([key]) => key !== 'ELECTRON_RUN_AS_NODE' && key !== 'LK_AGENT_DEV_OWN_SYSTEM',
            ),
          ),
          LK_AGENT_SERVER_URL: `http://127.0.0.1:${E2E_API_PORT}`,
          LK_AGENT_WEB_URL: `http://localhost:${E2E_WEB_PORT}`,
          LK_AGENT_USER_DATA: userData,
        },
      });
      const agent = await app.firstWindow();
      await agent.getByLabel('I have read this and I agree.').check();
      await agent.getByRole('button', { name: 'Continue' }).click();
      await agent.getByLabel('Email').fill(email);
      await agent.getByLabel('Password').fill(password);
      await agent.getByRole('button', { name: 'Sign in' }).click();
      await expect(agent.getByText('Signed in as Own Laptop Tester')).toBeVisible();
      const line = agent.getByTestId('restricted-line');
      await expect(line).toContainText('Restricted mode: paused (no work session) on this laptop.');

      // During the session the filter runs and logs, but blocks nothing (dry run).
      await agent.getByRole('button', { name: 'Start day' }).click();
      await expect(line).toContainText('Restricted mode: log only (dry run) on this laptop.');
      const host = `own-${Date.now() % 1_000_000}.invalid`;
      expect(await connectThrough(host)).not.toBe(403);
      await expect
        .poll(async () => (await blockedAttemptsViaApi(request)).find((g) => g.value === host), {
          timeout: 60_000,
        })
        .toMatchObject({ kind: 'DOMAIN', blocked: false });

      // A break pauses it.
      await takeBreakInAgent(agent);
      await expect(line).toContainText('Restricted mode: paused (no work session) on this laptop.');
      expect(windowsProxySettings()).toEqual(proxyBefore);
      await agent.getByRole('button', { name: 'Sign out' }).click();
      await expect(agent.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    } finally {
      // Back to the default (On).
      await setOwnModeViaApi(request, 'ENFORCE');
    }
    expect(windowsProxySettings()).toEqual(proxyBefore);
  });
});

/** The current user's proxy values (the ones the own-laptop restriction would change). */
function windowsProxySettings(): string[] {
  const read = (key: string) =>
    execSync(`reg query "${key}"`, { encoding: 'utf8' })
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) =>
        /^(ProxyEnable|ProxyServer|ProxyOverride|AutoConfigURL|AutoDetect|DefaultConnectionSettings)\s/.test(
          l,
        ),
      );
  const base = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  return [...read(base), ...read(`${base}\\Connections`)];
}

/** Asks the agent's filter for a tunnel to `host` and returns its answer (403: refused). */
function connectThrough(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1',
      port: 28100,
      method: 'CONNECT',
      path: `${host}:443`,
    });
    req.setTimeout(20_000, () => req.destroy(new Error('the filter did not answer')));
    req.on('connect', (res, socket) => {
      socket.destroy();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });
}

/**
 * The agent's native questions (Quit, Sign out) cannot be clicked by Playwright: from now on the
 * main process answers each with its first button (Continue). Returns what was asked.
 */
async function answerNativeQuestions(app: ElectronApplication) {
  await app.evaluate(({ dialog }) => {
    const asked: { title?: string; message: string; buttons?: string[] }[] = [];
    (globalThis as { __lkAsked?: typeof asked }).__lkAsked = asked;
    // Only the e2e test replaces it; the signature matches the overload used by the agent.
    dialog.showMessageBox = ((...args: unknown[]) => {
      const options = args.at(-1) as { title?: string; message: string; buttons?: string[] };
      asked.push({ title: options.title, message: options.message, buttons: options.buttons });
      return Promise.resolve({ response: 0, checkboxChecked: false });
    }) as typeof dialog.showMessageBox;
  });
  return () =>
    app.evaluate(() => (globalThis as { __lkAsked?: { message: string }[] }).__lkAsked ?? []);
}
