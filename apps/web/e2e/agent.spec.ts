import { execSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAKE_ENGINE_NAME } from '@lk/face';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';
import { createEmployeeViaApi, E2E_API_PORT, E2E_OWNER, E2E_WEB_PORT, loginAs } from './fixtures';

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
    await agent.getByRole('button', { name: 'Stop session (break)' }).click();
    await expect(agent.getByText('On break', { exact: true })).toBeVisible();
    await expect(page.getByText('On break', { exact: true })).toBeVisible();
    await agent.getByRole('button', { name: 'Resume work' }).click();
    await expect(agent.getByText('Working', { exact: true })).toBeVisible();
    await expect(page.getByText('Working', { exact: true })).toBeVisible();

    // Web -> agent: at the agent's next sync.
    await page.getByRole('button', { name: 'Stop session (break)' }).click();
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

    // Sign out on the agent ends the session everywhere.
    await agent.getByRole('button', { name: 'Sign out' }).click();
    await expect(agent.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByText('On break', { exact: true })).toBeVisible();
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
    await expect(agent.getByTestId('restricted-line')).toContainText(
      'Restricted mode: not used on this computer',
    );

    // The agent reported at sign-in: the owner sees a device mismatch.
    await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
    await page.goto('/owner/alerts?kind=TAMPER');
    const alert = page.locator('li').filter({ hasText: 'Mac On Windows' });
    await expect(alert).toContainText('Company MacBook setting does not match this computer');
    await expect(alert).toContainText('Signed in on a Windows computer');
    await alert.getByRole('button', { name: 'Acknowledge' }).click();
  });
});
