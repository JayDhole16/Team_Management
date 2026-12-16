import {
  ApiErrorSchema,
  ChatContactsSchema,
  ChatMessagePageSchema,
  ChatSummarySchema,
  ChatUnreadSchema,
  DepartmentSchema,
  type ChatSummary,
} from '@lk/shared';
import type { HTTPMethods } from 'fastify';
import { describe, expect, it } from 'vitest';
import type { AppEvents } from '../lib/events';
import { CHAT_MESSAGES_PER_USER } from '../services/context';
import { fakePushSender } from '../test/fake-push';
import { bearer, createHarness } from '../test/helpers';

const SECRET = 'kal client meeting 4 baje, password mat bhejna';
const KEYS = {
  p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
  auth: 'tBHItJI5svbpez7KI4CCXg',
};

/**
 * Rahul and Priya: Development. Neha: Graphics. Esha: Editing.
 * Neha and Esha share the project "Diwali campaign"; Rahul is on no project.
 */
async function setup(opts: { push?: ReturnType<typeof fakePushSender>; logs?: boolean } = {}) {
  const h = await createHarness({ captureLogs: opts.logs, push: opts.push?.sender ?? null });
  const rahul = await h.registerEmployee({
    email: 'rahul@example.com',
    body: { name: 'Rahul Sharma', jobRoleId: h.role('frontend_developer').id },
  });
  const priya = await h.registerEmployee({
    email: 'priya@example.com',
    body: { name: 'Priya Iyer', jobRoleId: h.role('backend_developer').id },
  });
  const neha = await h.registerEmployee({
    email: 'neha@example.com',
    body: { name: 'Neha Gupta', jobRoleId: h.role('graphic_designer').id },
  });
  const esha = await h.registerEmployee({
    email: 'esha@example.com',
    body: { name: 'Esha Khan', jobRoleId: h.role('editor').id },
  });
  const owner = rahul.ownerToken;
  const ownerRow = await h.db.user.findFirstOrThrow({ where: { role: 'OWNER' } });
  const task = (assigneeId: string, title: string) => ({
    title,
    descriptionTechnical: title,
    priority: 'MEDIUM' as const,
    source: 'MANUAL' as const,
    createdById: ownerRow.id,
    assigneeId,
  });
  const project = await h.db.project.create({
    data: {
      title: 'Diwali campaign',
      summaryTechnical: 'Posters and a reel',
      createdById: ownerRow.id,
      tasks: { create: [task(neha.userId, 'Poster'), task(esha.userId, 'Reel')] },
    },
  });
  const events: AppEvents['chat:message'][] = [];
  h.app.serviceContext.bus.on('chat:message', (e) => events.push(e));

  const call = (method: HTTPMethods, url: string, token: string, payload?: unknown) =>
    h.app.inject({ method, url, headers: bearer(token), payload: payload as object });
  const data = <T>(res: { json: <U>() => U }, schema: { parse: (v: unknown) => T }) =>
    schema.parse(res.json<{ data: unknown }>().data);
  const code = (res: { json: <U>() => U }) => ApiErrorSchema.parse(res.json()).error.code;
  const openDirect = async (token: string, userId: string): Promise<ChatSummary> => {
    const res = await call('POST', '/api/v1/chats/direct', token, { userId });
    expect(res.statusCode, res.body).toBe(200);
    return data(res, ChatSummarySchema);
  };
  const send = (token: string, chatId: string, body: string) =>
    call('POST', `/api/v1/chats/${chatId}/messages`, token, { body });
  const messages = async (token: string, chatId: string, before?: string) => {
    const q = before ? `?before=${encodeURIComponent(before)}` : '';
    const res = await call('GET', `/api/v1/chats/${chatId}/messages${q}`, token);
    expect(res.statusCode, res.body).toBe(200);
    return data(res, ChatMessagePageSchema);
  };
  const unread = async (token: string) =>
    data(await call('GET', '/api/v1/chats/unread-count', token), ChatUnreadSchema).count;
  return {
    h,
    owner,
    ownerId: ownerRow.id,
    rahul,
    priya,
    neha,
    esha,
    project,
    events,
    call,
    data,
    code,
    openDirect,
    send,
    messages,
    unread,
  };
}

describe('chat (Phase 18)', () => {
  it('contacts: same department, shared project and the owner; project groups', async () => {
    const t = await setup();
    const contacts = async (token: string) =>
      t.data(await t.call('GET', '/api/v1/chats/contacts', token), ChatContactsSchema);

    const r = await contacts(t.rahul.accessToken);
    expect(r.people.map((p) => p.name).sort()).toEqual(['Priya Iyer', 'Test Owner']);
    expect(r.projects).toEqual([]);

    const n = await contacts(t.neha.accessToken);
    expect(n.people.map((p) => p.name).sort()).toEqual(['Esha Khan', 'Test Owner']);
    expect(n.projects).toEqual([{ projectId: t.project.id, title: 'Diwali campaign' }]);
    expect(n.people.find((p) => p.name === 'Test Owner')?.label).toBe('Owner');

    const o = await contacts(t.owner);
    expect(o.people).toHaveLength(4);
    expect(o.projects).toHaveLength(1);
  });

  it('a DM: send, unread count, read; across departments without a project is refused', async () => {
    const t = await setup();
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    expect(chat).toMatchObject({ title: 'Priya Iyer', canSend: true, unread: 0 });
    // Opening it from the other side gives the same chat.
    expect((await t.openDirect(t.priya.accessToken, t.rahul.userId)).id).toBe(chat.id);

    const sent = await t.send(t.rahul.accessToken, chat.id, 'Hi Priya, API ready hai?');
    expect(sent.statusCode, sent.body).toBe(201);
    expect(await t.unread(t.priya.accessToken)).toBe(1);
    expect(await t.unread(t.rahul.accessToken)).toBe(0);

    const page = await t.messages(t.priya.accessToken, chat.id);
    expect(page.messages).toEqual([
      expect.objectContaining({
        body: 'Hi Priya, API ready hai?',
        senderName: 'Rahul Sharma',
        mine: false,
      }),
    ]);
    const read = await t.call('POST', `/api/v1/chats/${chat.id}/read`, t.priya.accessToken);
    expect(t.data(read, ChatUnreadSchema).count).toBe(0);

    const list = t.data(
      await t.call('GET', '/api/v1/chats', t.priya.accessToken),
      ChatSummarySchema.array(),
    );
    expect(list).toEqual([
      expect.objectContaining({
        id: chat.id,
        title: 'Rahul Sharma',
        lastMessagePreview: 'Hi Priya, API ready hai?',
      }),
    ]);

    const refused = await t.call('POST', '/api/v1/chats/direct', t.rahul.accessToken, {
      userId: t.neha.userId,
    });
    expect(refused.statusCode).toBe(403);
    expect(t.code(refused)).toBe('CHAT_NOT_ALLOWED');
    // An unknown person gets the same answer.
    const unknown = await t.call('POST', '/api/v1/chats/direct', t.rahul.accessToken, {
      userId: '11111111-1111-4111-8111-111111111111',
    });
    expect(t.code(unknown)).toBe('CHAT_NOT_ALLOWED');
    expect(await t.h.db.chat.count()).toBe(1);
  });

  it('a shared project lets two departments chat; the project group is for members only', async () => {
    const t = await setup();
    const dm = await t.openDirect(t.neha.accessToken, t.esha.userId);
    expect(dm.canSend).toBe(true);

    const group = await t.call('POST', '/api/v1/chats/project', t.neha.accessToken, {
      projectId: t.project.id,
    });
    expect(group.statusCode, group.body).toBe(200);
    const g = t.data(group, ChatSummarySchema);
    expect(g).toMatchObject({ kind: 'PROJECT', title: 'Diwali campaign' });
    expect((await t.send(t.esha.accessToken, g.id, 'Reel draft done')).statusCode).toBe(201);
    expect(await t.unread(t.neha.accessToken)).toBe(1);
    expect(await t.unread(t.owner)).toBe(1);

    // Rahul is not on the project: 404 for the project, the chat and sending.
    const notMine = await t.call('POST', '/api/v1/chats/project', t.rahul.accessToken, {
      projectId: t.project.id,
    });
    expect(notMine.statusCode).toBe(404);
    expect(
      (await t.call('GET', `/api/v1/chats/${g.id}/messages`, t.rahul.accessToken)).statusCode,
    ).toBe(404);
    expect((await t.send(t.rahul.accessToken, g.id, 'hello')).statusCode).toBe(404);
    expect(
      (await t.call('POST', `/api/v1/chats/${g.id}/read`, t.rahul.accessToken)).statusCode,
    ).toBe(404);
  });

  it('another employee cannot read a DM; the owner reads every chat but writes only in their own', async () => {
    const t = await setup();
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    await t.send(t.rahul.accessToken, chat.id, 'private-ish');

    expect(
      (await t.call('GET', `/api/v1/chats/${chat.id}/messages`, t.neha.accessToken)).statusCode,
    ).toBe(404);
    expect((await t.send(t.neha.accessToken, chat.id, 'x')).statusCode).toBe(404);

    const all = t.data(
      await t.call('GET', '/api/v1/chats/all', t.owner),
      ChatSummarySchema.array(),
    );
    expect(all).toEqual([
      expect.objectContaining({
        id: chat.id,
        canSend: false,
        unread: 0,
        subtitle: expect.stringMatching(/^with /) as unknown,
      }),
    ]);
    const page = await t.messages(t.owner, chat.id);
    expect(page.messages[0]?.body).toBe('private-ish');
    expect(page.chat.canSend).toBe(false);
    const write = await t.send(t.owner, chat.id, 'owner here');
    expect(write.statusCode).toBe(403);
    expect(t.code(write)).toBe('CHAT_READ_ONLY');
    // Not in the owner's own list, and reading it marks nothing.
    expect(
      t.data(await t.call('GET', '/api/v1/chats', t.owner), ChatSummarySchema.array()),
    ).toEqual([]);
    expect((await t.call('POST', `/api/v1/chats/${chat.id}/read`, t.owner)).statusCode).toBe(200);
    expect(await t.h.db.chatRead.count({ where: { userId: t.ownerId } })).toBe(0);

    // The owner's own DM with an employee.
    const mine = await t.openDirect(t.owner, t.neha.userId);
    expect((await t.send(t.owner, mine.id, 'Poster kab tak?')).statusCode).toBe(201);
    expect(await t.unread(t.neha.accessToken)).toBe(1);
  });

  it('All chats is owner only (employee and sub-admin get 403)', async () => {
    const t = await setup();
    const depts = t.data(
      await t.call('GET', '/api/v1/departments', t.owner),
      DepartmentSchema.array(),
    );
    const dev = depts.find((d) => d.name === 'Development');
    if (!dev) throw new Error('no Development department');
    const made = await t.call('PUT', `/api/v1/employees/${t.rahul.userId}/sub-admin`, t.owner, {
      departmentIds: [dev.id],
    });
    expect(made.statusCode, made.body).toBe(200);
    expect((await t.call('GET', '/api/v1/chats/all', t.rahul.accessToken)).statusCode).toBe(403);
    expect((await t.call('GET', '/api/v1/chats/all', t.neha.accessToken)).statusCode).toBe(403);
  });

  it('the owner deletes a chat with all its messages; nobody else can (employee and sub-admin get 403)', async () => {
    const t = await setup({ logs: true });
    const deleted: AppEvents['chat:deleted'][] = [];
    t.h.app.serviceContext.bus.on('chat:deleted', (e) => deleted.push(e));
    const dm = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    expect((await t.send(t.rahul.accessToken, dm.id, SECRET)).statusCode).toBe(201);
    expect((await t.send(t.priya.accessToken, dm.id, 'theek hai')).statusCode).toBe(201);
    await t.messages(t.priya.accessToken, dm.id);

    // Members cannot delete their own chat; a sub-admin cannot either.
    expect((await t.call('DELETE', `/api/v1/chats/${dm.id}`, t.rahul.accessToken)).statusCode).toBe(
      403,
    );
    const depts = t.data(
      await t.call('GET', '/api/v1/departments', t.owner),
      DepartmentSchema.array(),
    );
    const dev = depts.find((d) => d.name === 'Development');
    if (!dev) throw new Error('no Development department');
    await t.call('PUT', `/api/v1/employees/${t.priya.userId}/sub-admin`, t.owner, {
      departmentIds: [dev.id],
    });
    expect((await t.call('DELETE', `/api/v1/chats/${dm.id}`, t.priya.accessToken)).statusCode).toBe(
      403,
    );
    expect(await t.h.db.chatMessage.count({ where: { chatId: dm.id } })).toBe(2);

    const res = await t.call('DELETE', `/api/v1/chats/${dm.id}`, t.owner);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<{ data: { messagesDeleted: number } }>().data.messagesDeleted).toBe(2);
    expect(await t.h.db.chat.count({ where: { id: dm.id } })).toBe(0);
    expect(await t.h.db.chatMessage.count({ where: { chatId: dm.id } })).toBe(0);
    expect(deleted).toEqual([
      {
        chatId: dm.id,
        memberIds: expect.arrayContaining([t.rahul.userId, t.priya.userId]) as unknown,
        at: expect.any(String) as unknown,
      },
    ]);
    // Gone for the members and the owner; their unread counts no longer include it.
    const gone = await t.call('GET', `/api/v1/chats/${dm.id}/messages`, t.rahul.accessToken);
    expect(gone.statusCode).toBe(404);
    expect(await t.unread(t.priya.accessToken)).toBe(0);
    expect((await t.call('DELETE', `/api/v1/chats/${dm.id}`, t.owner)).statusCode).toBe(404);
    // A new chat between the same two starts empty.
    const again = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    expect(again.id).not.toBe(dm.id);
    expect((await t.messages(t.rahul.accessToken, again.id)).messages).toEqual([]);

    // Audited without the text; the text is not logged.
    const audit = await t.h.db.auditLog.findFirstOrThrow({ where: { action: 'chat.deleted' } });
    expect(audit).toMatchObject({ entityId: dm.id, meta: { kind: 'DIRECT', messagesDeleted: 2 } });
    expect(JSON.stringify(await t.h.db.auditLog.findMany())).not.toContain('password mat');
    expect(t.h.logs.join('\n')).not.toContain('password mat');
  });

  it('the owner can delete a project group too', async () => {
    const t = await setup();
    const res = await t.call('POST', '/api/v1/chats/project', t.neha.accessToken, {
      projectId: t.project.id,
    });
    expect(res.statusCode, res.body).toBe(200);
    const group = t.data(res, ChatSummarySchema);
    await t.send(t.neha.accessToken, group.id, 'poster ready');
    expect(
      (await t.call('DELETE', `/api/v1/chats/${group.id}`, t.esha.accessToken)).statusCode,
    ).toBe(403);
    expect((await t.call('DELETE', `/api/v1/chats/${group.id}`, t.owner)).statusCode).toBe(200);
    expect(await t.h.db.chatMessage.count({ where: { chatId: group.id } })).toBe(0);
    expect((await t.call('DELETE', '/api/v1/chats/not-a-uuid', t.owner)).statusCode).toBe(400);
  });

  it("a sub-admin chats with their department's people, even across job roles", async () => {
    const t = await setup();
    const depts = t.data(
      await t.call('GET', '/api/v1/departments', t.owner),
      DepartmentSchema.array(),
    );
    const graphics = depts.find((d) => d.name === 'Graphics');
    if (!graphics) throw new Error('no Graphics department');
    // Rahul (Development) manages Graphics: Neha becomes reachable both ways.
    await t.call('PUT', `/api/v1/employees/${t.rahul.userId}/sub-admin`, t.owner, {
      departmentIds: [graphics.id],
    });
    const chat = await t.openDirect(t.neha.accessToken, t.rahul.userId);
    expect(chat.canSend).toBe(true);
    // But not Esha (Editing).
    const res = await t.call('POST', '/api/v1/chats/direct', t.rahul.accessToken, {
      userId: t.esha.userId,
    });
    expect(t.code(res)).toBe('CHAT_NOT_ALLOWED');
  });

  it('a DM becomes read-only when the rule stops holding, and for a removed person', async () => {
    const t = await setup();
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    await t.send(t.rahul.accessToken, chat.id, 'before the move');

    // Priya moves to Graphics.
    await t.h.db.user.update({
      where: { id: t.priya.userId },
      data: { jobRoleId: t.h.role('graphic_designer').id },
    });
    const page = await t.messages(t.rahul.accessToken, chat.id);
    expect(page.messages).toHaveLength(1);
    expect(page.chat.canSend).toBe(false);
    expect(page.chat.readOnlyReason).toMatch(/no longer message/);
    const write = await t.send(t.rahul.accessToken, chat.id, 'after');
    expect(t.code(write)).toBe('CHAT_READ_ONLY');

    // Neha (Graphics) and Priya now share a department; then Priya is deactivated.
    const fresh = await t.openDirect(t.neha.accessToken, t.priya.userId);
    await t.h.db.user.update({ where: { id: t.priya.userId }, data: { status: 'DEACTIVATED' } });
    const gone = await t.messages(t.neha.accessToken, fresh.id);
    expect(gone.chat.readOnlyReason).toMatch(/no longer works here/);
  });

  it('validates input: empty, too long, unknown field, bad id', async () => {
    const t = await setup();
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    expect((await t.send(t.rahul.accessToken, chat.id, '')).statusCode).toBe(400);
    expect((await t.send(t.rahul.accessToken, chat.id, '   ')).statusCode).toBe(400);
    expect((await t.send(t.rahul.accessToken, chat.id, 'a'.repeat(2001))).statusCode).toBe(400);
    expect((await t.send(t.rahul.accessToken, chat.id, 'a'.repeat(2000))).statusCode).toBe(201);
    const extra = await t.call('POST', `/api/v1/chats/${chat.id}/messages`, t.rahul.accessToken, {
      body: 'hi',
      senderId: t.priya.userId,
    });
    expect(extra.statusCode).toBe(400);
    expect((await t.send(t.rahul.accessToken, 'not-a-uuid', 'hi')).statusCode).toBe(400);
    const direct = await t.call('POST', '/api/v1/chats/direct', t.rahul.accessToken, {
      userId: 'x',
    });
    expect(direct.statusCode).toBe(400);
    expect((await t.h.app.inject({ method: 'GET', url: '/api/v1/chats' })).statusCode).toBe(401);
  });

  it('pages older messages (50 at a time, oldest first)', async () => {
    const t = await setup();
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    for (let i = 1; i <= 55; i++) {
      t.h.clock.advanceMs(1000);
      expect((await t.send(t.rahul.accessToken, chat.id, `m${i}`)).statusCode).toBe(201);
    }
    const first = await t.messages(t.priya.accessToken, chat.id);
    expect(first.messages).toHaveLength(50);
    expect(first.messages[0]?.body).toBe('m6');
    expect(first.messages.at(-1)?.body).toBe('m55');
    expect(first.nextBefore).not.toBeNull();
    const older = await t.messages(t.priya.accessToken, chat.id, first.nextBefore ?? undefined);
    expect(older.messages.map((m) => m.body)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    expect(older.nextBefore).toBeNull();
  });

  it(`rate-limits sending (${CHAT_MESSAGES_PER_USER} messages per window)`, async () => {
    const t = await setup();
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    for (let i = 0; i < CHAT_MESSAGES_PER_USER; i++) {
      await t.send(t.rahul.accessToken, chat.id, `m${i}`);
    }
    const blocked = await t.send(t.rahul.accessToken, chat.id, 'one more');
    expect(blocked.statusCode).toBe(429);
    // Priya is not blocked by Rahul's limit.
    expect((await t.send(t.priya.accessToken, chat.id, 'ok')).statusCode).toBe(201);
  });

  it('needs the chat consent (v8): an older acceptance gives CHAT_CONSENT_NEEDED and no unread', async () => {
    const t = await setup();
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    await t.send(t.rahul.accessToken, chat.id, 'hello');
    await t.h.db.consentRecord.deleteMany({ where: { userId: t.priya.userId } });
    await t.h.db.consentRecord.create({
      data: { userId: t.priya.userId, consentVersion: '2026-12-v7', acceptedAt: t.h.clock.now() },
    });
    for (const [method, url] of [
      ['GET', '/api/v1/chats'],
      ['GET', '/api/v1/chats/contacts'],
      ['GET', `/api/v1/chats/${chat.id}/messages`],
    ] as const) {
      const res = await t.call(method, url, t.priya.accessToken);
      expect(res.statusCode, url).toBe(403);
      expect(t.code(res)).toBe('CHAT_CONSENT_NEEDED');
    }
    expect(t.code(await t.send(t.priya.accessToken, chat.id, 'x'))).toBe('CHAT_CONSENT_NEEDED');
    expect(await t.unread(t.priya.accessToken)).toBe(0);
  });

  it('message text is never logged nor put on the event bus', async () => {
    const t = await setup({ logs: true });
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    expect((await t.send(t.rahul.accessToken, chat.id, SECRET)).statusCode).toBe(201);
    await t.messages(t.priya.accessToken, chat.id);
    await t.h.drain();
    expect(t.h.logs.join('\n')).not.toContain('password mat bhejna');
    expect(t.events).toHaveLength(1);
    expect(JSON.stringify(t.events)).not.toContain('password mat bhejna');
    expect(t.events[0]).toMatchObject({
      chatId: chat.id,
      senderName: 'Rahul Sharma',
      memberIds: expect.arrayContaining([t.rahul.userId, t.priya.userId]) as unknown,
      ownerIsMember: false,
    });
  });

  it('employees may subscribe to push; a chat push names the sender but never carries the text', async () => {
    const push = fakePushSender();
    const t = await setup({ push });
    const sub = await t.call('POST', '/api/v1/push/subscribe', t.priya.accessToken, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/priya',
      keys: KEYS,
      expirationTime: null,
    });
    expect(sub.statusCode, sub.body).toBe(200);
    await t.call('POST', '/api/v1/push/subscribe', t.owner, {
      endpoint: 'https://fcm.googleapis.com/fcm/send/owner',
      keys: KEYS,
      expirationTime: null,
    });

    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    await t.send(t.rahul.accessToken, chat.id, SECRET);
    await t.h.drain();
    // Only Priya: the owner is not in this chat, Rahul sent it.
    expect(push.sent.map((p) => p.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/priya']);
    expect(JSON.stringify(push.sent)).not.toContain('password mat bhejna');
    expect(push.sent[0]?.payload).toMatchObject({
      title: 'New message',
      body: 'From Rahul Sharma',
      url: `/me/chats/${chat.id}`,
    });

    // A second message within a minute is not pushed again.
    await t.send(t.rahul.accessToken, chat.id, 'again');
    await t.h.drain();
    expect(push.sent).toHaveLength(1);
  });

  it('a sub-admin whose last department is taken away leaves their project groups (review M1)', async () => {
    const t = await setup();
    const depts = t.data(
      await t.call('GET', '/api/v1/departments', t.owner),
      DepartmentSchema.array(),
    );
    const dev = depts.find((d) => d.name === 'Development');
    if (!dev) throw new Error('no Development department');
    await t.call('PUT', `/api/v1/employees/${t.rahul.userId}/sub-admin`, t.owner, {
      departmentIds: [dev.id],
    });
    await t.h.db.project.update({
      where: { id: t.project.id },
      data: { managerId: t.rahul.userId },
    });
    const group = await t.call('POST', '/api/v1/chats/project', t.rahul.accessToken, {
      projectId: t.project.id,
    });
    expect(group.statusCode, group.body).toBe(200);
    const g = t.data(group, ChatSummarySchema);
    // Running the project lets him message its people across departments.
    expect((await t.openDirect(t.rahul.accessToken, t.neha.userId)).canSend).toBe(true);

    await t.call('PUT', `/api/v1/employees/${t.rahul.userId}/sub-admin`, t.owner, {
      departmentIds: [],
    });
    expect(
      (await t.call('GET', `/api/v1/chats/${g.id}/messages`, t.rahul.accessToken)).statusCode,
    ).toBe(404);
    expect((await t.send(t.rahul.accessToken, g.id, 'still here?')).statusCode).toBe(404);
    const esha = await t.call('POST', '/api/v1/chats/direct', t.rahul.accessToken, {
      userId: t.esha.userId,
    });
    expect(t.code(esha)).toBe('CHAT_NOT_ALLOWED');
  });

  it('members without the chat consent hear nothing of a group message (review L1)', async () => {
    const t = await setup();
    await t.h.db.consentRecord.deleteMany({ where: { userId: t.esha.userId } });
    await t.h.db.consentRecord.create({
      data: { userId: t.esha.userId, consentVersion: '2026-12-v7', acceptedAt: t.h.clock.now() },
    });
    const g = t.data(
      await t.call('POST', '/api/v1/chats/project', t.neha.accessToken, {
        projectId: t.project.id,
      }),
      ChatSummarySchema,
    );
    await t.send(t.neha.accessToken, g.id, 'Poster ready');
    expect(t.events[0]?.memberIds).toEqual([t.neha.userId]);
  });

  it("the owner opening someone else's chat is audited once a day, without text (review L4)", async () => {
    const t = await setup();
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    await t.send(t.rahul.accessToken, chat.id, SECRET);
    await t.messages(t.owner, chat.id);
    await t.messages(t.owner, chat.id);
    // The two people themselves are not audited.
    await t.messages(t.priya.accessToken, chat.id);
    const rows = await t.h.db.auditLog.findMany({ where: { action: 'chat.read_by_owner' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity: 'chat', entityId: chat.id });
    expect(JSON.stringify(rows)).not.toContain('password mat bhejna');
    t.h.clock.advanceMinutes(24 * 60);
    // A day later the old access token has expired: log in again.
    await t.messages(await t.h.ownerToken(), chat.id);
    expect(await t.h.db.auditLog.count({ where: { action: 'chat.read_by_owner' } })).toBe(2);
  });

  it('paging never skips messages sent in the same millisecond, and checks the cursor', async () => {
    const t = await setup();
    const chat = await t.openDirect(t.rahul.accessToken, t.priya.userId);
    // The test clock stands still: all 52 have the same time.
    for (let i = 1; i <= 52; i++) await t.send(t.rahul.accessToken, chat.id, `m${i}`);
    const first = await t.messages(t.priya.accessToken, chat.id);
    const older = await t.messages(t.priya.accessToken, chat.id, first.nextBefore ?? undefined);
    const all = [...older.messages, ...first.messages].map((m) => m.body).sort();
    expect(all).toHaveLength(52);
    expect(new Set(all).size).toBe(52);
    // A message id from another chat is not a cursor here.
    const other = await t.openDirect(t.neha.accessToken, t.esha.userId);
    const sent = await t.send(t.neha.accessToken, other.id, 'x');
    const foreign = sent.json<{ data: { id: string } }>().data.id;
    const res = await t.call(
      'GET',
      `/api/v1/chats/${chat.id}/messages?before=${foreign}`,
      t.priya.accessToken,
    );
    expect(res.statusCode).toBe(404);
  });

  it("an employee cannot take over the owner's push endpoint on a shared browser (review L3)", async () => {
    const t = await setup({ push: fakePushSender() });
    const sub = (token: string) =>
      t.call('POST', '/api/v1/push/subscribe', token, {
        endpoint: 'https://fcm.googleapis.com/fcm/send/office-pc',
        keys: KEYS,
        expirationTime: null,
      });
    expect((await sub(t.owner)).statusCode).toBe(200);
    const res = await sub(t.rahul.accessToken);
    expect(res.statusCode).toBe(409);
    expect(t.code(res)).toBe('PUSH_ENDPOINT_TAKEN');
    const row = await t.h.db.pushSubscription.findFirstOrThrow();
    expect(row.userId).toBe(t.ownerId);
  });
});
