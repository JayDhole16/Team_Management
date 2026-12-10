import { expect, test } from '@playwright/test';
import { createDirectTaskViaApi, createEmployeeViaApi, E2E_OWNER, loginAs } from './fixtures';

/**
 * Phase 15: freelancers. The owner sets a price on a task; the freelancer picks it as "Working
 * on" (which starts it) and sees the price and the time on it.
 */
test('the owner prices a task; the freelancer works on it and sees the price', async ({
  page,
  browser,
  request,
}, testInfo) => {
  const tag = `${testInfo.project.name}.${Date.now() % 100_000}`;
  const freelancer = await createEmployeeViaApi(request, {
    name: `Farah Freelance ${tag}`,
    workType: 'FREELANCER',
  });
  const title = `Logo design ${tag}`;
  const taskId = await createDirectTaskViaApi(request, freelancer.email, title);

  // --- The owner sets the price on the Tasks board ---
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto('/owner/tasks');
  const card = page.getByTestId('board-task').filter({ hasText: title, visible: true });
  await card.getByText('Details').click();
  await card.getByLabel('Price in rupees (optional)').fill('5,000');
  await card.getByRole('button', { name: 'Save price' }).click();
  await expect(card.getByText('Price saved.')).toBeVisible();
  await expect(card.getByText('Price: ₹5,000')).toBeVisible();

  // --- The freelancer: "Working on" needs Start day; picking starts the task ---
  const context = await browser.newContext(testInfo.project.use);
  const emp = await context.newPage();
  await loginAs(emp, freelancer.email, freelancer.password, '/me');
  const task = emp.getByLabel('Task');
  await expect(task).toBeDisabled();
  await expect(emp.getByText('Start your day to pick a task.')).toBeVisible();
  await emp.getByRole('button', { name: 'Start day' }).click();
  await expect(task).toBeEnabled();
  await task.selectOption(taskId);
  await expect(emp.getByTestId('working-on-time')).toContainText('Time on this task');

  await emp.goto('/me/tasks');
  await emp.getByRole('tab', { name: /In progress/ }).click();
  const mine = emp.getByRole('tabpanel').getByRole('listitem').filter({ hasText: title });
  await expect(mine.getByText('Working on now')).toBeVisible();
  await expect(mine.getByText(/Price: ₹5,000/)).toBeVisible();

  // A break clears the pick.
  await emp.goto('/me');
  await emp.getByRole('button', { name: 'Stop session (break)' }).click();
  await expect(emp.getByLabel('Task')).toHaveValue('');
  await context.close();
});
