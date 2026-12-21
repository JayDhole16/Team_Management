import { PROJECT_REQUESTS_PENDING_MAX } from '@lk/shared';
import { expect, test } from '@playwright/test';
import {
  E2E_OWNER,
  createClientViaApi,
  expectNoSideScroll,
  loginAs,
  sendRequestsViaApi,
} from './fixtures';

test('a client at the limit is told before writing; an accepted request gets its tasks from the AI', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(120_000);
  const name = `Anita ${Date.now()}`;
  const wanted = `Shop ${Date.now()}`;
  const client = await createClientViaApi(request, name);
  const others = Array.from(
    { length: PROJECT_REQUESTS_PENDING_MAX - 1 },
    (_, i) => `Idea ${i + 1}`,
  );
  await sendRequestsViaApi(request, client, [...others, wanted]);

  // The client: the limit is said up front and Send is off.
  await loginAs(page, client.email, client.password, '/client');
  await page.goto('/client/new');
  await expect(page.getByText(/You have 10 requests waiting for an answer/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled();
  await expectNoSideScroll(page);
  await page.screenshot({ path: testInfo.outputPath('limit.png'), fullPage: true });

  // The owner accepts one: its empty project offers the AI's help.
  await page.context().clearCookies();
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto('/owner/clients');
  const card = page.getByRole('listitem').filter({ hasText: wanted });
  await card.getByRole('button', { name: 'Accept' }).click();
  const dialog = page.getByRole('dialog', { name: 'Accept request' });
  const summary = 'Online shop with a cart and UPI payment.';
  await dialog.getByLabel('Summary for your team').fill(summary);
  await dialog.getByRole('button', { name: 'Accept and make the project' }).click();
  await expect(page.getByRole('heading', { name: wanted })).toBeVisible();

  // The AI is given the owner's summary, never the client's words.
  await expect(page.getByLabel('What the AI reads')).toHaveValue(summary);
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/v1/ai/breakdown'));
  await page.getByRole('button', { name: 'Generate tasks with AI' }).click();
  expect((await asked).postDataJSON()).toEqual({ brief: summary });

  const suggested = page.getByRole('region', { name: 'Suggested tasks' });
  await expect(suggested).toBeVisible();
  await expect(page.getByText('not saved yet')).toBeVisible();
  await suggested.getByLabel('Task title').first().fill('Checked by the owner');
  await expectNoSideScroll(page);
  await page.screenshot({ path: testInfo.outputPath('suggested.png'), fullPage: true });
  await suggested.getByRole('button', { name: /^Save \d+ tasks?$/ }).click();

  await expect(suggested).toBeHidden();
  await expect(page.getByText('Let the AI suggest the tasks')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Checked by the owner' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Assign' }).first()).toBeVisible();
});
