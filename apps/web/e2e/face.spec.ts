import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAKE_ENGINE_NAME } from '@lk/face';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  createEmployeeViaApi,
  E2E_OWNER,
  EMPLOYEE_PASSWORD,
  loginAs,
  newPerson,
  setCameraScene,
  uniqueEmail,
} from './fixtures';

// Phase 9: the face step of registration, the duplicate-face check, the owner's view of the
// profile photo and a face re-scan. The e2e web build uses a stand-in face engine
// (VITE_LK_E2E=1): who is "at the camera" is set with setCameraScene.

async function ownerToken(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/v1/auth/login', { data: E2E_OWNER });
  return ((await res.json()) as { data: { accessToken: string } }).data.accessToken;
}

async function inviteCode(request: APIRequestContext): Promise<string> {
  const res = await request.post('/api/v1/codes/invite', {
    headers: { authorization: `Bearer ${await ownerToken(request)}` },
    data: { deviceMode: 'PERSONAL' },
  });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { data: { code: string } }).data.code;
}

async function employeeId(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.get('/api/v1/employees', {
    headers: { authorization: `Bearer ${await ownerToken(request)}` },
  });
  const list = ((await res.json()) as { data: { id: string; email: string }[] }).data;
  const found = list.find((e) => e.email === email);
  expect(found, email).toBeDefined();
  return found?.id ?? '';
}

/** The wizard up to the face step. */
async function wizardToFace(page: Page, code: string, name: string, email: string) {
  await page.goto('/register');
  await page.getByLabel('Access code').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Full name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(EMPLOYEE_PASSWORD);
  await page.getByLabel('Password again').fill(EMPLOYEE_PASSWORD);
  await page.getByLabel('Job role').selectOption({ index: 1 });
  await page.getByLabel('Phone', { exact: true }).fill('+91 98765 43210');
  await page.getByLabel('Emergency contact name').fill('Sunita Sharma');
  await page.getByLabel('Emergency contact phone').fill('+91 91234 56789');
  await page.getByLabel('This is my own laptop').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('I have read this and I agree').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('button', { name: 'Start face scan' })).toBeVisible();
}

async function scanFace(page: Page, person: number) {
  await setCameraScene(page, [person]);
  await page.getByRole('button', { name: 'Start face scan' }).click();
  await expect(page.getByTestId('photo-preview')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Use this photo' }).click();
}

test('the same face cannot register twice; the owner is alerted and sees the photo', async ({
  browser,
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const person = newPerson();
  const firstName = `Face Owner ${Date.now() % 100000}`;
  const firstEmail = uniqueEmail('face1');

  const first = await browser.newContext();
  const a = await first.newPage();
  await wizardToFace(a, await inviteCode(request), firstName, firstEmail);
  await scanFace(a, person);
  await a.getByRole('button', { name: 'Finish registration' }).click();
  await expect(a.getByText('You are registered.')).toBeVisible();
  await first.close();

  // The same person again, with another code and email: one plain message, back to the start.
  const second = await browser.newContext();
  const b = await second.newPage();
  await wizardToFace(b, await inviteCode(request), 'Someone Else', uniqueEmail('face2'));
  await scanFace(b, person);
  await b.getByRole('button', { name: 'Finish registration' }).click();
  await expect(b.getByRole('alert')).toHaveText(
    'Registration could not be completed. Please ask the owner for help.',
  );
  await expect(b.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  // It never says who the face matched.
  await expect(b.getByText(firstName)).toHaveCount(0);
  await second.close();

  // The owner: a security alert naming the first employee, and their profile photo.
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto('/owner/alerts');
  const alert = page.locator('section').filter({ hasText: `the face matches ${firstName}` });
  await expect(alert).toBeVisible();
  // Acknowledge it, so later tests start without open alerts.
  await alert.getByRole('button', { name: 'Acknowledge' }).click();
  // It leaves the Open list.
  await expect(alert).toHaveCount(0);
  await page.goto(`/owner/employees/${await employeeId(request, firstEmail)}`);
  await expect(page.getByTestId('employee-photo')).toBeVisible();
  await expect(page.getByText(/^Enrolled on/)).toBeVisible();
});

test('a blocked camera says how to fix it', async ({ browser, request }) => {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  const page = await context.newPage();
  await wizardToFace(page, await inviteCode(request), 'Camera Blocked', uniqueEmail('cam'));
  await page.getByRole('button', { name: 'Start face scan' }).click();
  await expect(page.getByRole('alert')).toContainText('Camera access is blocked');
  await expect(page.getByRole('button', { name: 'Finish registration' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await context.close();
});

test('a face re-scan code on the Profile page replaces the face', async ({ page, request }) => {
  test.setTimeout(90_000);
  const { email, password } = await createEmployeeViaApi(request, { name: 'Rescan Tester' });
  const id = await employeeId(request, email);
  const res = await request.post(`/api/v1/codes/face-rescan/${id}`, {
    headers: { authorization: `Bearer ${await ownerToken(request)}` },
  });
  const { code } = ((await res.json()) as { data: { code: string } }).data;

  await loginAs(page, email, password, '/me');
  await page.goto('/me/profile');
  await page.getByRole('button', { name: 'Enter a face re-scan code' }).click();
  await page.getByLabel('Re-scan code from the owner').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  // The card then refreshes the session (to show the new scan). A reload that cuts that request
  // off looks like refresh-token reuse and signs out (PROGRESS, Phase 12 note), so wait for it.
  const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/v1/auth/refresh'));
  await scanFace(page, newPerson());
  await expect(page.getByText('Your face scan was updated.')).toBeVisible();
  await refreshed;

  // The code is used up: a second try is refused with the generic message.
  await page.reload();
  await page.getByRole('button', { name: 'Enter a face re-scan code' }).click();
  await page.getByLabel('Re-scan code from the owner').fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  await scanFace(page, newPerson());
  await expect(
    page.getByText('This code is invalid or has expired', { exact: false }),
  ).toBeVisible();
});

test('a production web build contains the real face library and never the e2e stand-in', () => {
  test.skip(test.info().project.name !== 'desktop', 'one build is enough');
  test.setTimeout(180_000);
  const webDir = fileURLToPath(new URL('..', import.meta.url));
  const env = { ...process.env };
  delete env.VITE_LK_E2E;
  execSync('pnpm build', { cwd: webDir, stdio: 'pipe', env });
  const assets = join(webDir, 'dist', 'assets');
  const files = readdirSync(assets).filter((f) => f.endsWith('.js'));
  expect(files.some((f) => f.startsWith('human.esm'))).toBe(true);
  for (const f of files) {
    expect(readFileSync(join(assets, f), 'utf8').includes(FAKE_ENGINE_NAME), f).toBe(false);
  }
});
