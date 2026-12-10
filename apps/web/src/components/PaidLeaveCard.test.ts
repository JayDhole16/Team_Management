import { describe, expect, it } from 'vitest';
import { paidLeaveResultText } from './PaidLeaveCard';

describe('paidLeaveResultText', () => {
  it('says how many days were added', () => {
    expect(paidLeaveResultText({ added: ['2026-10-19'], skipped: [] })).toBe('Added 1 day.');
    expect(paidLeaveResultText({ added: ['2026-10-19', '2026-10-20'], skipped: [] })).toBe(
      'Added 2 days.',
    );
  });

  it('lists the skipped days with the reason', () => {
    expect(
      paidLeaveResultText({
        added: [],
        skipped: [
          { day: '2026-10-25', reason: 'SUNDAY' },
          { day: '2026-11-08', reason: 'HOLIDAY' },
        ],
      }),
    ).toBe('No days added. Skipped: Sun, 25 Oct 2026 (Sunday), Sun, 8 Nov 2026 (holiday).');
  });
});
