import { describe, expect, it } from 'vitest';
import { heartbeatState } from './heartbeat-state';

describe('heartbeatState (until the Phase 9 idle check)', () => {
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
});
