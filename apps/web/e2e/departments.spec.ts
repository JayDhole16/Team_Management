import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  E2E_OWNER,
  E2E_WEB_PORT,
  createEmployeeViaApi,
  expectNoSideScroll,
  loginAs,
} from './fixtures';

// BUILD_PLAN Phase 13: the owner adds a department and grants sub-admin access; the sub-admin
// sees Team live and alerts only for their department, and loses them at once on revoke;
// Remove employee hides them, "Bring back" returns them. Runs on desktop and on a phone.

const suffix = () => Math.random().toString(36).slice(2, 7);

/** The id of an employee by email, read with the owner's API token. */
async function employeeId(request: APIRequestContext, email: string): Promise<string> {
  const login = await request.post('/api/v1/auth/login', { data: E2E_OWNER });
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  const list = await request.get('/api/v1/employees', {
    headers: { authorization: `Bearer ${token}` },
  });
  await request.post('/api/v1/auth/logout');
  const employees = ((await list.json()) as { data: { id: string; email: string }[] }).data;
  const id = employees.find((e) => e.email === email)?.id;
  expect(id, `employee ${email}`).toBeDefined();
  return id ?? '';
}

/** Plays an employee's desktop agent through the API: a session, a heartbeat, an idle event. */
async function idleAlertFrom(api: APIRequestContext, email: string, password: string) {
  const login = await api.post('/api/v1/auth/login', { data: { email, password } });
  expect(login.ok()).toBeTruthy();
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  const headers = { authorization: `Bearer ${token}` };
  for (const [url, data] of [
    ['/api/v1/sessions/start', undefined],
    [
      '/api/v1/agent/heartbeat',
      { heartbeats: [{ at: new Date().toISOString(), state: 'ACTIVE' }] },
    ],
    ['/api/v1/agent/idle-event', { at: new Date().toISOString(), reason: 'NO_FACE' }],
    ['/api/v1/sessions/stop', undefined],
    ['/api/v1/auth/logout', undefined],
  ] as const) {
    const res = await api.post(url, { headers, data });
    expect(res.ok(), `${url}: ${res.status()}`).toBeTruthy();
  }
}

const liveCard = (page: Page, name: string) =>
  page.getByTestId('live-card').filter({ hasText: name });

test('owner adds a department and a sub-admin; the sub-admin sees only that department', async ({
  page,
  browser,
  playwright,
  request,
}, testInfo) => {
  const tag = `${testInfo.project.name} ${suffix()}`;
  const lead = await createEmployeeViaApi(request, {
    name: `Lead ${tag}`,
    roleKey: 'frontend_developer',
  });
  const devName = `Dev ${tag}`;
  const dev = await createEmployeeViaApi(request, { name: devName, roleKey: 'backend_developer' });
  const designerName = `Designer ${tag}`;
  await createEmployeeViaApi(request, { name: designerName, roleKey: 'graphic_designer' });
  const leadId = await employeeId(request, lead.email);

  // Owner: a new department on the Departments page (seeded ones are there too).
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto('/owner/departments');
  await expect(page.getByRole('heading', { level: 1, name: 'Departments' })).toBeVisible();
  const deptName = `QA ${tag}`;
  await page.getByLabel('New department').fill(deptName);
  await page.getByRole('button', { name: 'Add department' }).click();
  // Every card lists all departments in its "move role" menus: find a card by its heading.
  const card = (name: string) =>
    page
      .getByTestId('department-card')
      .filter({ has: page.getByRole('heading', { name, exact: true }) });
  await expect(card(deptName)).toContainText('No job roles yet.');
  await expect(card('Development')).toContainText('Backend Developer');

  // A new job role in the new department, moved to Development; the empty one is archived.
  const roleName = `Tester ${tag}`;
  await card(deptName).getByRole('button', { name: 'Add job role' }).click();
  await card(deptName).getByLabel('New job role').fill(roleName);
  await card(deptName).getByRole('button', { name: 'Add', exact: true }).click();
  await expect(card(deptName)).toContainText(roleName);
  await expect(card(deptName).getByRole('button', { name: 'Archive' })).toHaveCount(0);
  await card(deptName)
    .getByRole('combobox', { name: `Department of ${roleName}` })
    .selectOption({ label: 'Development' });
  await expect(card('Development')).toContainText(roleName);
  await expect(card(deptName)).toContainText('No job roles yet.');
  page.once('dialog', (dialog) => void dialog.accept());
  await card(deptName).getByRole('button', { name: 'Archive' }).click();
  await expect(card(deptName)).toHaveCount(0);
  const archivedRow = page
    .locator('li')
    .filter({ hasText: deptName })
    .filter({ hasText: 'Archived' });
  await expect(archivedRow.getByRole('button', { name: 'Bring back' })).toBeVisible();
  await expectNoSideScroll(page);

  // Owner: make the lead a sub-admin of Development.
  await page.goto(`/owner/employees/${leadId}`);
  await expect(page.getByRole('heading', { name: 'Sub-admin access' })).toBeVisible();
  const development = page.getByRole('checkbox', { name: 'Development', exact: true });
  await development.check();
  await page.getByRole('button', { name: 'Save sub-admin access' }).click();
  await expect(page.getByText(/^Saved\. /)).toBeVisible();
  await expectNoSideScroll(page);

  // The sub-admin: a Team entry, and only Development on Team live.
  const leadContext = await browser.newContext(testInfo.project.use);
  const leadPage = await leadContext.newPage();
  await loginAs(leadPage, lead.email, lead.password, '/me');
  if (testInfo.project.name === 'phone') {
    await leadPage.getByTestId('tab-bar').getByRole('link', { name: 'Team' }).click();
  } else {
    await leadPage
      .getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: 'Team live' })
      .click();
  }
  await expect(leadPage.getByRole('heading', { level: 1, name: 'Team live' })).toBeVisible();
  await expect(leadPage.getByTestId('team-departments')).toHaveText(
    'Your departments: Development',
  );
  await expect(liveCard(leadPage, devName)).toBeVisible();
  await expect(liveCard(leadPage, designerName)).toHaveCount(0);
  await expectNoSideScroll(leadPage);

  // An idle alert of a Development employee reaches the sub-admin live, with a link.
  const api = await playwright.request.newContext({ baseURL: `http://localhost:${E2E_WEB_PORT}` });
  await idleAlertFrom(api, dev.email, dev.password);
  await api.dispose();
  const toast = leadPage.getByTestId('toast').filter({ hasText: devName });
  await expect(toast).toContainText(`${devName}: nobody at the camera`);
  await toast.getByRole('link', { name: 'Open team alerts' }).click();
  await expect(leadPage).toHaveURL(/\/me\/team\/alerts$/);
  const alertCard = leadPage.locator('li').filter({ hasText: devName });
  await expect(alertCard).toContainText('Nobody at the camera');
  await expectNoSideScroll(leadPage);
  await alertCard.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(alertCard).toHaveCount(0);

  // Team hours: Development only; a name opens the month view.
  await leadPage
    .getByRole('navigation', { name: 'Team' })
    .getByRole('link', { name: 'Hours' })
    .click();
  await expect(leadPage.getByTestId('team-member').filter({ hasText: designerName })).toHaveCount(
    0,
  );
  await leadPage.getByTestId('team-member').filter({ hasText: devName }).click();
  await expect(leadPage.getByRole('heading', { level: 1, name: devName })).toBeVisible();
  await expect(leadPage.getByRole('heading', { name: 'Hours' })).toBeVisible();
  await expectNoSideScroll(leadPage);

  // Revoke: the team pages go away at once, without a reload.
  await leadPage.goto('/me/team');
  await expect(liveCard(leadPage, devName)).toBeVisible();
  await development.uncheck();
  await page.getByRole('button', { name: 'Save sub-admin access' }).click();
  await expect(page.getByText(/^Saved\. /)).toBeVisible();
  await expect(leadPage.getByText('No team access')).toBeVisible();
  const menu =
    testInfo.project.name === 'phone'
      ? leadPage.getByTestId('tab-bar')
      : leadPage.getByRole('navigation', { name: 'Main' });
  await expect(menu.getByRole('link', { name: /^Team/ })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: 'My Day' })).toBeVisible();
  await leadContext.close();
});

test('Remove employee hides them; Bring back returns them', async ({ page, request }, testInfo) => {
  const name = `Leaver ${testInfo.project.name} ${suffix()}`;
  const leaver = await createEmployeeViaApi(request, { name });
  const id = await employeeId(request, leaver.email);

  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto(`/owner/employees/${id}`);
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Remove employee' }).click();
  await expect(page.getByRole('button', { name: 'Bring back' })).toBeVisible();

  // They cannot log in while removed.
  const login = await request.post('/api/v1/auth/login', {
    data: { email: leaver.email, password: leaver.password },
  });
  expect(login.ok()).toBeFalsy();

  // Hidden from the employee list; kept under "Removed employees".
  await page.goto('/owner/employees');
  await expect(page.getByRole('heading', { level: 1, name: 'Employees' })).toBeVisible();
  const listed = page.getByRole('main').getByText(name, { exact: true }).filter({ visible: true });
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveValue('ACTIVE');
  await expect(listed).toHaveCount(0);
  await page.getByRole('button', { name: 'Removed employees' }).click();
  const row = page.locator('li').filter({ hasText: name });
  await expect(row).toBeVisible();
  await expectNoSideScroll(page);
  await row.getByRole('button', { name: 'Bring back' }).click();
  await expect(page.getByText(`${name} is back and can log in again.`)).toBeVisible();
  await page.getByRole('button', { name: 'Show active employees' }).click();
  await expect(listed).toBeVisible();
});
