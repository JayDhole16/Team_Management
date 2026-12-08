import { INVALID_CODE_MESSAGE } from '@lk/shared';
import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  E2E_OWNER,
  EMPLOYEE_PASSWORD,
  clockToSec,
  loginAs,
  newPerson,
  setCameraScene,
  uniqueEmail,
} from './fixtures';

// BUILD_PLAN Phase 3: owner generates code -> employee registers -> logs in -> timer runs ->
// stop -> resume. Runs on desktop and at phone width.
test('owner invites, employee registers, and the work timer runs', async ({
  page,
  browser,
  request,
}, testInfo) => {
  const note = `E2E ${testInfo.project.name} ${Date.now()}`;
  const employeeName = `Test ${testInfo.project.name === 'phone' ? 'Phone' : 'Desktop'} Employee`;
  const employeeEmail = uniqueEmail(testInfo.project.name);

  // --- Owner creates an invite code ---
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  if (testInfo.project.name === 'phone') {
    // Phone tab bar: Overview, Live, Alerts, Tasks, More (Employees is under More).
    await page.getByTestId('tab-bar').getByRole('link', { name: 'More' }).click();
    await page.getByRole('main').getByRole('link', { name: 'Employees', exact: true }).click();
  } else {
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Employees', exact: true })
      .click();
  }
  await expect(page.getByRole('heading', { name: 'Employees' })).toBeVisible();
  await page.getByRole('button', { name: 'Add new employee' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add new employee' });
  await dialog.getByRole('button', { name: 'Generate code' }).click();
  await expect(dialog.getByText('Choose the device type.')).toBeVisible(); // required, no default
  await dialog.getByRole('radio', { name: /Personal laptop/ }).check();
  await dialog.getByLabel('Note (optional)').fill(note);
  await dialog.getByRole('button', { name: 'Generate code' }).click();

  const codeText = (await dialog.getByTestId('access-code').innerText()).trim();
  expect(codeText).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  await expect(dialog.getByText(/Expires in (10:00|09:[0-5]\d)/)).toBeVisible();
  await expect(dialog.getByText(/shown only once/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();

  // The code is shown only once: gone from the page and not in the invites list.
  await expect(page.getByText(codeText)).toHaveCount(0);
  await page.goto('/owner/invites');
  const inviteRow = page.getByRole('listitem').filter({ hasText: note });
  await expect(inviteRow.getByText('Waiting')).toBeVisible();
  await expect(page.getByText(codeText)).toHaveCount(0);

  // --- New employee registers in a separate browser ---
  const empContext = await browser.newContext();
  const emp = await empContext.newPage();
  await emp.goto('/login');
  await emp.getByRole('link', { name: 'Register as employee' }).click();

  await emp.getByLabel('Access code').fill('ABCD-EFGH');
  await emp.getByRole('button', { name: 'Continue' }).click();
  await expect(emp.getByRole('alert')).toHaveText(INVALID_CODE_MESSAGE);

  await emp.getByLabel('Access code').fill(codeText.toLowerCase()); // case-insensitive
  await emp.getByRole('button', { name: 'Continue' }).click();
  await expect(emp.getByRole('heading', { name: 'Your details' })).toBeVisible();
  await expect(emp.getByText('Personal laptop')).toBeVisible(); // read-only, set by the owner
  await emp.getByLabel('Full name').fill(employeeName);
  await emp.getByLabel('Email').fill(employeeEmail);
  await emp.getByLabel('Password', { exact: true }).fill(EMPLOYEE_PASSWORD);
  await emp.getByLabel('Password again').fill(EMPLOYEE_PASSWORD);
  await emp.getByLabel('Job role').selectOption({ index: 1 });
  await emp.getByLabel('Phone', { exact: true }).fill('+91 98765 43210');
  await emp.getByLabel('Emergency contact name').fill('Sunita Sharma');
  await emp.getByLabel('Emergency contact phone').fill('+91 91234 56789');
  await emp.getByLabel('This is my own laptop').check();
  await emp.getByRole('button', { name: 'Continue' }).click();

  await expect(emp.getByRole('heading', { name: 'Consent' })).toBeVisible();
  await expect(emp.getByText(/Profile photo/)).toBeVisible();
  await emp.getByLabel('I have read this and I agree').check();
  await emp.getByRole('button', { name: 'Continue' }).click();

  // Face scan (the stand-in engine "sees" one new person through Chromium's test camera).
  await expect(emp.getByRole('button', { name: 'Finish registration' })).toBeDisabled();
  await setCameraScene(emp, [newPerson()]);
  await emp.getByRole('button', { name: 'Start face scan' }).click();
  await expect(emp.getByTestId('camera-indicator')).toBeVisible();
  await expect(emp.getByTestId('photo-preview')).toBeVisible({ timeout: 30_000 });
  await emp.getByRole('button', { name: 'Use this photo' }).click();
  await expect(emp.getByText(/Face scan complete/)).toBeVisible();
  // The camera is off once the scan is done.
  await expect(emp.getByTestId('camera-indicator')).toHaveCount(0);
  await emp.getByRole('button', { name: 'Finish registration' }).click();
  await expect(emp.getByText('You are registered.')).toBeVisible();
  await emp.getByRole('link', { name: 'Log in' }).click();

  // --- Employee logs in: nothing starts until Start day, then the timer runs ---
  await emp.getByLabel('Email').fill(employeeEmail);
  await emp.getByLabel('Password', { exact: true }).fill(EMPLOYEE_PASSWORD);
  await emp.getByRole('button', { name: 'Log in' }).click();
  await expect(emp).toHaveURL(/\/me$/);
  const timer = emp.getByTestId('session-timer');
  await expect(emp.getByText('Not started', { exact: true })).toBeVisible();
  await expect(timer).toHaveText('--:--:--');
  await emp.getByRole('button', { name: 'Start day' }).click();
  await expect(emp.getByText('Working', { exact: true })).toBeVisible();
  // Started on the web without the desktop agent: nothing counts yet (decided 2026-12-08).
  await expect(emp.getByTestId('waiting-for-agent')).toBeVisible();
  await expect(timer).toHaveText('00:00:00');
  // The desktop agent starts (played through the API): the timer runs.
  await agentHeartbeat(request, employeeEmail);
  await expect(emp.getByTestId('waiting-for-agent')).toHaveCount(0);
  await expect(timer).toHaveText(/^\d{2}:\d{2}:\d{2}$/);
  const t1 = clockToSec(await timer.innerText());
  await expect.poll(async () => clockToSec(await timer.innerText())).toBeGreaterThanOrEqual(t1 + 2);

  // Reload keeps the timer (derived from the server's start time, not reset to zero).
  const beforeReload = clockToSec(await timer.innerText());
  await emp.reload();
  await expect(timer).toHaveText(/^\d{2}:\d{2}:\d{2}$/);
  expect(clockToSec(await timer.innerText())).toBeGreaterThanOrEqual(beforeReload);

  // Nothing secret is kept in browser storage (the password, or any token).
  const stored = await emp.evaluate(() =>
    JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]),
  );
  expect(stored).not.toContain(EMPLOYEE_PASSWORD);
  expect(stored).not.toContain('eyJ'); // JWT prefix

  // Stop (break) and Resume.
  await emp.getByRole('button', { name: 'Stop session (break)' }).click();
  await expect(emp.getByText('On break', { exact: true })).toBeVisible();
  await expect(timer).toHaveText('--:--:--');
  await emp.getByRole('button', { name: 'Resume' }).click();
  await expect(emp.getByText('Working', { exact: true })).toBeVisible();
  await agentHeartbeat(request, employeeEmail);
  await expect(timer).toHaveText(/^00:00:\d{2}$/); // a new session starts from zero

  // End day (with a confirm): the day summary, and the owner sees "Day ended".
  await emp.getByRole('button', { name: 'End day' }).click();
  await emp.getByRole('dialog').getByRole('button', { name: 'End day' }).click();
  await expect(emp.getByText('Day ended', { exact: true })).toBeVisible();
  await expect(emp.getByText(/^Today you worked /)).toBeVisible();
  await expect(timer).toHaveText('--:--:--');
  await page.goto('/owner/live');
  await expect(page.getByTestId('live-card').filter({ hasText: employeeName })).toHaveAttribute(
    'data-status',
    'DAY_ENDED',
  );
  // Start work again (with a confirm).
  await emp.getByRole('button', { name: 'Start work again' }).click();
  await emp.getByRole('dialog').getByRole('button', { name: 'Start work again' }).click();
  await expect(emp.getByText('Working', { exact: true })).toBeVisible();

  // --- Owner sees the code used and the new employee ---
  await page.goto('/owner/invites');
  await expect(
    page.getByRole('listitem').filter({ hasText: note }).getByText('Used'),
  ).toBeVisible();
  await page.goto('/owner/employees');
  await expect(page.getByText(employeeName).filter({ visible: true })).toBeVisible();

  await empContext.close();
});

/** One heartbeat from the employee's desktop agent, played through the API. */
async function agentHeartbeat(api: APIRequestContext, email: string) {
  const login = await api.post('/api/v1/auth/login', {
    data: { email, password: EMPLOYEE_PASSWORD },
  });
  expect(login.ok()).toBeTruthy();
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  const res = await api.post('/api/v1/agent/heartbeat', {
    headers: { authorization: `Bearer ${token}` },
    data: { heartbeats: [{ at: new Date().toISOString(), state: 'ACTIVE' }] },
  });
  expect(res.ok(), `heartbeat: ${res.status()}`).toBeTruthy();
}
