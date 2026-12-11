import { expect, test } from '@playwright/test';
import {
  createEmployeeViaApi,
  E2E_OWNER,
  employeeIdViaApi,
  expectNoSideScroll,
  loginAs,
  setJoiningDateViaApi,
} from './fixtures';

/**
 * Phase 17: the owner enters a field worker's salary and their rate per km, makes last month's
 * draft slips, adds a bonus and publishes; the worker opens My salary and downloads the PDF. The
 * 10th / 12th schedule is covered by the server tests with a test clock.
 */

/** 'YYYY-MM' of today in India, moved by `delta` months. */
function istMonth(delta: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const [y, m] = today.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + delta, 15)).toISOString().slice(0, 7);
}

test('salary slip: owner drafts, adds a bonus, publishes; the employee downloads the PDF', async ({
  page,
  browser,
  request,
}, testInfo) => {
  const phone = testInfo.project.name === 'phone';
  const tag = `${testInfo.project.name}${Date.now() % 100_000}`;
  // Desktop uses last month, the phone the month before (the database is shared).
  const monthsBack = phone ? 2 : 1;
  const name = `Sanjay Salary ${tag}`;
  const worker = await createEmployeeViaApi(request, { name, workType: 'FIELD' });
  const workerId = await employeeIdViaApi(request, worker.email);
  await setJoiningDateViaApi(request, workerId, `${istMonth(-2)}-01`);

  // --- Owner: salary and the worker's own rate per km on the Employee page ---
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto(`/owner/employees/${workerId}`);
  const card = page.getByRole('heading', { name: 'Salary', exact: true }).locator('..');
  await card.getByLabel('Monthly salary (₹)').fill('30,000');
  // A field worker's salary needs the rate too.
  await expect(card.getByText('Enter the rate per km (0 if none)')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Save salary' })).toBeDisabled();
  await card.getByLabel('Travelling allowance per km (₹)').fill('3.50');
  await card.getByRole('button', { name: 'Save salary' }).click();
  await expect(card.getByText('Saved.')).toBeVisible();
  await page.reload();
  await expect(card.getByLabel('Travelling allowance per km (₹)')).toHaveValue('3.50');

  await page.goto('/owner/salary');
  await expect(page.getByRole('heading', { level: 1, name: 'Salary' })).toBeVisible();
  if (phone) await page.getByRole('button', { name: 'Previous month' }).click();
  await page.getByRole('button', { name: 'Make draft slips' }).click();
  await expect(page.getByText(/Done: \d+ made\./)).toBeVisible();
  const row = page.getByTestId('salary-slip-list').getByRole('link', { name: new RegExp(name) });
  await expect(row).toContainText('Draft');
  if (phone) await expectNoSideScroll(page);
  await row.click();

  // --- The slip: no hours worked in the test, so the bonus is the total ---
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByTestId('slip-breakdown')).toContainText('Monthly salary');
  await expect(page.getByTestId('slip-breakdown')).toContainText('₹30,000');
  await expect(page.getByTestId('slip-breakdown')).toContainText('0.0 km × ₹3.50');
  await page.getByLabel('What for').fill('Festival bonus');
  await page.getByLabel('Amount (₹)').fill('1500');
  await page.getByRole('button', { name: 'Add line' }).click();
  await expect(page.getByTestId('pay-lines')).toContainText('Festival bonus');
  await expect(page.getByTestId('slip-total')).toHaveText('₹1,500');
  await page.getByRole('button', { name: 'Publish now' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Published', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unlock to correct' })).toBeVisible();
  if (phone) await expectNoSideScroll(page);

  const ownerDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF' }).click();
  const ownerPdf = await ownerDownload;
  expect(ownerPdf.suggestedFilename()).toBe(
    `salary-slip-${istMonth(-monthsBack)}-sanjay-salary-${tag.toLowerCase()}.pdf`,
  );

  // --- The employee: My salary and the PDF ---
  const context = await browser.newContext({ ...testInfo.project.use, acceptDownloads: true });
  const emp = await context.newPage();
  await loginAs(emp, worker.email, worker.password, '/me');
  await emp.goto('/me/hours');
  await emp.getByRole('link', { name: 'My salary' }).first().click();
  await expect(emp.getByRole('heading', { level: 1, name: 'My salary' })).toBeVisible();
  await expect(emp.getByTestId('my-salary-list')).toContainText('₹1,500');
  await expect(emp.getByTestId('slip-breakdown')).toContainText('Bonus: Festival bonus');
  await expect(emp.getByTestId('slip-total')).toHaveText('₹1,500');
  if (phone) await expectNoSideScroll(emp);
  const download = emp.waitForEvent('download');
  await emp.getByRole('button', { name: 'Download PDF' }).click();
  const pdf = await download;
  expect(pdf.suggestedFilename()).toMatch(/^salary-slip-\d{4}-\d{2}-sanjay-salary-/);
  const path = await pdf.path();
  expect(path).toBeTruthy();
  await context.close();
});
