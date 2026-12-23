import { SearchResultsSchema } from '@lk/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { bearer, createHarness, type Harness } from '../test/helpers';

describe('GET /api/v1/search (owner top-bar search, 2026-12-23)', () => {
  let h: Harness;
  let owner: string;
  let employee: { userId: string; accessToken: string };

  beforeEach(async () => {
    h = await createHarness();
    employee = await h.registerEmployee();
    owner = await h.ownerToken();
    const ownerRow = await h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } });
    const project = await h.db.project.create({
      data: { title: 'Diwali campaign video', summaryTechnical: 'x', createdById: ownerRow.id },
    });
    await h.db.task.create({
      data: {
        title: 'Edit the Diwali teaser',
        descriptionTechnical: 'x',
        priority: 'MEDIUM',
        source: 'MANUAL',
        createdById: ownerRow.id,
        projectId: project.id,
      },
    });
    await h.db.user.create({
      data: {
        email: 'buyer@acme.example',
        name: 'Meera Kapoor',
        companyName: 'Acme Diwali Sweets',
        passwordHash: 'x',
        joiningDate: new Date('2026-10-01T00:00:00Z'),
        role: 'CLIENT',
      },
    });
    await h.db.user.create({
      data: {
        email: 'erased@acme.example',
        name: 'Diwali Erased',
        passwordHash: 'x',
        joiningDate: new Date('2026-10-01T00:00:00Z'),
        role: 'CLIENT',
        status: 'DEACTIVATED',
        erasedAt: new Date('2026-10-01T00:00:00Z'),
      },
    });
  });

  const get = (q: string, token: string) =>
    h.app.inject({
      method: 'GET',
      url: `/api/v1/search?q=${encodeURIComponent(q)}`,
      headers: bearer(token),
    });

  it('finds team members by name or email, ignoring case', async () => {
    const byName = await get('rahul', owner);
    expect(byName.statusCode, byName.body).toBe(200);
    const r = SearchResultsSchema.parse(byName.json<{ data: unknown }>().data);
    expect(r.members).toEqual([
      { id: employee.userId, name: 'Rahul Sharma', email: 'rahul@example.com', status: 'ACTIVE' },
    ]);
    const byEmail = SearchResultsSchema.parse(
      (await get('EXAMPLE.COM', owner)).json<{ data: unknown }>().data,
    );
    expect(byEmail.members.map((m) => m.id)).toEqual([employee.userId]);
  });

  it('finds clients, projects and tasks, but never an erased client', async () => {
    const r = SearchResultsSchema.parse(
      (await get('diwali', owner)).json<{ data: unknown }>().data,
    );
    expect(r.clients.map((c) => c.name)).toEqual(['Meera Kapoor']);
    expect(r.projects.map((p) => p.title)).toEqual(['Diwali campaign video']);
    expect(r.tasks).toMatchObject([{ title: 'Edit the Diwali teaser', status: 'PENDING' }]);
    expect(r.members).toEqual([]);
  });

  it('refuses a team member (403) and a text shorter than 2 characters (400)', async () => {
    const asEmployee = await get('rahul', employee.accessToken);
    expect(asEmployee.statusCode).toBe(403);
    expect((await get('r', owner)).statusCode).toBe(400);
  });
});
