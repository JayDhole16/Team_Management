import { describe, expect, it } from 'vitest';
import { directPair, directReadOnlyReason, mayDirect, type ChatPerson } from './chat-rules';

const DEV = 'dept-dev';
const GFX = 'dept-gfx';
const person = (id: string, over: Partial<ChatPerson> = {}): ChatPerson => ({
  id,
  role: 'EMPLOYEE',
  status: 'ACTIVE',
  departmentId: DEV,
  managedDepartmentIds: [],
  ...over,
});

describe('mayDirect (Phase 18, decided 2026-12-16)', () => {
  const rahul = person('rahul');
  const priya = person('priya');
  const neha = person('neha', { departmentId: GFX });
  const owner = person('owner', { role: 'OWNER', departmentId: null });

  it('the owner chats with everyone', () => {
    expect(mayDirect(owner, neha, false)).toBe(true);
    expect(mayDirect(neha, owner, false)).toBe(true);
  });

  it('same department, or one shared project', () => {
    expect(mayDirect(rahul, priya, false)).toBe(true);
    expect(mayDirect(rahul, neha, false)).toBe(false);
    expect(mayDirect(rahul, neha, true)).toBe(true);
  });

  it("a sub-admin and their department's employees, both ways", () => {
    const boss = person('boss', { departmentId: GFX, managedDepartmentIds: [DEV] });
    expect(mayDirect(boss, rahul, false)).toBe(true);
    expect(mayDirect(rahul, boss, false)).toBe(true);
    expect(mayDirect(boss, person('x', { departmentId: 'other' }), false)).toBe(false);
  });

  it('nobody without a department matches by department alone', () => {
    const a = person('a', { departmentId: null });
    const b = person('b', { departmentId: null });
    expect(mayDirect(a, b, false)).toBe(false);
  });

  it('never yourself, never a removed person', () => {
    expect(mayDirect(rahul, rahul, true)).toBe(false);
    const gone = person('gone', { status: 'DEACTIVATED' });
    expect(mayDirect(rahul, gone, true)).toBe(false);
    expect(mayDirect(owner, gone, true)).toBe(false);
  });

  it('a client chats only with the owner (Phase 19)', () => {
    const client = person('client', { role: 'CLIENT', departmentId: null });
    expect(mayDirect(client, owner, false)).toBe(true);
    expect(mayDirect(owner, client, false)).toBe(true);
    expect(mayDirect(client, rahul, true)).toBe(false);
    expect(mayDirect(rahul, client, true)).toBe(false);
    const boss = person('boss', { managedDepartmentIds: [DEV] });
    expect(mayDirect(boss, client, false)).toBe(false);
    expect(mayDirect(client, person('client2', { role: 'CLIENT', departmentId: null }), true)).toBe(
      false,
    );
    expect(directReadOnlyReason(owner, { ...client, status: 'DEACTIVATED' }, false)).toBe(
      'This client account is closed.',
    );
  });

  it('read-only reasons', () => {
    expect(directReadOnlyReason(rahul, priya, false)).toBeNull();
    expect(directReadOnlyReason(rahul, neha, false)).toContain('no longer message');
    expect(directReadOnlyReason(rahul, null, false)).toContain('no longer works here');
  });

  it('one stored order for a pair', () => {
    const b = 'b2c3d4e5-0000-4000-8000-000000000000';
    const a = 'A1B2C3D4-0000-4000-8000-000000000000';
    expect(directPair(b, a)).toEqual([a.toLowerCase(), b]);
    expect(directPair(a, b)).toEqual(directPair(b, a));
  });
});
