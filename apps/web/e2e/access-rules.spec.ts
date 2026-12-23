import { randomUUID } from 'node:crypto';
import { AGENT_VERSION_HEADER, CONSENT_VERSION, istDate } from '@lk/shared';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  createEmployeeViaApi,
  E2E_OWNER,
  expectNoSideScroll,
  loginAs,
  setOwnModeViaApi,
} from './fixtures';

// BUILD_PLAN Phase 10 and 10b: the owner's Access rules page (company MacBooks and own laptops).
// The agent is played through its API with a device token: the real blocking needs a Mac or a
// Windows test account (manual check).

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

interface SentPolicy {
  mode: string;
  ownMode: string;
  windowsApps: { name: string; publisher: string | null }[];
}

/** Signs in like the desktop agent and returns the rules it got and a report sender. */
async function agentLogin(
  request: APIRequestContext,
  login: { email: string; password: string; tag: string; os: 'macos' | 'windows' },
) {
  const headers = { [AGENT_VERSION_HEADER]: '0.8.0' };
  const res = await request.post('/api/v1/agent/login', {
    headers,
    data: {
      email: login.email,
      password: login.password,
      consentVersion: CONSENT_VERSION,
      device: {
        installId: randomUUID(),
        os: login.os,
        osVersion: login.os === 'macos' ? '15.1' : '10.0.26100',
        hostname: `${login.os === 'macos' ? 'mac' : 'pc'}-${login.tag}`,
        agentVersion: '0.8.0',
      },
    },
  });
  expect(res.ok(), `agent login: ${res.status()}`).toBeTruthy();
  const { deviceToken, config } = (
    (await res.json()) as {
      data: { deviceToken: string; config: { restriction: SentPolicy | null } };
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

async function openAccessRules(page: Page, phone: boolean) {
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  if (phone) {
    await page.getByTestId('tab-bar').getByRole('link', { name: 'More' }).click();
    await page.getByRole('link', { name: 'Access rules' }).click();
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
}

test('access rules: lists, mode switch, blocked attempts with Allow, tamper alert', async ({
  page,
  request,
}, testInfo) => {
  const tag = `${testInfo.project.name}-${Date.now() % 1_000_000}`;
  const name = `Mac ${tag}`;
  const employee = await createEmployeeViaApi(request, { name, deviceMode: 'COMPANY_MACBOOK' });
  const agent = await agentLogin(request, { ...employee, tag, os: 'macos' });
  // Rule 5 on the server: rules are sent to a company MacBook employee on macOS.
  expect(agent.config.restriction?.mode).toBe('ENFORCE');

  await stubAudio(page);
  await openAccessRules(page, testInfo.project.name === 'phone');

  // Add a Mac app (name + app id) and a website (cleaned up to its name).
  const appName = `E2E App ${tag}`;
  const macForm = page.getByRole('form', { name: 'Add a Mac app' });
  await macForm.getByLabel('App name').fill(appName);
  await macForm.getByLabel('App id').fill(`com.e2e.${tag}`);
  await macForm.getByRole('button', { name: 'Add Mac app' }).click();
  await expect(page.getByTestId('app-list')).toContainText(appName);
  const site = `site-${tag}.example`;
  await page.getByLabel('Website').fill(`https://${site.toUpperCase()}/some/page`);
  await page.getByRole('button', { name: 'Add website' }).click();
  await expect(page.getByTestId('site-list')).toContainText(site);

  // Starts On (decided 2026-12-08). To Learn, and back to On after a confirm.
  const mainMode = page.getByRole('group', { name: 'Restricted mode' });
  const on = mainMode.getByRole('button', { name: 'On (block)' });
  const learn = mainMode.getByRole('button', { name: 'Learn (log only)' });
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
  await page.getByLabel('Team member', { exact: true }).selectOption({ label: name });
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

test('a company MacBook employee signed in on Windows: mismatch alert, own-laptop rules On', async ({
  page,
  request,
}, testInfo) => {
  const tag = `${testInfo.project.name}-win-${Date.now() % 1_000_000}`;
  const name = `Win ${tag}`;
  const employee = await createEmployeeViaApi(request, { name, deviceMode: 'COMPANY_MACBOOK' });
  const agent = await agentLogin(request, { ...employee, tag, os: 'windows' });
  // Another computer follows the own-laptop switch, which starts On (decided 2026-12-09).
  expect(agent.config.restriction?.ownMode).toBe('ENFORCE');
  await agent.report({
    status: {
      platform: 'windows',
      scope: 'OWN',
      companySetup: false,
      userListed: false,
      dryRun: false,
      state: 'PAUSED',
      proxyOk: null,
    },
  });

  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto('/owner/alerts?kind=TAMPER');
  const alert = page.locator('li').filter({ hasText: name });
  await expect(alert).toContainText('Company MacBook setting does not match this computer');
  await expect(alert).toContainText('Signed in on a Windows computer');
  await alert.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(alert.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);
});

test('own laptops: starts On, Off, Log only, On again, a Windows app with publisher, agent-closed alert, Allow', async ({
  page,
  request,
}, testInfo) => {
  const tag = `${testInfo.project.name}-own-${Date.now() % 1_000_000}`;
  const name = `Own ${tag}`;
  const employee = await createEmployeeViaApi(request, { name, deviceMode: 'PERSONAL' });
  try {
    await stubAudio(page);
    await openAccessRules(page, testInfo.project.name === 'phone');

    // Starts On; Off and Log only need no confirm, On does.
    const own = page.getByRole('group', { name: 'Own laptops' });
    const ownOff = own.getByRole('button', { name: 'Off' });
    const ownLog = own.getByRole('button', { name: 'Log only' });
    const ownOn = own.getByRole('button', { name: 'On (block)' });
    await expect(ownOn).toHaveAttribute('aria-pressed', 'true');
    await ownOff.click();
    await expect(ownOff).toHaveAttribute('aria-pressed', 'true');
    await ownLog.click();
    await expect(ownLog).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('own-mode-help')).toContainText('Nothing is blocked');
    page.once('dialog', (d) => void d.accept());
    await ownOn.click();
    await expect(ownOn).toHaveAttribute('aria-pressed', 'true');

    // A Windows app with its publisher.
    const program = `e2e-${tag}.exe`;
    const winForm = page.getByRole('form', { name: 'Add a Windows app' });
    await winForm.getByLabel('App name').fill(`E2E Win ${tag}`);
    await winForm.getByLabel('Program file').fill(program.toUpperCase());
    await winForm.getByLabel('Publisher (recommended)').fill('E2E Corp');
    await winForm.getByRole('button', { name: 'Add Windows app' }).click();
    const winList = page.getByTestId('win-app-list');
    await expect(winList).toContainText(`${program} · signed by E2E Corp`);

    // The employee's own Windows laptop gets the own-laptop rules with that app.
    const agent = await agentLogin(request, { ...employee, tag, os: 'windows' });
    expect(agent.config.restriction?.ownMode).toBe('ENFORCE');
    expect(agent.config.restriction?.windowsApps).toContainEqual({
      name: program,
      publisher: 'E2E Corp',
    });

    // It reports: blocking on, a Windows app closed twice, the agent was quit in a session.
    const now = new Date();
    const blocked = `blocked-${tag}.exe`;
    await agent.report({
      status: {
        platform: 'windows',
        scope: 'OWN',
        companySetup: false,
        userListed: false,
        dryRun: false,
        state: 'ENFORCING',
        proxyOk: true,
      },
      tamper: [{ localId: randomUUID(), kind: 'AGENT_CLOSED', at: now.toISOString() }],
      attempts: [
        {
          day: istDate(now),
          kind: 'WIN_APP',
          value: blocked,
          label: `Blocked ${tag}`,
          publisher: 'Blocker Inc',
          blocked: true,
          count: 2,
          firstAt: now.toISOString(),
          lastAt: now.toISOString(),
        },
      ],
    });

    const toast = page.getByTestId('toast').filter({ hasText: name });
    await expect(toast).toContainText(
      `${name}: the desktop agent was closed during a work session`,
    );
    await expect.poll(() => beeps(page)).toBe(2);
    await expectNoSideScroll(page);

    // Allow adds the program with the publisher it was signed by.
    await page.reload();
    await page.getByLabel('Team member', { exact: true }).selectOption({ label: name });
    const attempt = page.getByTestId('attempt-list').locator('li').filter({ hasText: blocked });
    await expect(attempt).toContainText('Windows app');
    await expect(attempt).toContainText('Signed by Blocker Inc');
    await expect(attempt).toContainText('2 times');
    await attempt.getByRole('button', { name: 'Allow' }).click();
    await expect(attempt).toContainText('Allowed now');
    await expect(winList).toContainText(`${blocked} · signed by Blocker Inc`);
    await expect(page.getByTestId('own-device-summary')).toContainText('blocking');

    // The agent-closed alert is listed until acknowledged.
    const closed = page
      .locator('li')
      .filter({ hasText: name })
      .filter({ hasText: 'The desktop agent was closed during a work session' });
    await expect(closed.first()).toBeVisible();
    await closed.first().getByRole('button', { name: 'Acknowledge' }).click();
    await expect(closed.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);

    // Left On: the default the other tests expect.
    await expect(ownOn).toHaveAttribute('aria-pressed', 'true');
    await expectNoSideScroll(page);
  } finally {
    await setOwnModeViaApi(request, 'ENFORCE');
  }
});
