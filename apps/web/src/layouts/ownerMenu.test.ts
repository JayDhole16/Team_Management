import { describe, expect, it } from 'vitest';
import { groupBySection } from './AppShell';
import { OWNER_TAB_PATHS, ownerMenu } from './ownerMenu';

const counts = { openAlerts: 2, unreadUpdates: 3, unreadChats: 1, pendingRequests: 4 };

describe('owner menu (colours and groups, 2026-12-16)', () => {
  it('badges by meaning: red alerts, green updates and chats, amber client requests', () => {
    const byPath = new Map(ownerMenu(counts).map((i) => [i.to, i]));
    expect(byPath.get('/owner/alerts')).toMatchObject({ badge: 2, badgeTone: 'red' });
    expect(byPath.get('/owner/updates')).toMatchObject({ badge: 3, badgeTone: 'green' });
    expect(byPath.get('/owner/chats')).toMatchObject({ badge: 1, badgeTone: 'green' });
    expect(byPath.get('/owner/clients')).toMatchObject({ badge: 4, badgeTone: 'amber' });
  });

  it('every item is in a group, each group shows once, the tabs are menu items', () => {
    const menu = ownerMenu(counts);
    expect(menu.every((i) => i.section)).toBe(true);
    const groups = groupBySection(menu).map((g) => g.section);
    expect(groups).toEqual(['Today', 'Work', 'People', 'Pay and time off', 'Setup']);
    expect(new Set(groups).size).toBe(groups.length);
    for (const path of OWNER_TAB_PATHS) expect(menu.some((i) => i.to === path)).toBe(true);
    expect(new Set(menu.map((i) => i.to)).size).toBe(menu.length);
  });

  it('groupBySection keeps order and splits only on a change of section', () => {
    expect(
      groupBySection([
        { to: '/a', label: 'A', section: 'X' },
        { to: '/b', label: 'B', section: 'X' },
        { to: '/c', label: 'C' },
      ]).map((g) => [g.section, g.items.map((i) => i.to)]),
    ).toEqual([
      ['X', ['/a', '/b']],
      [undefined, ['/c']],
    ]);
  });
});
