import { describe, expect, it } from 'vitest';
import { sessionCountNote } from './HoursViews';

describe('sessionCountNote (time counts only while the desktop agent runs)', () => {
  const startedAt = '2026-10-20T04:00:00.000Z';

  it('says nothing when the agent ran from the start', () => {
    expect(sessionCountNote({ startedAt, countedFrom: startedAt })).toBe('');
  });

  it('says when the counting started late', () => {
    // 04:40 UTC is 10:10 in India.
    expect(sessionCountNote({ startedAt, countedFrom: '2026-10-20T04:40:00.000Z' })).toMatch(
      /counted from .*10:10.* \(desktop agent started\)$/,
    );
  });

  it('says when nothing was counted', () => {
    expect(sessionCountNote({ startedAt, countedFrom: null })).toBe(
      ' · not counted (desktop agent not running)',
    );
  });
});
