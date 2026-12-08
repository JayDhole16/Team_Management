import { describe, expect, it } from 'vitest';
import { ProxyWatch } from './tamper';

describe('ProxyWatch', () => {
  it('after the settings were right: two wrong readings in a row are one report', () => {
    const w = new ProxyWatch(0);
    expect(w.observe(true, 0)).toBe(false);
    expect(w.observe(false, 5_000)).toBe(false);
    expect(w.observe(false, 10_000)).toBe(true);
    expect(w.observe(false, 15_000)).toBe(false);
    expect(w.observe(false, 20_000)).toBe(false);
  });

  it('one odd reading is not tampering', () => {
    const w = new ProxyWatch(0);
    w.observe(true, 0);
    expect(w.observe(false, 5_000)).toBe(false);
    expect(w.observe(true, 10_000)).toBe(false);
    expect(w.observe(false, 15_000)).toBe(false);
  });

  it('a new incident after the settings were put back is reported again', () => {
    const w = new ProxyWatch(0);
    w.observe(true, 0);
    w.observe(false, 5_000);
    expect(w.observe(false, 10_000)).toBe(true);
    w.observe(true, 15_000);
    w.observe(false, 20_000);
    expect(w.observe(false, 25_000)).toBe(true);
  });

  it('never right since start: reported after the start-up grace, once', () => {
    const w = new ProxyWatch(0, 60_000);
    for (let t = 0; t < 60_000; t += 5_000) expect(w.observe(false, t)).toBe(false);
    expect(w.observe(false, 60_000)).toBe(true);
    expect(w.observe(false, 65_000)).toBe(false);
  });

  it('reset starts the grace again (account switched back to the screen)', () => {
    const w = new ProxyWatch(0, 60_000);
    w.observe(true, 0);
    w.reset(100_000);
    expect(w.observe(false, 105_000)).toBe(false);
    expect(w.observe(false, 110_000)).toBe(false);
    expect(w.observe(false, 160_000)).toBe(true);
  });
});
