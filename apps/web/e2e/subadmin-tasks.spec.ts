import { expect, test, type Page } from '@playwright/test';
import {
  E2E_OWNER,
  createEmployeeViaApi,
  employeeIdViaApi,
  expectNoSideScroll,
  loginAs,
} from './fixtures';

// BUILD_PLAN Phase 14: the owner gives a project to a sub-admin; the sub-admin sends its tasks
// only inside their departments; the Completion page shows each person their own scope.
// Runs on desktop and on a phone (390 px).

const suffix = () => Math.random().toString(36).slice(2, 7);

/** Opens a page from the left menu (desktop) or from More (phone). */
async function openFromMenu(page: Page, phone: boolean, link: string) {
  if (phone) {
    await page.getByTestId('tab-bar').getByRole('link', { name: 'More' }).click();
    await page.getByRole('main').getByRole('link', { name: link }).click();
  } else {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: link }).click();
  }
}

/** A stat tile of the Completion summary, e.g. "Done" -> "50%". */
const stat = (page: Page, label: string) =>
  page
    .getByTestId('completion-summary')
    .locator('div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');

/** The Completion task list, in whichever layout is showing (phone cards or the table). */
const completionTasks = (page: Page) =>
  page.getByTestId(/^completion-(task|row)$/).filter({ visible: true });

test('the owner gives a project to a sub-admin; each sees completion in their scope', async ({
  page,
  browser,
  request,
}, testInfo) => {
  const phone = testInfo.project.name === 'phone';
  const tag = `${testInfo.project.name} ${suffix()}`;
  const leadName = `Lead ${tag}`;
  const lead = await createEmployeeViaApi(request, {
    name: leadName,
    roleKey: 'frontend_developer',
  });
  const devName = `Dev ${tag}`;
  const dev = await createEmployeeViaApi(request, { name: devName, roleKey: 'backend_developer' });
  const designerName = `Designer ${tag}`;
  await createEmployeeViaApi(request, { name: designerName, roleKey: 'graphic_designer' });
  const leadId = await employeeIdViaApi(request, lead.email);

  const projectTitle = `Shop app ${tag}`;
  const devTask = `Checkout API ${tag}`;
  const designTask = `Shop banner ${tag}`;

  // --- Owner: the lead becomes a sub-admin of Development ---
  await loginAs(page, E2E_OWNER.email, E2E_OWNER.password, '/owner');
  await page.goto(`/owner/employees/${leadId}`);
  await page.getByRole('checkbox', { name: 'Development', exact: true }).check();
  await page.getByRole('button', { name: 'Save sub-admin access' }).click();
  await expect(page.getByText(/^Saved\. /)).toBeVisible();

  // --- Owner: a project written by hand, one Development task and one Graphics task ---
  await page.goto('/owner/projects/new');
  await page.getByLabel('Describe the project in your own words').fill('Dukaan ka app banana hai');
  await page.getByRole('button', { name: 'Write it by hand' }).click();
  await page.getByLabel('Project name').fill(projectTitle);
  await page.getByLabel('Summary for team members').fill('A small app for the shop.');
  await page.getByLabel('Task title').fill(devTask);
  await page
    .getByLabel('Task description')
    .fill('An endpoint that takes the cart and the address.');
  await page.getByLabel('Role').selectOption({ label: 'Backend Developer' });
  await page.getByRole('button', { name: 'Add a task' }).click();
  await page.getByLabel('Task title').nth(1).fill(designTask);
  await page.getByLabel('Task description').nth(1).fill('A wide banner for the home screen.');
  await page.getByLabel('Role').nth(1).selectOption({ label: 'Graphic Designer' });
  await page.getByRole('button', { name: 'Save project' }).click();
  await expect(page.getByRole('heading', { level: 1, name: projectTitle })).toBeVisible();
  await expect(page.getByText('0 of 2 done (0%)')).toBeVisible();

  // --- Owner: the Sub-admin card gives the project to the lead ---
  await page.getByLabel('Sub-admin').selectOption({ label: leadName });
  await page.getByRole('button', { name: 'Save sub-admin' }).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  await expectNoSideScroll(page);

  // --- Sub-admin: Team projects shows the whole project ---
  const leadContext = await browser.newContext(testInfo.project.use);
  const leadPage = await leadContext.newPage();
  await loginAs(leadPage, lead.email, lead.password, '/me');
  await openFromMenu(leadPage, phone, 'Team projects');
  await expect(leadPage.getByRole('heading', { level: 1, name: 'Team projects' })).toBeVisible();
  await leadPage.getByRole('link', { name: new RegExp(projectTitle) }).click();
  await expect(leadPage.getByRole('heading', { level: 1, name: projectTitle })).toBeVisible();
  // The owner's card is not there; the Graphics task is (the whole project is visible).
  await expect(leadPage.getByRole('heading', { name: 'Sub-admin' })).toHaveCount(0);
  const taskCard = (title: string) =>
    leadPage.locator('section[aria-label="Tasks"] > *').filter({ hasText: title });
  await expect(taskCard(designTask)).toBeVisible();
  await expectNoSideScroll(leadPage);

  // --- Sub-admin: the picker lists only Development people and themselves ---
  await taskCard(devTask).getByRole('button', { name: 'Assign' }).click();
  const dialog = leadPage.getByRole('dialog', { name: 'Assign task' });
  await dialog.getByLabel('Role').selectOption({ label: 'All roles' });
  await dialog.getByLabel('Search by name').fill(tag);
  await expect(dialog.getByRole('radio', { name: new RegExp(devName) })).toBeVisible();
  await expect(
    dialog.getByRole('radio', { name: new RegExp(`${leadName} \\(me\\)`) }),
  ).toBeVisible();
  await expect(dialog.getByRole('radio', { name: new RegExp(designerName) })).toHaveCount(0);
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await dialog.getByRole('radio', { name: new RegExp(devName) }).check();
  await dialog.getByRole('button', { name: 'Send with project summary' }).click();
  await expect(dialog).toBeHidden();
  await expect(taskCard(devTask).getByText('Pending')).toBeVisible();
  await expect(taskCard(devTask).getByText(devName)).toBeVisible();
  // Sent by the sub-admin: still theirs to edit.
  await expect(taskCard(devTask).getByRole('button', { name: 'Edit' })).toBeVisible();

  // --- Owner sends the Graphics task: the sub-admin can no longer edit it (2026-12-21) ---
  await expect(taskCard(designTask).getByRole('button', { name: 'Edit' })).toBeVisible();
  const ownerCard = page.locator('section[aria-label="Tasks"] > *').filter({ hasText: designTask });
  await ownerCard.getByRole('button', { name: 'Assign' }).click();
  const ownerDialog = page.getByRole('dialog', { name: 'Assign task' });
  await ownerDialog.getByLabel('Search by name').fill(tag);
  await ownerDialog.getByRole('radio', { name: new RegExp(designerName) }).check();
  await ownerDialog.getByRole('button', { name: 'Send with project summary' }).click();
  await expect(ownerDialog).toBeHidden();
  await expect(ownerCard.getByRole('button', { name: 'Edit' })).toBeVisible();
  await leadPage.reload();
  await expect(taskCard(designTask)).toContainText('Only the owner can edit this task.');
  await expect(taskCard(designTask).getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(
    taskCard(designTask).getByRole('button', { name: 'Send to someone else' }),
  ).toBeVisible();
  await leadPage.screenshot({ path: testInfo.outputPath('locked.png'), fullPage: true });

  // --- Employee: starts and completes the task, then sees only their own completion ---
  const devContext = await browser.newContext(testInfo.project.use);
  const devPage = await devContext.newPage();
  await loginAs(devPage, dev.email, dev.password, '/me');
  await devPage.goto('/me/tasks');
  const myCard = devPage.getByRole('tabpanel').getByRole('listitem').filter({ hasText: devTask });
  await myCard.getByRole('button', { name: 'Start' }).click();
  await devPage.getByRole('tab', { name: /In progress/ }).click();
  await myCard.getByRole('button', { name: 'Complete' }).click();
  await devPage.getByRole('tab', { name: /Completed/ }).click();
  await expect(myCard.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await devPage.getByRole('main').getByRole('link', { name: 'Completion' }).click();
  await expect(devPage.getByRole('heading', { level: 1, name: 'Completion' })).toBeVisible();
  await expect(stat(devPage, 'Tasks')).toHaveText('1');
  await expect(stat(devPage, 'Completed')).toHaveText('1');
  await expect(stat(devPage, 'Done')).toHaveText('100%');
  await expect(completionTasks(devPage)).toHaveCount(1);
  await expect(completionTasks(devPage)).toContainText(devTask);
  // An employee has no department or employee filter.
  await expect(devPage.getByLabel('Department')).toHaveCount(0);
  await expect(devPage.getByLabel('Team member', { exact: true })).toHaveCount(0);
  await expectNoSideScroll(devPage);
  await devContext.close();

  // --- Sub-admin: Completion of the project, then of one employee ---
  await openFromMenu(leadPage, phone, 'Completion');
  await expect(leadPage.getByRole('heading', { level: 1, name: 'Completion' })).toBeVisible();
  await leadPage.getByLabel('Project').selectOption({ label: projectTitle });
  await expect(stat(leadPage, 'Tasks')).toHaveText('2');
  await expect(stat(leadPage, 'Completed')).toHaveText('1');
  await expect(stat(leadPage, 'Done')).toHaveText('50%');
  const leadProject = leadPage.getByTestId('completion-project').filter({ hasText: projectTitle });
  await expect(leadProject).toContainText('1 of 2 done (50%)');
  await expect(leadProject).toContainText('2 tasks: 1 pending, 1 completed');
  await expect(completionTasks(leadPage)).toHaveCount(2);
  await expect(completionTasks(leadPage).filter({ hasText: designTask })).toContainText('Pending');
  // The whole project brings Graphics into their choices; a filter only narrows what they see.
  await leadPage.getByLabel('Department').selectOption({ label: 'Graphics' });
  await expect(stat(leadPage, 'Tasks')).toHaveText('1');
  await expect(completionTasks(leadPage)).toContainText(designTask);
  await leadPage.getByLabel('Department').selectOption({ label: 'All departments' });
  await leadPage.getByLabel('Team member', { exact: true }).selectOption({ label: devName });
  await expect(stat(leadPage, 'Tasks')).toHaveText('1');
  await expect(stat(leadPage, 'Done')).toHaveText('100%');
  await expectNoSideScroll(leadPage);
  await leadContext.close();

  // --- Owner: the same numbers, and who runs the project ---
  await openFromMenu(page, phone, 'Completion');
  await expect(page.getByRole('heading', { level: 1, name: 'Completion' })).toBeVisible();
  await page.getByLabel('Project').selectOption({ label: projectTitle });
  await expect(stat(page, 'Tasks')).toHaveText('2');
  await expect(stat(page, 'Completed')).toHaveText('1');
  await expect(stat(page, 'Done')).toHaveText('50%');
  const ownerProject = page.getByTestId('completion-project').filter({ hasText: projectTitle });
  await expect(ownerProject).toContainText(`Sub-admin: ${leadName}`);
  await expect(ownerProject).toContainText('1 of 2 done (50%)');
  await page.getByLabel('Status').selectOption({ label: 'Completed' });
  await expect(completionTasks(page)).toHaveCount(1);
  await expect(completionTasks(page)).toContainText(devTask);
  await expectNoSideScroll(page);
});
