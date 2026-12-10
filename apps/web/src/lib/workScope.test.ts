import { describe, expect, it } from 'vitest';
import { originalLabel, senderText, subAdminChoices, withSelf, workBase } from './workScope';

describe('work scope (Phase 14)', () => {
  it('owner pages live under /owner, a sub-admin’s under /me/team', () => {
    expect(workBase('owner')).toBe('/owner');
    expect(workBase('team')).toBe('/me/team');
  });

  it('adds the sub-admin to their own picker once', () => {
    const me = { id: 'me', name: 'Lena (me)', email: 'lena@x.com', jobRoleId: 'dev' };
    const rahul = { id: 'r', name: 'Rahul', email: 'rahul@x.com', jobRoleId: 'dev' };
    expect(withSelf([rahul], me).map((p) => p.id)).toEqual(['r', 'me']);
    // In their own department: listed once, in place, and marked "(me)".
    expect(withSelf([{ ...me, name: 'Lena' }, rahul], me).map((p) => p.name)).toEqual([
      'Lena (me)',
      'Rahul',
    ]);
  });

  it('offers only employees with access to a department that is not archived', () => {
    const departments = [
      { id: 'dev', archived: false },
      { id: 'old', archived: true },
    ];
    const people = [
      { id: 'lena', managedDepartmentIds: ['dev'] },
      { id: 'omar', managedDepartmentIds: ['old'] },
      { id: 'ravi', managedDepartmentIds: [] },
      { id: 'mia', managedDepartmentIds: ['old', 'dev'] },
    ];
    expect(subAdminChoices(people, departments).map((p) => p.id)).toEqual(['lena', 'mia']);
  });

  it('says who sent a task where it matters', () => {
    const owner = { name: 'Boss', owner: true };
    const lena = { name: 'Lena', owner: false };
    expect(senderText(owner, 'owner')).toBeNull();
    expect(senderText(lena, 'owner')).toBe('Sent by Lena (sub-admin)');
    expect(senderText(owner, 'team')).toBe('From the owner');
    expect(senderText(lena, 'team')).toBe('From Lena');
  });

  it('labels the sender’s own words', () => {
    expect(originalLabel({ name: 'Boss', owner: true }, 'owner')).toBe('You wrote');
    expect(originalLabel({ name: 'Lena', owner: false }, 'owner')).toBe('Lena wrote');
    // A sub-admin only ever receives their own words.
    expect(originalLabel({ name: 'Lena', owner: false }, 'team')).toBe('You wrote');
  });
});
