import { INVALID_CODE_MESSAGE } from '@lk/shared';
import { expect, test } from '@playwright/test';
import { E2E_OWNER, expectNoSideScroll, loginAs } from './fixtures';

// Runs only in the "phone" project (390 px wide, touch).

test('public pages fit a phone screen', async ({ page }) => {
  for (const path of ['/login', '/register', '/forgot-password']) {
    await page.goto(path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expectNoSideScroll(page);
  }
});

test('owner pages work at phone width with the bottom tab bar', async ({ page, browser }) => {
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  const tabs = page.getByTestId('tab-bar');
  await expect(tabs).toBeVisible();
  // docs/SCREENS.md: Overview, Live, Alerts, Chats, More (Chats took the Tasks tab in Phase 18).
  for (const name of ['Overview', 'Live', 'Alerts', 'Chats', 'More']) {
    await expect(tabs.getByRole('link', { name })).toBeVisible();
  }
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();

  const headings: Record<string, RegExp> = {
    Live: /^Live status$/,
    Alerts: /^Alerts/,
    Chats: /^Chats$/,
    More: /^More$/,
    Overview: /^Hello, /,
  };
  for (const [name, heading] of Object.entries(headings)) {
    await tabs.getByRole('link', { name }).click();
    // Measure the new page, not the old one or a spinner.
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expectNoSideScroll(page);
  }

  // Tasks, Updates, Employees, Departments, Holidays, Salary, Projects, Completion, Invites and
  // (Phase 19) Clients are under More, in groups.
  for (const [link, heading] of [
    ['Tasks', /^Tasks$/],
    ['Updates', /^Updates/],
    ['Clients', /^Clients$/],
    ['Team members', /^Team members$/],
    ['Departments', /^Departments$/],
    ['Holidays', /^Holidays$/],
    ['Salary', /^Salary$/],
    ['Projects', /^Projects$/],
    ['Completion', /^Completion$/],
    ['Invites and codes', /^Invites and codes$/],
  ] as const) {
    await tabs.getByRole('link', { name: 'More' }).click();
    await page.getByRole('main').getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    await expectNoSideScroll(page);
  }

  // Add new employee works on a phone; the code is big and the buttons easy to tap.
  await tabs.getByRole('link', { name: 'More' }).click();
  await page.getByRole('main').getByRole('link', { name: 'Team members' }).click();
  await page.getByRole('button', { name: 'Add new team member' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add new team member' });
  await dialog.getByRole('radio', { name: /Company MacBook/ }).check();
  await dialog.getByRole('button', { name: 'Generate code' }).click();
  await expect(dialog.getByTestId('access-code')).toBeVisible();
  const codeText = (await dialog.getByTestId('access-code').innerText()).trim();
  for (const name of ['Copy', 'Revoke', 'Done']) {
    const box = await dialog.getByRole('button', { name, exact: true }).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await expectNoSideScroll(page);

  // Revoke from the panel works too.
  await dialog.getByRole('button', { name: 'Revoke' }).click();
  await expect(dialog.getByText('Revoked. This code no longer works.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();

  // A revoked code gets the same generic message as a wrong or expired one.
  const visitor = await browser.newPage();
  await visitor.goto('/register');
  await visitor.getByLabel('Access code').fill(codeText);
  await visitor.getByRole('button', { name: 'Continue' }).click();
  await expect(visitor.getByRole('alert')).toHaveText(INVALID_CODE_MESSAGE);
  await visitor.close();
});
