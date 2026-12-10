import { describe, expect, it } from 'vitest';
import { breakLeftLine, breakLine, breakOffer, choiceLabel } from './break-text';

describe('agent break texts (Phase 16)', () => {
  it('labels, the break line and the time left', () => {
    expect(choiceLabel('LUNCH')).toBe('Lunch break (30 min)');
    expect(choiceLabel('TEA')).toBe('Tea break (15 min)');
    expect(
      breakLine({
        kind: 'TEA',
        startedAt: '2026-10-20T09:00:00.000Z',
        plannedEndAt: '2026-10-20T09:15:00.000Z',
        awayReason: null,
      }),
    ).toBe('Tea break · back by 14:45');
    expect(
      breakLine({
        kind: 'AWAY',
        startedAt: '2026-10-20T09:00:00.000Z',
        plannedEndAt: '2026-10-20T09:15:00.000Z',
        awayReason: 'QUIT',
      }),
    ).toBe('Away (agent closed) · back by 14:45');
    expect(
      breakLine({
        kind: 'UNSPECIFIED',
        startedAt: '2026-10-20T09:00:00.000Z',
        plannedEndAt: null,
        awayReason: null,
      }),
    ).toBe('Break');
    expect(breakLeftLine(45 * 60)).toBe('45m of break time left today');
    expect(breakLeftLine(30)).toBe('No break time left today');
  });

  it('no workday (an older server) is a plain stop', () => {
    expect(breakOffer(null)).toEqual({ kind: 'plain' });
  });
});
