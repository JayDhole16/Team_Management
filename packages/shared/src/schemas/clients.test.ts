import { describe, expect, it } from 'vitest';
import { PersonNameSchema } from './common';
import {
  AcceptRequestBodySchema,
  ClientRegisterBodySchema,
  ProjectRequestBodySchema,
  CLIENT_TERMS_TEXT,
  clientProgress,
  clientRequestStatusText,
  requestLimitText,
} from './clients';

describe('client progress (Phase 19)', () => {
  it('stage and percentage from task statuses', () => {
    expect(clientProgress([])).toEqual({ stage: 'NOT_STARTED', percent: 0 });
    expect(clientProgress(['PENDING', 'PENDING'])).toEqual({ stage: 'NOT_STARTED', percent: 0 });
    expect(clientProgress(['COMPLETED', 'IN_PROGRESS', 'PENDING'])).toEqual({
      stage: 'IN_PROGRESS',
      percent: 33,
    });
    expect(clientProgress(['BLOCKED', 'PENDING'])).toEqual({ stage: 'IN_PROGRESS', percent: 0 });
    // 100% only when every task is done (199 of 200 is 99%).
    expect(clientProgress([...Array(199).fill('COMPLETED'), 'PENDING']).percent).toBe(99);
    expect(clientProgress(['COMPLETED', 'COMPLETED'])).toEqual({
      stage: 'COMPLETED',
      percent: 100,
    });
  });

  it('status words for the client', () => {
    expect(clientRequestStatusText({ status: 'PENDING', progress: null })).toBe(
      'Waiting for reply',
    );
    expect(clientRequestStatusText({ status: 'DECLINED', progress: null })).toBe('Declined');
    expect(
      clientRequestStatusText({
        status: 'ACCEPTED',
        progress: { stage: 'NOT_STARTED', percent: 0 },
      }),
    ).toBe('Accepted, not started yet');
    expect(
      clientRequestStatusText({
        status: 'ACCEPTED',
        progress: { stage: 'IN_PROGRESS', percent: 40 },
      }),
    ).toBe('In progress');
    expect(
      clientRequestStatusText({
        status: 'ACCEPTED',
        progress: { stage: 'COMPLETED', percent: 100 },
      }),
    ).toBe('Completed');
  });

  it('the registration body is strict and the terms say nothing is tracked', () => {
    const base = {
      token: 't',
      name: 'Anita Rao',
      email: 'a@b.example',
      password: 'Strong-Employee-Pw-42',
      termsAccepted: true,
      termsVersion: 'client-2026-12-v1',
    };
    expect(ClientRegisterBodySchema.safeParse(base).success).toBe(true);
    expect(ClientRegisterBodySchema.safeParse({ ...base, role: 'OWNER' }).success).toBe(false);
    expect(ClientRegisterBodySchema.safeParse({ ...base, deviceMode: 'PERSONAL' }).success).toBe(
      false,
    );
    expect(CLIENT_TERMS_TEXT).toContain('Only the owner of Leaders Key reads them');
  });
});

describe('client request text (Phase 19 review)', () => {
  it('minimums count characters as the database does (emoji are one each)', () => {
    const ok = (title: string, description = 'A website with a shop.') =>
      ProjectRequestBodySchema.safeParse({ title, description }).success;
    expect(ok('🚀🚀')).toBe(false);
    expect(ok('🚀🚀🚀')).toBe(true);
    expect(ok('Site', '🚀🚀🚀🚀🚀')).toBe(false);
    expect(ok('Site', '🚀'.repeat(10))).toBe(true);
    expect(ok('Site\u202E')).toBe(false);
  });

  it('accept needs the owner-written name and summary, nothing else', () => {
    expect(
      AcceptRequestBodySchema.safeParse({ title: 'Acme site', summary: 'Five pages.' }).success,
    ).toBe(true);
    expect(AcceptRequestBodySchema.safeParse({ title: 'Acme site' }).success).toBe(false);
    expect(
      AcceptRequestBodySchema.safeParse({ title: 'Acme site', summary: 'x', clientId: 'y' })
        .success,
    ).toBe(false);
  });

  it('says how many requests wait when no more can be sent', () => {
    expect(requestLimitText(10)).toMatch(/^You have 10 requests waiting .* one of them/);
    expect(requestLimitText(1)).toMatch(/^You have 1 request waiting /);
  });

  it('names refuse invisible direction characters', () => {
    expect(PersonNameSchema.safeParse('Anita Rao').success).toBe(true);
    expect(PersonNameSchema.safeParse('अनीता राव').success).toBe(true);
    expect(PersonNameSchema.safeParse('Anita\u202Egnp.exe').success).toBe(false);
  });
});
