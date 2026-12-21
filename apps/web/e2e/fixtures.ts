import { fakeDescriptor } from '@lk/face';
import { CLIENT_TERMS_VERSION, FACE_MODEL_VERSION } from '@lk/shared';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export const E2E_API_PORT = 4100;
/** 5174 unless E2E_WEB_PORT is set (a `pnpm dev` whose 5173 was busy takes 5174 itself). */
export const E2E_WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5174);
export const E2E_FAKE_OLLAMA_PORT = 4101;

/** Switch the fake Ollama (apps/server/src/test/fake-ollama.ts) off or on again. */
export async function setOllamaDown(request: APIRequestContext, down: boolean) {
  const res = await request.post(`http://127.0.0.1:${E2E_FAKE_OLLAMA_PORT}/__e2e/state`, {
    data: { down },
  });
  expect(res.ok()).toBeTruthy();
}

/** Throwaway owner of the `_e2e` database, which is re-created on every run. Not a secret. */
export const E2E_OWNER = {
  email: 'owner.e2e@example.com',
  password: 'Teak-Harbor-Violet-58',
};

export const EMPLOYEE_PASSWORD = 'Mango-River-Lamp-73';

/**
 * A new "person" for the e2e stand-in face engine (same number = same face). Random, so runs
 * and the desktop/phone projects never collide with the duplicate-face check.
 */
export function newPerson(): number {
  return 1000 + Math.floor(Math.random() * 1e8);
}

/** Who the e2e build's camera "sees" on this page (apps/web/src/face/engine.ts). */
export async function setCameraScene(page: Page, people: number[]) {
  await page.evaluate((p) => {
    window.__LK_FAKE_FACE__ = { people: p };
  }, people);
}

/** A tiny structurally valid JPEG (the server checks markers and size, not the picture). */
export function tinyJpegBase64(): string {
  const bytes = [
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x40, 0x00, 0x40, 0x01, 0x01, 0x11,
    0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x55, 0x55, 0x55, 0x55, 0xff,
    0xd9,
  ];
  return Buffer.from(bytes).toString('base64');
}

export function uniqueEmail(tag: string): string {
  return `emp.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Log in through the login page and wait for the role's home page. */
export async function loginAs(
  page: Page,
  email: string,
  password: string,
  home: '/owner' | '/me' | '/client',
) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(new RegExp(`${home}$`));
}

/** The page must not scroll sideways (phone layouts). */
export async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** "01:02:05" -> 3725 */
export function clockToSec(text: string): number {
  const [h, m, s] = text.trim().split(':').map(Number) as [number, number, number];
  return h * 3600 + m * 60 + s;
}

/** Creates an employee through the API (owner invite -> claim -> complete), for tests that only need an account. */
export async function createEmployeeViaApi(
  request: APIRequestContext,
  opts: {
    name?: string;
    roleKey?: string;
    person?: number;
    deviceMode?: 'PERSONAL' | 'COMPANY_MACBOOK';
    /** Phase 15. A field worker gets no device type. */
    workType?: 'OFFICE' | 'FIELD' | 'FREELANCER';
  } = {},
) {
  const login = await request.post('/api/v1/auth/login', { data: E2E_OWNER });
  expect(login.ok()).toBeTruthy();
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;

  const invite = await request.post('/api/v1/codes/invite', {
    headers: { authorization: `Bearer ${token}` },
    data:
      opts.workType === 'FIELD'
        ? { workType: 'FIELD', note: 'api field worker' }
        : {
            deviceMode: opts.deviceMode ?? 'PERSONAL',
            ...(opts.workType ? { workType: opts.workType } : {}),
            note: 'api employee',
          },
  });
  expect(invite.status()).toBe(201);
  const code = ((await invite.json()) as { data: { code: string } }).data.code;

  const claim = await request.post('/api/v1/register/claim', { data: { code } });
  expect(claim.ok()).toBeTruthy();
  const claimed = (await claim.json()) as {
    data: { registrationToken: string; jobRoles: { id: string; key: string }[] };
  };
  const role = opts.roleKey
    ? claimed.data.jobRoles.find((r) => r.key === opts.roleKey)
    : claimed.data.jobRoles[0];
  expect(role, `job role ${opts.roleKey ?? '(first)'}`).toBeDefined();
  const consent = await request.get('/api/v1/register/consent');
  const { version } = ((await consent.json()) as { data: { version: string } }).data;

  const email = uniqueEmail('api');
  const complete = await request.post('/api/v1/register/complete', {
    data: {
      token: claimed.data.registrationToken,
      name: opts.name ?? 'Api Employee',
      email,
      password: EMPLOYEE_PASSWORD,
      jobRoleId: role?.id,
      phone: '+91 98765 43210',
      emergencyContactName: 'Someone Else',
      emergencyContactPhone: '+91 91234 56789',
      consentAccepted: true,
      consentVersion: version,
      // Registration needs the face scan; a stand-in face of a new "person".
      faceTemplate: {
        modelVersion: FACE_MODEL_VERSION,
        descriptors: [fakeDescriptor(opts.person ?? newPerson())],
      },
      profilePhoto: tinyJpegBase64(),
    },
  });
  expect(complete.status()).toBe(201);
  // Log the owner's API login out again so the refresh token does not linger.
  await request.post('/api/v1/auth/logout');
  return { email, password: EMPLOYEE_PASSWORD };
}

/** Phase 19: a client account through the API (owner code -> claim -> register). */
export async function createClientViaApi(request: APIRequestContext, name: string) {
  const code = await asOwner(request, async (token) => {
    const res = await request.post('/api/v1/codes/client-invite', {
      headers: { authorization: `Bearer ${token}` },
      data: {},
    });
    expect(res.status()).toBe(201);
    return ((await res.json()) as { data: { code: string } }).data.code;
  });
  const claim = await request.post('/api/v1/register/claim', { data: { code } });
  expect(claim.ok()).toBeTruthy();
  const token = ((await claim.json()) as { data: { registrationToken: string } }).data
    .registrationToken;
  const email = uniqueEmail('client');
  const res = await request.post('/api/v1/register/client', {
    data: {
      token,
      name,
      email,
      password: EMPLOYEE_PASSWORD,
      termsAccepted: true,
      termsVersion: CLIENT_TERMS_VERSION,
    },
  });
  expect(res.status()).toBe(201);
  return { email, password: EMPLOYEE_PASSWORD };
}

/** Phase 19: sends project requests as a client. */
export async function sendRequestsViaApi(
  request: APIRequestContext,
  client: { email: string; password: string },
  titles: string[],
) {
  const login = await request.post('/api/v1/auth/login', { data: client });
  expect(login.ok()).toBeTruthy();
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  for (const title of titles) {
    const res = await request.post('/api/v1/client/requests', {
      headers: { authorization: `Bearer ${token}` },
      data: { title, description: `${title}: the client's private words.` },
    });
    expect(res.status()).toBe(201);
  }
  await request.post('/api/v1/auth/logout');
}

/** Signs in as the owner through the API, runs `fn` with the token, then signs out again. */
async function asOwner<T>(request: APIRequestContext, fn: (token: string) => Promise<T>) {
  const login = await request.post('/api/v1/auth/login', { data: E2E_OWNER });
  expect(login.ok(), `owner login: ${login.status()}`).toBeTruthy();
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  try {
    return await fn(token);
  } finally {
    await request.post('/api/v1/auth/logout');
  }
}

/** The id of an employee by email, read with the owner's API token. */
export async function employeeIdViaApi(request: APIRequestContext, email: string) {
  const employees = await asOwner(request, async (token) => {
    const list = await request.get('/api/v1/employees', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(list.ok(), `employees: ${list.status()}`).toBeTruthy();
    return ((await list.json()) as { data: { id: string; email: string }[] }).data;
  });
  const id = employees.find((e) => e.email === email)?.id;
  expect(id, `employee ${email}`).toBeDefined();
  return id ?? '';
}

/** Sets the owner's "Own laptops" switch (Phase 10b). Tests leave it Off, the default. */
export async function setOwnModeViaApi(
  request: APIRequestContext,
  ownMode: 'OFF' | 'LEARN' | 'ENFORCE',
) {
  await asOwner(request, async (token) => {
    const res = await request.patch('/api/v1/restriction', {
      headers: { authorization: `Bearer ${token}` },
      data: { ownMode },
    });
    expect(res.ok(), `own mode ${ownMode}: ${res.status()}`).toBeTruthy();
  });
}

/** What the owner's "Blocked apps and websites" list holds for the last day. */
export async function blockedAttemptsViaApi(request: APIRequestContext) {
  return asOwner(request, async (token) => {
    const res = await request.get('/api/v1/blocked-attempts?days=1', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.ok(), `blocked attempts: ${res.status()}`).toBeTruthy();
    return ((await res.json()) as { data: { kind: string; value: string; blocked: boolean }[] })
      .data;
  });
}

/** A direct task from the owner to an employee (by email); returns its id. */
export async function createDirectTaskViaApi(
  request: APIRequestContext,
  assigneeEmail: string,
  title: string,
) {
  const assigneeId = await employeeIdViaApi(request, assigneeEmail);
  return asOwner(request, async (token) => {
    const res = await request.post('/api/v1/tasks/direct', {
      headers: { authorization: `Bearer ${token}` },
      data: {
        assigneeId,
        textOriginal: `${title} banao`,
        title,
        descriptionTechnical: `${title}.`,
        priority: 'MEDIUM',
      },
    });
    expect(res.status(), `direct task: ${res.status()}`).toBe(201);
    return ((await res.json()) as { data: { id: string } }).data.id;
  });
}

/**
 * Phase 16: take a break on My Day. Office and Field workers pick one (the first that still
 * fits: Lunch, then Tea); on days without break rules (Sundays, holidays, freelancers) Break is a
 * plain stop.
 */
export async function takeBreakOnWeb(page: Page) {
  const pick = page.getByRole('button', { name: 'Take a break' });
  const plain = page.getByRole('button', { name: 'Stop session (break)' });
  await expect(pick.or(plain)).toBeVisible();
  if (await pick.isVisible()) {
    await pick.click();
    await page
      .getByRole('dialog', { name: 'Take a break' })
      .getByRole('button', { name: /break · \d+ min$/ })
      .first()
      .click();
  } else {
    await plain.click();
  }
}

/** The same in the desktop agent's window. */
export async function takeBreakInAgent(agent: Page) {
  const pick = agent.getByRole('button', { name: 'Take a break' });
  const plain = agent.getByRole('button', { name: 'Stop session (break)' });
  await expect(pick.or(plain)).toBeVisible();
  if (await pick.isVisible()) {
    await pick.click();
    await agent
      .getByRole('button', { name: /break \(\d+ min\)$/ })
      .first()
      .click();
  } else {
    await plain.click();
  }
}

/** True when today in India is a Sunday (no break rules: the picker is not shown). */
export function istSundayToday(): boolean {
  const day = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
  }).format(new Date());
  return day === 'Sun';
}

/** Phase 17: the owner-only joining date (so a new test employee worked in an earlier month). */
export async function setJoiningDateViaApi(
  request: APIRequestContext,
  employeeId: string,
  joiningDate: string,
) {
  await asOwner(request, async (token) => {
    const res = await request.patch(`/api/v1/employees/${employeeId}`, {
      headers: { authorization: `Bearer ${token}` },
      data: { joiningDate },
    });
    expect(res.ok(), `joining date: ${res.status()}`).toBeTruthy();
  });
}
