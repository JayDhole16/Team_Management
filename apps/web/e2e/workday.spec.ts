import { expect, test, type Page } from '@playwright/test';
import {
  createEmployeeViaApi,
  E2E_OWNER,
  employeeIdViaApi,
  istSundayToday,
  loginAs,
} from './fixtures';

/**
 * Phase 16: breaks (Lunch 30 min once, Tea 15 min twice), "Your breaks for today are over", an
 * extra break asked from the owner and approved, holidays and paid leave. Reminders and the
 * overrun / day alerts depend on time passing; the server tests cover them with a test clock.
 */

async function takeAndResume(emp: Page, choice: RegExp, line: RegExp) {
  await emp.getByRole('button', { name: 'Take a break' }).click();
  await emp
    .getByRole('dialog', { name: 'Take a break' })
    .getByRole('button', { name: choice })
    .click();
  await expect(emp.getByText('On break', { exact: true })).toBeVisible();
  await expect(emp.getByTestId('break-status')).toContainText(line);
  await emp.getByRole('button', { name: 'Resume' }).click();
  await expect(emp.getByText('Working', { exact: true })).toBeVisible();
}

test('breaks, then an extra break the owner approves', async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.skip(istSundayToday(), 'No break rules on Sundays (decided 2026-12-10)');
  const tag = `${testInfo.project.name}.${Date.now() % 100_000}`;
  const name = `Bina Breaks ${tag}`;
  const worker = await createEmployeeViaApi(request, { name });

  // --- The employee: the picker offers Lunch and Tea while they fit ---
  const context = await browser.newContext(testInfo.project.use);
  const emp = await context.newPage();
  await loginAs(emp, worker.email, worker.password, '/me');
  await emp.getByRole('button', { name: 'Start day' }).click();
  await expect(emp.getByText('Working', { exact: true })).toBeVisible();

  await emp.getByRole('button', { name: 'Take a break' }).click();
  const picker = emp.getByRole('dialog', { name: 'Take a break' });
  await expect(picker.getByTestId('break-left')).toContainText('1h of your 1 hour break left');
  await expect(picker.getByRole('button', { name: 'Lunch break · 30 min' })).toBeVisible();
  await expect(picker.getByRole('button', { name: 'Tea break · 15 min' })).toBeVisible();
  await picker.getByRole('button', { name: 'Cancel' }).click();

  await takeAndResume(emp, /^Lunch break/, /Lunch break · back by \d{2}:\d{2}/);
  await takeAndResume(emp, /^Tea break/, /Tea break · back by/);
  await takeAndResume(emp, /^Tea break/, /Tea break · back by/);

  // --- All three used: the breaks are over; ask the owner for 20 minutes ---
  await emp.getByRole('button', { name: 'Take a break' }).click();
  const over = emp.getByRole('dialog', { name: 'Your breaks for today are over' });
  await expect(over.getByRole('button', { name: 'End day' })).toBeVisible();
  await over.getByRole('button', { name: 'Ask for an extra break' }).click();
  await over.getByLabel('How many minutes?').fill('70');
  await over.getByRole('button', { name: 'Send to the owner' }).click();
  await expect(over.getByText('Ask for 5 to 60 minutes.')).toBeVisible();
  await over.getByLabel('How many minutes?').fill('20');
  await over.getByRole('button', { name: 'Send to the owner' }).click();
  await expect(emp.getByRole('dialog', { name: 'Extra break' })).toContainText(
    'waiting for the owner',
  );
  await emp
    .getByRole('dialog', { name: 'Extra break' })
    .getByRole('button', { name: 'Keep working' })
    .click();
  await expect(emp.getByTestId('break-request-line')).toContainText('Extra break (20 min) asked');

  // --- The owner sees the minutes and approves ---
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  // All alerts: an answered request is acknowledged, so it leaves the open list.
  await page.goto('/owner/alerts?show=all');
  const card = page.getByRole('main').getByRole('listitem').filter({ hasText: name });
  await expect(card.getByText('Extra break asked: 20 min')).toBeVisible();
  // A waiting request is answered, never just acknowledged.
  await expect(card.getByRole('button', { name: 'Acknowledge' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Approve 20 min' }).click();
  await expect(card.getByTestId('break-request-outcome')).toContainText('Approved by E2E Owner');

  // --- The employee is told at once, and starts the approved break ---
  await expect(emp.getByText('Extra break approved').first()).toBeVisible();
  await expect(emp.getByTestId('break-request-line')).toContainText('The owner approved');
  await emp.getByRole('button', { name: 'Take a break' }).click();
  await emp.getByRole('button', { name: 'Start approved break' }).click();
  await expect(emp.getByText('On break', { exact: true })).toBeVisible();
  await expect(emp.getByTestId('break-status')).toContainText('Extra break · back by');
  await context.close();
});

test('the owner adds holidays and paid leave', async ({ page, request }, testInfo) => {
  const tag = `${testInfo.project.name}.${Date.now() % 100_000}`;
  // Far in the future, so no other test's "today" is a holiday. Desktop and phone use their own.
  const year = testInfo.project.name === 'phone' ? 2031 : 2030;
  const worker = await createEmployeeViaApi(request, { name: `Lata Leave ${tag}` });
  const workerId = await employeeIdViaApi(request, worker.email);

  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto('/owner/holidays');
  await expect(page.getByRole('heading', { level: 1, name: 'Holidays' })).toBeVisible();
  await page.getByLabel('Date').fill(`${year}-11-05`);
  await page.getByLabel('Name').fill('Diwali');
  await page.getByRole('button', { name: 'Add holiday' }).click();
  await expect(page.getByTestId('holiday-year')).toHaveText(String(year));
  const row = page.getByTestId('holiday-row').filter({ hasText: 'Diwali' });
  await expect(row).toContainText('5 Nov');

  await row.getByRole('button', { name: 'Rename' }).click();
  await page.getByLabel(/New name for/).fill('Diwali (Lakshmi Puja)');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('holiday-row').filter({ hasText: 'Lakshmi Puja' })).toBeVisible();

  // The same day twice is refused in plain words.
  await page.getByLabel('Date').fill(`${year}-11-05`);
  await page.getByLabel('Name').fill('Again');
  await page.getByRole('button', { name: 'Add holiday' }).click();
  await expect(page.getByRole('alert')).toBeVisible();

  // --- Paid leave over the holiday and a Sunday: both are skipped ---
  await page.goto(`/owner/employees/${workerId}`);
  const leave = page.getByRole('heading', { name: 'Paid leave' }).locator('..');
  await leave.getByLabel('From').fill(`${year}-11-04`);
  await leave.getByLabel('To (leave empty for one day)').fill(`${year}-11-11`);
  await leave.getByRole('button', { name: 'Add paid leave' }).click();
  const result = page.getByTestId('paid-leave-result');
  await expect(result).toContainText('(holiday)');
  await expect(result).toContainText('(Sunday)');
  await expect(result).toContainText(/Added \d+ days\./);
  // The list shows the year it was added for: move to it.
  const now = new Date().getFullYear();
  for (let y = now; y < year; y += 1) {
    await leave.getByRole('button', { name: 'Next year' }).click();
  }
  const list = page.getByTestId('paid-leave-list');
  await expect(list.getByRole('listitem').first()).toBeVisible();
  const before = await list.getByRole('listitem').count();
  await list
    .getByRole('button', { name: /^Remove paid leave on/ })
    .first()
    .click();
  await expect(list.getByRole('listitem')).toHaveCount(before - 1);

  // --- A holiday on a paid-leave day removes that leave (decided 2026-12-11) ---
  await page.goto('/owner/holidays');
  await page.getByLabel('Date').fill(`${year}-11-06`);
  await page.getByLabel('Name').fill('Founders Day');
  await page.getByRole('button', { name: 'Add holiday' }).click();
  await expect(page.getByTestId('holiday-added')).toHaveText(
    'Founders Day added. Paid leave on that day was removed for 1 team member.',
  );
  await page.goto(`/owner/employees/${workerId}`);
  for (let y = now; y < year; y += 1) {
    await leave.getByRole('button', { name: 'Next year' }).click();
  }
  await expect(list.getByRole('listitem')).toHaveCount(before - 2);

  // Clean up the holiday (a fresh database each run, but keep the page tidy for the next test).
  await page.goto('/owner/holidays');
  for (let y = now; y < year; y += 1) {
    await page.getByRole('button', { name: 'Next year' }).click();
  }
  const saved = page.getByTestId('holiday-row').filter({ hasText: 'Lakshmi Puja' });
  await saved.getByRole('button', { name: 'Remove' }).click();
  await page
    .getByRole('dialog', { name: 'Remove this holiday?' })
    .getByRole('button', { name: 'Remove holiday' })
    .click();
  await expect(page.getByTestId('holiday-row').filter({ hasText: 'Lakshmi Puja' })).toHaveCount(0);
  const founders = page.getByTestId('holiday-row').filter({ hasText: 'Founders Day' });
  await founders.getByRole('button', { name: 'Remove' }).click();
  await page
    .getByRole('dialog', { name: 'Remove this holiday?' })
    .getByRole('button', { name: 'Remove holiday' })
    .click();
  await expect(founders).toHaveCount(0);
});
