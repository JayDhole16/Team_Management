import { describe, expect, it } from 'vitest';
import { heartbeatState } from './heartbeat-state';

describe('heartbeatState', () => {
  it('ACTIVE with recent input, IDLE after the idle interval without input', () => {
    expect(heartbeatState({ idleSec: 0, locked: false, idleIntervalMin: 20 })).toBe('ACTIVE');
    expect(heartbeatState({ idleSec: 20 * 60 - 1, locked: false, idleIntervalMin: 20 })).toBe(
      'ACTIVE',
    );
    expect(heartbeatState({ idleSec: 20 * 60, locked: false, idleIntervalMin: 20 })).toBe('IDLE');
    expect(heartbeatState({ idleSec: 5 * 60, locked: false, idleIntervalMin: 5 })).toBe('IDLE');
  });

  it('a locked screen is IDLE at once', () => {
    expect(heartbeatState({ idleSec: 0, locked: true, idleIntervalMin: 20 })).toBe('IDLE');
  });

  it('a render or export keeps it ACTIVE without input (PRD Q7)', () => {
    expect(
      heartbeatState({ idleSec: 3600, locked: false, idleIntervalMin: 20, background: true }),
    ).toBe('ACTIVE');
    // A locked screen still counts as away from the desk.
    expect(
      heartbeatState({ idleSec: 3600, locked: true, idleIntervalMin: 20, background: true }),
    ).toBe('IDLE');
  });

  it('AWAY while "Are you there?" waits for an answer, whatever else is true', () => {
    expect(
      heartbeatState({ idleSec: 0, locked: false, idleIntervalMin: 20, awaitingAnswer: true }),
    ).toBe('AWAY');
  });
});
