import { describe, expect, it } from 'vitest';
import { isCheckDue, msUntilCheck, type CheckDueInput } from './schedule';

const base: CheckDueInput = {
  working: true,
  promptOpen: false,
  checking: false,
  anchorMs: 0,
  intervalMin: 20,
  nowMs: 20 * 60_000,
};

describe('idle check schedule', () => {
  it('is due one full interval after the anchor', () => {
    expect(isCheckDue(base)).toBe(true);
    expect(isCheckDue({ ...base, nowMs: 20 * 60_000 - 1 })).toBe(false);
    expect(msUntilCheck({ ...base, nowMs: 5 * 60_000 })).toBe(15 * 60_000);
  });

  it('never while on break, while the prompt is open, during a check or before anchoring', () => {
    expect(isCheckDue({ ...base, working: false })).toBe(false);
    expect(isCheckDue({ ...base, promptOpen: true })).toBe(false);
    expect(isCheckDue({ ...base, checking: true })).toBe(false);
    expect(isCheckDue({ ...base, anchorMs: null })).toBe(false);
    expect(msUntilCheck({ ...base, promptOpen: true })).toBeNull();
  });

  it('an interval change from the owner applies at once (O-7)', () => {
    const at = { ...base, nowMs: 6 * 60_000 };
    expect(isCheckDue(at)).toBe(false);
    expect(isCheckDue({ ...at, intervalMin: 5 })).toBe(true);
    expect(msUntilCheck({ ...at, intervalMin: 30 })).toBe(24 * 60_000);
  });
});
