import { describe, expect, it } from 'vitest';
import {
  clientEffects,
  employeeEffects,
  ownerEffects,
  reconnectKeys,
  TEAM_ALERTS_PATH,
} from './effects';

const ID = '11111111-1111-4111-8111-111111111111';
const AT = '2026-10-20T10:00:00.000Z';

describe('owner realtime effects', () => {
  it('an idle alert beeps and shows a sticky toast with the name and reason', () => {
    const fx = ownerEffects({
      event: 'idle:alert',
      payload: { alertId: ID, userId: ID, name: 'Rahul Sharma', reason: 'NO_FACE', at: AT },
    });
    expect(fx.beep).toBe(true);
    expect(fx.toast).toMatchObject({
      title: 'Idle alert',
      body: 'Rahul Sharma: nobody at the camera',
      sticky: true,
      link: { to: '/owner/alerts' },
    });
    expect(fx.invalidate).toEqual(expect.arrayContaining(['live', 'alerts', 'alerts-open']));
  });

  it('a security alert beeps too', () => {
    const fx = ownerEffects({
      event: 'security:alert',
      payload: { alertId: ID, kind: 'CLAIM_IP_BLOCKED', message: 'Too many wrong codes', at: AT },
    });
    expect(fx.beep).toBe(true);
    expect(fx.toast?.body).toBe('Too many wrong codes');
  });

  it('a company MacBook (tamper) alert beeps, stays and links to Access rules', () => {
    const fx = ownerEffects({
      event: 'tamper:alert',
      payload: { alertId: ID, userId: ID, name: 'Neha', tamperKind: 'PROXY_CHANGED', at: AT },
    });
    expect(fx.beep).toBe(true);
    expect(fx.toast).toMatchObject({
      title: 'Restricted mode alert',
      body: 'Neha: website blocking settings were changed',
      sticky: true,
      link: { to: '/owner/access-rules' },
    });
    expect(fx.invalidate).toEqual(expect.arrayContaining(['alerts', 'alerts-open', 'restriction']));
  });

  it('a device mismatch names the problem in plain words', () => {
    const fx = ownerEffects({
      event: 'tamper:alert',
      payload: { alertId: ID, userId: ID, name: 'Neha', tamperKind: 'DEVICE_MISMATCH', at: AT },
    });
    expect(fx.toast?.body).toBe('Neha: Company MacBook setting does not match this computer');
  });

  it('a registration shows name, role and device type, without a beep', () => {
    const fx = ownerEffects({
      event: 'employee:registered',
      payload: {
        userId: ID,
        name: 'Neha',
        jobRole: 'Video Editor',
        deviceMode: 'COMPANY_MACBOOK',
        workType: 'OFFICE',
        at: AT,
      },
    });
    expect(fx.beep).toBe(false);
    expect(fx.toast?.body).toBe('Neha · Video Editor · Company MacBook');
    expect(fx.toast?.link?.to).toBe(`/owner/employees/${ID}`);
  });

  it('status, updates, task changes and acks only refresh data', () => {
    expect(
      ownerEffects({
        event: 'status:changed',
        payload: { userId: ID, status: 'IDLE', agentRunning: true, at: AT },
      }),
    ).toEqual({ invalidate: ['live'], toast: null, beep: false });
    const update = ownerEffects({
      event: 'update:new',
      payload: { updateId: ID, employeeId: ID, at: AT },
    });
    expect(update.invalidate).toEqual(['updates', 'updates-unread']);
    // Green, gone after a few seconds, no beep (only alerts beep).
    expect(update.toast).toMatchObject({ title: 'New update', tone: 'message', sticky: false });
    expect(update.beep).toBe(false);
    expect(
      ownerEffects({ event: 'task:status-changed', payload: { taskId: ID, at: AT } }).toast,
    ).toBeNull();
    expect(ownerEffects({ event: 'alert:acked', payload: { at: AT } }).invalidate).toEqual([
      'alerts',
      'alerts-open',
    ]);
  });
});

describe('quiet alerts', () => {
  it('a late or out-of-session alert refreshes the lists without a beep or toast', () => {
    expect(ownerEffects({ event: 'alert:stored', payload: { alertId: ID, at: AT } })).toEqual({
      invalidate: ['alerts', 'alerts-open', 'live'],
      toast: null,
      beep: false,
    });
  });
});

describe('employee realtime effects', () => {
  it('a new task shows a toast and refreshes My tasks', () => {
    const fx = employeeEffects({ event: 'task:assigned', payload: { taskId: ID, at: AT } });
    expect(fx.toast).toMatchObject({
      title: 'New task assigned',
      // The owner or a sub-admin may have sent it (Phase 14).
      body: 'You have a new task.',
      link: { to: '/me/tasks' },
    });
    expect(fx.invalidate).toEqual(['my-tasks', 'working-on', 'completion']);
    expect(fx.beep).toBe(false);
  });

  it('a session started or stopped elsewhere (desktop agent) refreshes the timer quietly', () => {
    expect(employeeEffects({ event: 'session:changed', payload: { at: AT } })).toEqual({
      invalidate: ['my-today', 'my-hours', 'working-on', 'my-field-day', 'my-workday'],
      toast: null,
      beep: false,
    });
  });
});

describe('sub-admin realtime effects (Phase 13)', () => {
  it('an idle alert in their department beeps and links to Team alerts, not the owner page', () => {
    const fx = employeeEffects({
      event: 'idle:alert',
      payload: { alertId: ID, userId: ID, name: 'Rahul Sharma', reason: 'NO_FACE', at: AT },
    });
    expect(fx.beep).toBe(true);
    expect(fx.toast).toMatchObject({
      title: 'Idle alert',
      body: 'Rahul Sharma: nobody at the camera',
      sticky: true,
      link: { to: '/me/team/alerts' },
    });
    expect(fx.invalidate).toEqual(['team-live', 'team-alerts', 'team-alerts-open']);
  });

  it('a restricted mode alert links to Team alerts (sub-admins have no Access rules page)', () => {
    const fx = employeeEffects({
      event: 'tamper:alert',
      payload: { alertId: ID, userId: ID, name: 'Neha', tamperKind: 'PROXY_CHANGED', at: AT },
    });
    expect(fx.beep).toBe(true);
    expect(fx.toast?.link).toEqual({ to: '/me/team/alerts', label: 'Open team alerts' });
    expect(fx.invalidate).not.toContain('restriction');
  });

  it('live status, acknowledgements and quiet alerts refresh the team pages without a toast', () => {
    const status = employeeEffects({
      event: 'status:changed',
      payload: { userId: ID, status: 'WORKING', agentRunning: true, at: AT },
    });
    expect(status).toEqual({ invalidate: ['team-live'], toast: null, beep: false });
    expect(employeeEffects({ event: 'alert:acked', payload: { at: AT } }).invalidate).toEqual([
      'team-alerts',
      'team-alerts-open',
    ]);
    const stored = employeeEffects({ event: 'alert:stored', payload: { alertId: ID, at: AT } });
    expect(stored.toast).toBeNull();
    expect(stored.invalidate).toContain('team-live');
  });

  it('a grant or revoke refreshes the menu and every team page', () => {
    const fx = employeeEffects({ event: 'team:access-changed', payload: { at: AT } });
    expect(fx.invalidate).toEqual(
      expect.arrayContaining(['team-access', 'team-live', 'team-alerts', 'team-members']),
    );
    expect(fx.toast).toBeNull();
  });
});

describe('task changes (Phase 14)', () => {
  it('refresh the task, project and completion pages of the owner and sub-admins, quietly', () => {
    const owner = ownerEffects({ event: 'task:changed', payload: { taskId: ID, at: AT } });
    expect(owner).toEqual({
      invalidate: ['tasks', 'projects', 'project', 'completion'],
      toast: null,
      beep: false,
    });
    // An employee may be the one doing the task: an edit reaches My tasks too.
    const team = employeeEffects({ event: 'task:changed', payload: { taskId: ID, at: AT } });
    expect(team).toEqual({
      invalidate: ['my-tasks', 'working-on', 'tasks', 'projects', 'project', 'completion'],
      toast: null,
      beep: false,
    });
    // A project made or edited has no task id.
    expect(
      ownerEffects({ event: 'task:changed', payload: { taskId: null, at: AT } }).invalidate,
    ).toContain('projects');
    // The owner's status event is followed by task:changed, so it refreshes nothing itself.
    expect(
      ownerEffects({ event: 'task:status-changed', payload: { taskId: ID, at: AT } }).invalidate,
    ).toEqual([]);
    // A project given or taken back comes as a team access change.
    expect(
      employeeEffects({ event: 'team:access-changed', payload: { at: AT } }).invalidate,
    ).toEqual(expect.arrayContaining(['projects', 'project', 'tasks', 'completion']));
  });
});

describe('after a reconnect', () => {
  it('refreshes what events would have changed', () => {
    expect(reconnectKeys('OWNER')).toEqual(
      expect.arrayContaining(['live', 'alerts', 'alerts-open', 'updates-unread']),
    );
    expect(reconnectKeys('EMPLOYEE')).toEqual(
      expect.arrayContaining([
        'my-tasks',
        'my-today',
        'my-hours',
        'working-on',
        'my-field-day',
        'team-access',
        'team-alerts',
      ]),
    );
  });
});

describe('working-day events (Phase 16)', () => {
  const overrun = {
    alertId: ID,
    userId: ID,
    name: 'Rahul',
    workdayKind: 'BREAK_OVERRUN' as const,
    minutes: 30,
    at: AT,
  };

  it('the owner hears a beep and keeps a toast for an overrun or an extra-break request', () => {
    const fx = ownerEffects({ event: 'workday:alert', payload: overrun });
    expect(fx.beep).toBe(true);
    expect(fx.toast).toMatchObject({
      title: 'Break ran over',
      sticky: true,
      link: { to: '/owner/alerts' },
    });
    expect(fx.toast?.body).toMatch(/^Rahul: break ran over/);
    expect(fx.invalidate).toEqual(expect.arrayContaining(['alerts', 'alerts-open']));

    const ask = ownerEffects({
      event: 'workday:alert',
      payload: { ...overrun, workdayKind: 'BREAK_REQUEST', minutes: 20 },
    });
    expect(ask.toast).toMatchObject({
      title: 'Extra break request',
      body: 'Rahul: asks for an extra break (20 min)',
    });
  });

  it('a sub-admin gets the team version, linking to Team alerts', () => {
    const fx = employeeEffects({
      event: 'workday:alert',
      payload: { ...overrun, workdayKind: 'DAY_SHORT', minutes: 400 },
    });
    expect(fx.beep).toBe(true);
    expect(fx.toast).toMatchObject({ title: 'Day ended short', link: { to: TEAM_ALERTS_PATH } });
    expect(fx.toast?.body).toContain('6h 40m');
    expect(fx.invalidate).toEqual(['team-alerts', 'team-alerts-open']);
  });

  it('the employee is told when the break time is up, with a beep and a toast that stays', () => {
    const fx = employeeEffects({
      event: 'workday:notice',
      payload: { kind: 'BREAK_TIME_UP', minutes: 15, at: AT },
    });
    expect(fx.beep).toBe(true);
    expect(fx.toast).toMatchObject({ title: 'Your break time is up', sticky: true });
    expect(fx.invalidate).toEqual(['my-workday']);
  });

  it('8 hours done is a quiet toast; the owner’s answer stays until closed', () => {
    const eight = employeeEffects({
      event: 'workday:notice',
      payload: { kind: 'EIGHT_HOURS', minutes: null, at: AT },
    });
    expect(eight.beep).toBe(false);
    expect(eight.toast).toMatchObject({ title: 'Your 8 hours are done', sticky: false });
    const approved = employeeEffects({
      event: 'workday:notice',
      payload: { kind: 'BREAK_APPROVED', minutes: 20, at: AT },
    });
    expect(approved.toast).toMatchObject({ title: 'Extra break approved', sticky: true });
    expect(approved.toast?.body).toContain('20 min');
  });

  it('a break started or ended elsewhere refreshes the break picker', () => {
    expect(employeeEffects({ event: 'session:changed', payload: { at: AT } }).invalidate).toContain(
      'my-workday',
    );
    expect(reconnectKeys('EMPLOYEE')).toContain('my-workday');
  });
});

describe('salary (Phase 17)', () => {
  it('a published slip refreshes My salary with a quiet toast (no amount in the event)', () => {
    const fx = employeeEffects({ event: 'salary:published', payload: { month: '2026-11' } });
    expect(fx.invalidate).toEqual(['my-salary']);
    expect(fx.beep).toBe(false);
    expect(fx.toast).toMatchObject({
      title: 'Salary slip ready',
      body: 'Your slip for November 2026 is ready.',
      link: { to: '/me/salary' },
    });
    expect(reconnectKeys('EMPLOYEE')).toContain('my-salary');
    expect(employeeEffects({ event: 'salary:changed', payload: { month: '2026-11' } })).toEqual({
      invalidate: ['my-salary'],
      toast: null,
      beep: false,
    });
  });
});

describe('chat (Phase 18)', () => {
  const payload = { chatId: ID, senderId: ID, at: AT };
  it('a new message only refreshes the chat lists, quietly, for owner and employees', () => {
    for (const fx of [
      ownerEffects({ event: 'chat:message', payload }),
      employeeEffects({ event: 'chat:message', payload }),
    ]) {
      expect(fx).toEqual({ invalidate: ['chats'], toast: null, beep: false });
    }
  });
  it('a deleted chat refreshes the chat pages quietly, for every role', () => {
    const deleted = { chatId: ID, at: AT };
    for (const fx of [
      ownerEffects({ event: 'chat:deleted', payload: deleted }),
      employeeEffects({ event: 'chat:deleted', payload: deleted }),
      clientEffects({ event: 'chat:deleted', payload: deleted }),
    ]) {
      expect(fx).toEqual({ invalidate: ['chats'], toast: null, beep: false });
    }
  });
  it('a reconnect refetches chats', () => {
    expect(reconnectKeys('OWNER')).toContain('chats');
    expect(reconnectKeys('EMPLOYEE')).toContain('chats');
  });
});

describe('clients (Phase 19)', () => {
  it('the owner gets a toast for a new request and a new client, without a beep', () => {
    const fx = ownerEffects({ event: 'request:new', payload: { requestId: ID, at: AT } });
    expect(fx).toMatchObject({
      invalidate: ['project-requests', 'clients'],
      beep: false,
      toast: { title: 'New project request', link: { to: '/owner/clients' } },
    });
    const reg = ownerEffects({
      event: 'client:registered',
      payload: { userId: ID, name: 'Anita Rao', companyName: 'Acme', at: AT },
    });
    expect(reg.toast?.body).toBe('Anita Rao · Acme');
  });

  it("a client's page refreshes chats and their requests", () => {
    expect(
      clientEffects({ event: 'chat:message', payload: { chatId: ID, senderId: ID, at: AT } }),
    ).toEqual({ invalidate: ['chats'], toast: null, beep: false });
    const fx = clientEffects({
      event: 'request:changed',
      payload: { requestId: ID, status: 'ACCEPTED', at: AT },
    });
    expect(fx.invalidate).toEqual(['client-requests']);
    expect(fx.toast?.title).toBe('Request accepted');
    expect(fx.toast?.tone).toBe('message');
    expect(reconnectKeys('CLIENT')).toEqual(['chats', 'client-requests']);
    expect(reconnectKeys('OWNER')).toEqual(expect.arrayContaining(['clients', 'project-requests']));
  });
});
