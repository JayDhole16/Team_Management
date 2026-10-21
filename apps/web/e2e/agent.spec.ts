import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';
import { createEmployeeViaApi, E2E_API_PORT, E2E_WEB_PORT, loginAs } from './fixtures';

// BUILD_PLAN Phase 8: "stop/resume in the tray matches the web dashboard". Runs the real
// Electron agent (built from apps/agent) against this run's API, with its own data folder.
// The tray menu calls the same actions as the agent window's buttons, so the window is used.

const agentDir = fileURLToPath(new URL('../../agent', import.meta.url));
const electronPath = createRequire(join(agentDir, 'package.json'))('electron') as unknown as string;

test.describe('desktop agent', () => {
  let app: ElectronApplication | undefined;
  let userData: string | undefined;

  test.beforeAll(() => {
    execSync('pnpm build', { cwd: agentDir, stdio: 'pipe' });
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
    await expect(page.getByText('Agent running')).toBeVisible();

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
});
