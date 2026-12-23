import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import {
  E2E_OWNER,
  EMPLOYEE_PASSWORD,
  createEmployeeViaApi,
  expectNoSideScroll,
  loginAs,
  newPerson,
  setCameraScene,
  uniqueEmail,
} from './fixtures';

/**
 * Phase 15: field workers. They use the website on their phone with no desktop agent; the
 * location is read at Start day, "Check in here" and End day, and (2026-12-11) the route is
 * measured while they work with My Day open. They see their own km; the owner sees the visits.
 */

const OFFICE = { latitude: 18.9398, longitude: 72.8355 };
const CLIENT = { latitude: 19.0544, longitude: 72.8406 };

/** A browser for the field worker, with the location allowed (or not). */
async function fieldWorkerPage(
  browser: Browser,
  testInfo: TestInfo,
  allowLocation: boolean,
): Promise<Page> {
  const context = await browser.newContext({
    ...testInfo.project.use,
    permissions: allowLocation ? ['geolocation', 'camera'] : ['camera'],
    ...(allowLocation ? { geolocation: OFFICE } : {}),
  });
  return context.newPage();
}

async function openOwnerPage(page: Page, testInfo: TestInfo, name: 'Team members' | 'Field visits') {
  if (testInfo.project.name === 'phone') {
    await page.getByTestId('tab-bar').getByRole('link', { name: 'More' }).click();
    await page.getByRole('main').getByRole('link', { name, exact: true }).click();
  } else {
    await page
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name, exact: true })
      .click();
  }
  await expect(page.getByRole('heading', { name })).toBeVisible();
}

test('a field worker: invite, register, a day with check-ins, and the owner sees the visits', async ({
  page,
  browser,
}, testInfo) => {
  const tag = `${testInfo.project.name}.${Date.now() % 100_000}`;
  const name = `Farhan Field ${tag}`;
  const email = uniqueEmail('field');

  // --- The owner invites a field worker: no device type to choose ---
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await openOwnerPage(page, testInfo, 'Team members');
  await page.getByRole('button', { name: 'Add new team member' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add new team member' });
  await expect(dialog.getByRole('radio', { name: /Office worker/ })).toBeChecked();
  await dialog.getByRole('radio', { name: /Field worker/ }).check();
  await expect(dialog.getByRole('radio', { name: /Personal laptop/ })).toHaveCount(0);
  await dialog.getByLabel('Note (optional)').fill(`field ${tag}`);
  await dialog.getByRole('button', { name: 'Generate code' }).click();
  const code = (await dialog.getByTestId('access-code').innerText()).trim();
  await dialog.getByRole('button', { name: 'Done' }).click();

  // --- They register on their phone: work type shown, no device to confirm ---
  const worker = await fieldWorkerPage(browser, testInfo, true);
  await worker.goto('/register');
  await worker.getByLabel('Access code').fill(code);
  await worker.getByRole('button', { name: 'Continue' }).click();
  await expect(worker.getByText('Field worker', { exact: true })).toBeVisible();
  await expect(worker.getByText('This is my own laptop')).toHaveCount(0);
  await worker.getByLabel('Full name').fill(name);
  await worker.getByLabel('Email').fill(email);
  await worker.getByLabel('Password', { exact: true }).fill(EMPLOYEE_PASSWORD);
  await worker.getByLabel('Password again').fill(EMPLOYEE_PASSWORD);
  await worker.getByLabel('Job role').selectOption({ index: 1 });
  await worker.getByLabel('Phone', { exact: true }).fill('+91 98765 43210');
  await worker.getByLabel('Emergency contact name').fill('Ayesha Ali');
  await worker.getByLabel('Emergency contact phone').fill('+91 91234 56789');
  await worker.getByRole('button', { name: 'Continue' }).click();
  await expect(worker.getByText(/never runs in the background/)).toBeVisible();
  await worker.getByLabel('I have read this and I agree').check();
  await worker.getByRole('button', { name: 'Continue' }).click();
  await setCameraScene(worker, [newPerson()]);
  await worker.getByRole('button', { name: 'Start face scan' }).click();
  await expect(worker.getByTestId('photo-preview')).toBeVisible({ timeout: 30_000 });
  await worker.getByRole('button', { name: 'Use this photo' }).click();
  await worker.getByRole('button', { name: 'Finish registration' }).click();
  await expect(worker.getByText(/You work from your phone/)).toBeVisible();
  await expect(worker.getByText(/install the Leaders Key desktop agent/)).toHaveCount(0);

  // --- My Day: no desktop agent texts; the location is saved at the three moments ---
  await loginAs(worker, email, EMPLOYEE_PASSWORD, '/me');
  await expect(worker.getByRole('heading', { name: 'Visits today' })).toBeVisible();
  await worker.getByRole('button', { name: 'Start day' }).click();
  await expect(worker.getByText('Working', { exact: true })).toBeVisible();
  const points = worker.getByTestId('field-points');
  await expect(points.getByRole('listitem')).toHaveCount(1);
  await expect(points).toContainText('Start day');
  await expect(points).toContainText('Location saved');
  await expect(worker.getByText(/desktop agent/i)).toHaveCount(0);
  await expect(worker.getByTestId('waiting-for-agent')).toHaveCount(0);
  // The route is measured while working, with a clear indicator and today's km.
  await expect(worker.getByText(/Measuring your route/)).toBeVisible();
  await expect(worker.getByTestId('km-today')).toHaveText(/km$/);

  await worker.context().setGeolocation(CLIENT);
  await worker.getByLabel('Place name (optional)').fill('Sharma Traders');
  await worker.getByRole('button', { name: 'Check in here' }).click();
  await expect(worker.getByText('Checked in.')).toBeVisible();
  await expect(points.getByRole('listitem')).toHaveCount(2);
  await expect(points).toContainText('Sharma Traders');

  await worker.context().setGeolocation(OFFICE);
  await worker.getByRole('button', { name: 'End day' }).click();
  await worker
    .getByRole('dialog', { name: 'End your day?' })
    .getByRole('button', { name: 'End day' })
    .click();
  await expect(worker.getByText('Day ended', { exact: true })).toBeVisible();
  await expect(points.getByRole('listitem')).toHaveCount(3);
  // The worker sees times and place names, never coordinates.
  await expect(points).not.toContainText(String(CLIENT.latitude));
  await expect(worker.getByText(/Your day has ended/)).toBeVisible();
  if (testInfo.project.name === 'phone') await expectNoSideScroll(worker);
  // Their own travel: today with the check-in and a route link.
  await worker.getByRole('link', { name: 'My travel (past days and months)' }).click();
  await expect(worker.getByRole('heading', { level: 1, name: 'My travel' })).toBeVisible();
  const travelDay = worker.getByTestId('my-travel-days').getByRole('listitem').first();
  await expect(travelDay).toContainText('Sharma Traders');
  await expect(travelDay.getByRole('link', { name: 'Open route in map' })).toHaveAttribute(
    'href',
    /^https:\/\/www\.google\.com\/maps\/dir\//,
  );
  if (testInfo.project.name === 'phone') await expectNoSideScroll(worker);
  await worker.context().close();

  // --- The owner: the visits with km and map links ---
  await page.goto('/owner');
  await openOwnerPage(page, testInfo, 'Field visits');
  await page.getByLabel('Field worker').selectOption({ label: name });
  const day = page.getByTestId('field-day').first();
  // Start day, the check-in and End day; the measured route is a count, not rows.
  await expect(day.getByRole('listitem')).toHaveCount(3);
  await expect(day.getByText(/Route measured while working: \d+ points?/)).toBeVisible();
  await expect(day).toContainText('Sharma Traders');
  await expect(day.getByRole('link', { name: 'Open in map' })).toHaveCount(3);
  await expect(day.getByRole('link', { name: 'Open route in map' })).toHaveAttribute(
    'href',
    /^https:\/\/www\.google\.com\/maps\/dir\//,
  );
  // Office -> client -> office (about 25 km) within seconds here: faster than 150 km/h, so the
  // km rules leave the trips out and say why (the km sums are in the server's field tests,
  // which move the clock).
  await expect(day.getByText(/^0\.0 km$/)).toBeVisible();
  await expect(
    day.getByText('Trip to here not counted in km: faster than 150 km/h').first(),
  ).toBeVisible();
  if (testInfo.project.name === 'phone') await expectNoSideScroll(page);
});

test('without location permission the day still starts, and the point says so', async ({
  page,
  browser,
  request,
}, testInfo) => {
  const name = `Noor Field ${testInfo.project.name}.${Date.now() % 100_000}`;
  const worker = await createEmployeeViaApi(request, { name, workType: 'FIELD' });
  const phone = await fieldWorkerPage(browser, testInfo, false);
  await loginAs(phone, worker.email, worker.password, '/me');
  await phone.getByRole('button', { name: 'Start day' }).click();
  await expect(phone.getByText('Working', { exact: true })).toBeVisible();
  await expect(
    phone.getByText(/Location is blocked for this website, so it was not saved/),
  ).toBeVisible();
  await expect(phone.getByTestId('field-points')).toContainText('Location not available');
  await expect(
    phone.getByText(/Location is blocked for this website, so your km is not measured/),
  ).toBeVisible();
  await phone.context().close();

  // The owner sees why there is no position.
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  // In-app navigation: a full page load right after sign-in could cut off the first token
  // refresh and sign the owner out (refresh token reuse).
  await openOwnerPage(page, testInfo, 'Field visits');
  await page.getByLabel('Field worker').selectOption({ label: name });
  await expect(page.getByTestId('field-day').first()).toContainText(
    'Location not available (blocked on the phone)',
  );
});
