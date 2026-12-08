import { randomUUID } from 'node:crypto';
import { AGENT_VERSION_HEADER, CONSENT_VERSION, istDate } from '@lk/shared';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { createEmployeeViaApi, E2E_OWNER, expectNoSideScroll, loginAs } from './fixtures';

// BUILD_PLAN Phase 10: the owner's Access rules page (company MacBooks). The agent on a Mac is
// played through its API with a device token: the real blocking needs a Mac (manual check).

declare global {
  interface Window {
    __beeps: number;
  }
}

/** Replaces Web Audio with a counter: every beep starts two tones. */
async function stubAudio(page: Page) {
  await page.addInitScript(() => {
    window.__beeps = 0;
    class FakeAudioContext {
      state = 'suspended';
      currentTime = 0;
      destination = {};
      resume() {
        this.state = 'running';
        return Promise.resolve();
      }
      createOscillator() {
        return {
          type: '',
          frequency: { value: 0 },
          connect: (node: unknown) => node,
          start: () => {
            window.__beeps += 1;
          },
          stop: () => undefined,
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined },
          connect: (node: unknown) => node,
        };
      }
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
  });
}

const beeps = (page: Page) => page.evaluate(() => window.__beeps / 2);

/** Signs in like the desktop agent on a Mac and returns a report sender (device token). */
async function macAgent(request: APIRequestContext, email: string, password: string, tag: string) {
  const headers = { [AGENT_VERSION_HEADER]: '0.8.0' };
  const login = await request.post('/api/v1/agent/login', {
    headers,
    data: {
      email,
      password,
      consentVersion: CONSENT_VERSION,
      device: {
        installId: randomUUID(),
        os: 'macos',
        osVersion: '15.1',
        hostname: `mac-${tag}`,
        agentVersion: '0.8.0',
      },
    },
  });
  expect(login.ok(), `agent login: ${login.status()}`).toBeTruthy();
  const { deviceToken, config } = (
    (await login.json()) as {
      data: { deviceToken: string; config: { restriction: { mode: string } | null } };
    }
  ).data;
  return {
    config,
    report: async (data: object) => {
      const res = await request.post('/api/v1/agent/restriction-report', {
        headers: { ...headers, authorization: `Bearer ${deviceToken}` },
        data,
      });
      expect(res.ok(), `report: ${res.status()}`).toBeTruthy();
    },
  };
}

test('access rules: lists, mode switch, blocked attempts with Allow, tamper alert', async ({
  page,
  request,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${Date.now() % 1_000_000}`;
  const name = `Mac ${tag}`;
  const employee = await createEmployeeViaApi(request, { name, deviceMode: 'COMPANY_MACBOOK' });
  const agent = await macAgent(request, employee.email, employee.password, tag);
  // Rule 5 on the server: rules are sent to a company MacBook employee on macOS.
  expect(agent.config.restriction).not.toBeNull();

  await stubAudio(page);
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  if (testInfo.project.name === 'phone') {
    await page.getByTestId('tab-bar').getByRole('link', { name: 'More' }).click();
    await page.getByRole('link', { name: 'Access rules (company MacBooks)' }).click();
  } else {
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Access rules' })
      .click();
  }
  await expect(page).toHaveURL(/\/owner\/access-rules$/);
  await expect(page.getByRole('heading', { name: 'Access rules' })).toBeVisible();
  await page.getByRole('button', { name: 'Enable alerts' }).first().click();
  await expect(page.getByTestId('sound-on')).toBeVisible();

  // Add an app (name + app id) and a website (cleaned up to its name).
  const appName = `E2E App ${tag}`;
  await page.getByLabel('App name').fill(appName);
  await page.getByLabel('App id').fill(`com.e2e.${tag}`);
  await page.getByRole('button', { name: 'Add app' }).click();
  await expect(page.getByTestId('app-list')).toContainText(appName);
  const site = `site-${tag}.example`;
  await page.getByLabel('Website').fill(`https://${site.toUpperCase()}/some/page`);
  await page.getByRole('button', { name: 'Add website' }).click();
  await expect(page.getByTestId('site-list')).toContainText(site);

  // Starts On (decided 2026-12-08). To Learn, and back to On after a confirm.
  const on = page.getByRole('button', { name: 'On (block)' });
  const learn = page.getByRole('button', { name: 'Learn (log only)' });
  await expect(on).toHaveAttribute('aria-pressed', 'true');
  await learn.click();
  await expect(learn).toHaveAttribute('aria-pressed', 'true');
  page.once('dialog', (d) => void d.accept());
  await on.click();
  await expect(on).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('mode-help')).toContainText('closed after a 30-second warning');

  // The Mac reports: blocking on, one website blocked three times, the proxy changed.
  const now = new Date();
  const blocked = `blocked-${tag}.example`;
  await agent.report({
    status: {
      platform: 'macos',
      companySetup: true,
      userListed: true,
      dryRun: false,
      state: 'ENFORCING',
      proxyOk: false,
    },
    tamper: [{ localId: randomUUID(), kind: 'PROXY_CHANGED', at: now.toISOString() }],
    attempts: [
      {
        day: istDate(now),
        kind: 'DOMAIN',
        value: blocked,
        blocked: true,
        count: 3,
        firstAt: now.toISOString(),
        lastAt: now.toISOString(),
      },
    ],
  });

  // Live: beep and a sticky toast with the name.
  const toast = page.getByTestId('toast').filter({ hasText: name });
  await expect(toast).toContainText(`${name}: website blocking settings were changed`);
  await expect.poll(() => beeps(page)).toBe(2);
  await expectNoSideScroll(page);

  // The blocked website is listed for this employee; Allow adds it in one tap.
  await page.reload();
  await page.getByLabel('Employee').selectOption({ label: name });
  const attempt = page.getByTestId('attempt-list').locator('li').filter({ hasText: blocked });
  await expect(attempt).toContainText('Blocked');
  await expect(attempt).toContainText('3 times');
  await attempt.getByRole('button', { name: 'Allow' }).click();
  await expect(attempt).toContainText('Allowed now');
  await expect(page.getByTestId('site-list')).toContainText(blocked);
  await expect(page.getByTestId('device-summary')).toContainText('blocking');

  // The tamper alert is listed until acknowledged.
  const alert = page.locator('li').filter({ hasText: name }).filter({
    hasText: 'Website blocking settings were changed',
  });
  await expect(alert.first()).toBeVisible();
  await alert.first().getByRole('button', { name: 'Acknowledge' }).click();
  await expect(alert.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);
  await expectNoSideScroll(page);
  // Left On: the default the next test starts from.
  await expect(on).toHaveAttribute('aria-pressed', 'true');
});

test('a company MacBook employee signed in on Windows: mismatch alert, no rules sent', async ({
  page,
  request,
}, testInfo) => {
  const tag = `${testInfo.project.name}-win-${Date.now() % 1_000_000}`;
  const name = `Win ${tag}`;
  const employee = await createEmployeeViaApi(request, { name, deviceMode: 'COMPANY_MACBOOK' });
  const headers = { [AGENT_VERSION_HEADER]: '0.8.0' };
  const login = await request.post('/api/v1/agent/login', {
    headers,
    data: {
      email: employee.email,
      password: employee.password,
      consentVersion: CONSENT_VERSION,
      device: {
        installId: randomUUID(),
        os: 'windows',
        osVersion: '10.0.26100',
        hostname: `pc-${tag}`,
        agentVersion: '0.8.0',
      },
    },
  });
  expect(login.ok()).toBeTruthy();
  const { deviceToken, config } = (
    (await login.json()) as { data: { deviceToken: string; config: { restriction: unknown } } }
  ).data;
  // Never restricted off macOS (CLAUDE.md rule 5).
  expect(config.restriction).toBeNull();
  const res = await request.post('/api/v1/agent/restriction-report', {
    headers: { ...headers, authorization: `Bearer ${deviceToken}` },
    data: {
      status: {
        platform: 'windows',
        companySetup: false,
        userListed: false,
        dryRun: true,
        state: 'NOT_APPLICABLE',
        proxyOk: null,
      },
    },
  });
  expect(res.ok()).toBeTruthy();

  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto('/owner/alerts?kind=TAMPER');
  const alert = page.locator('li').filter({ hasText: name });
  await expect(alert).toContainText('Company MacBook setting does not match this computer');
  await expect(alert).toContainText('Signed in on a Windows computer');
  await alert.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(alert.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);
});
