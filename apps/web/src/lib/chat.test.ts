import { describe, expect, it } from 'vitest';
import { chatTime, chatTitle, filterContacts, unreadText } from './chat';

describe('chat texts (Phase 18)', () => {
  it('shows only the time for a message today (India time), else the date too', () => {
    // 2026-12-16 10:00 IST
    const now = Date.parse('2026-12-16T04:30:00.000Z');
    expect(chatTime('2026-12-16T08:35:00.000Z', now)).toBe('14:05');
    // 23:50 IST on the 15th is yesterday even though it is the 15th in UTC too.
    expect(chatTime('2026-12-15T18:20:00.000Z', now)).toMatch(/15 Dec 2026/);
    // 00:10 IST on the 16th is still today although it was the 15th in UTC.
    expect(chatTime('2026-12-15T18:40:00.000Z', now)).toBe('00:10');
  });

  it('titles a DM, a project group and someone else’s chat (owner)', () => {
    expect(chatTitle({ kind: 'DIRECT', title: 'Rahul Verma', subtitle: null })).toBe('Rahul Verma');
    expect(chatTitle({ kind: 'PROJECT', title: 'Website', subtitle: 'Project group' })).toBe(
      'Website (project group)',
    );
    expect(chatTitle({ kind: 'DIRECT', title: 'Priya Patel', subtitle: 'with Rahul Verma' })).toBe(
      'Priya Patel with Rahul Verma',
    );
  });

  it('filters contacts by name or label, case ignored', () => {
    const people = [
      { userId: '1', name: 'Rahul Verma', label: 'Frontend developer' },
      { userId: '2', name: 'Test Owner', label: 'Owner' },
      { userId: '3', name: 'Neha', label: null },
    ];
    expect(filterContacts(people, '  ').map((p) => p.userId)).toEqual(['1', '2', '3']);
    expect(filterContacts(people, 'FRONT').map((p) => p.userId)).toEqual(['1']);
    expect(filterContacts(people, 'neh').map((p) => p.userId)).toEqual(['3']);
  });

  it('unread text', () => {
    expect(unreadText(0)).toBe('');
    expect(unreadText(3)).toBe('3 unread');
  });
});
