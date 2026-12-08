import { describe, expect, it } from 'vitest';
import { ALIVE_EVERY_MS, OwnProxy } from './own-proxy';
import { createFakeSystemProxy, ProxyRefusedError } from './system-proxy';

function setup(initial: unknown = undefined) {
  let now = new Date('2026-12-08T05:00:00.000Z');
  let state: unknown = initial;
  let saveFails = false;
  const system = createFakeSystemProxy('home');
  const own = new OwnProxy({
    system,
    store: {
      load: () => state,
      save: (s) => {
        if (saveFails) throw new Error('disk full');
        state = structuredClone(s);
      },
      remove: () => (state = undefined),
    },
    now: () => now,
  });
  return {
    own,
    system,
    state: () => state,
    failSaves: () => (saveFails = true),
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
  };
}

describe('OwnProxy', () => {
  it('saves the previous settings before changing anything, and removes them after', async () => {
    const t = setup();
    await t.own.turnOn(28100);
    expect(t.own.active).toBe(true);
    expect(t.system.current).toBe(28100);
    expect(t.state()).toEqual({
      version: 1,
      port: 28100,
      backup: { current: 'home' },
      setAt: '2026-12-08T05:00:00.000Z',
      lastAliveAt: '2026-12-08T05:00:00.000Z',
      closedReported: false,
    });
    await t.own.turnOn(28100); // already on: nothing new
    expect(t.system.calls).toEqual(['backup', 'set 28100']);
    await t.own.turnOff();
    expect(t.system.current).toBe('home');
    expect(t.state()).toBeUndefined();
    expect(t.own.active).toBe(false);
  });

  it('without a saved backup the settings are never changed', async () => {
    const t = setup();
    t.failSaves();
    await expect(t.own.turnOn(28100)).rejects.toThrow('could not be saved');
    expect(t.system.current).toBe('home');
    expect(t.own.active).toBe(false);
  });

  it('a refused change leaves the settings as they were', async () => {
    const t = setup();
    t.system.refuse = true;
    await expect(t.own.turnOn(28100)).rejects.toBeInstanceOf(ProxyRefusedError);
    expect(t.system.current).toBe('home');
    expect(t.own.active).toBe(false);
    expect(t.state()).toBeUndefined();
  });

  it('keeps lastAliveAt about a minute fresh', async () => {
    const t = setup();
    await t.own.turnOn(28100);
    t.advance(ALIVE_EVERY_MS - 1);
    await t.own.alive();
    expect(t.state()).toMatchObject({ lastAliveAt: '2026-12-08T05:00:00.000Z' });
    expect(t.system.calls).not.toContain('keepSafe');
    t.advance(1);
    await t.own.alive();
    expect(t.state()).toMatchObject({ lastAliveAt: '2026-12-08T05:01:00.000Z' });
    // The crash safety net is checked at the same time.
    expect(t.system.calls.filter((c) => c === 'keepSafe')).toHaveLength(1);
  });

  it('re-applying keeps the settings from before the session', async () => {
    const t = setup();
    await t.own.turnOn(28100);
    t.system.current = 'changed-by-hand';
    await t.own.reapply();
    expect(t.system.current).toBe(28100);
    await t.own.turnOff();
    expect(t.system.current).toBe('home');
  });

  it('recovers after a crash and says when the agent was last alive', async () => {
    const t = setup({
      version: 1,
      port: 28100,
      backup: { current: 'home' },
      setAt: '2026-12-08T03:00:00.000Z',
      lastAliveAt: '2026-12-08T04:10:00.000Z',
    });
    t.system.current = 28100;
    expect(await t.own.recover()).toEqual(new Date('2026-12-08T04:10:00.000Z'));
    expect(t.system.current).toBe('home');
    expect(t.state()).toBeUndefined();
    expect(await t.own.recover()).toBeNull();
  });

  it('a normal quit already reported: recovery puts the settings back quietly', async () => {
    const t = setup();
    await t.own.turnOn(28100);
    t.own.markClosedReported();
    const next = setup(t.state());
    next.system.current = 28100;
    expect(await next.own.recover()).toBeNull();
    expect(next.system.current).toBe('home');
  });

  it('a damaged file: the proxy is turned off if it still points at the filter', async () => {
    // { damaged: true } is what the agent's loader gives for a file cut short.
    for (const damaged of [{ version: 7 }, { damaged: true }]) {
      const t = setup(damaged);
      t.system.current = 28100;
      expect(await t.own.recover()).toBeInstanceOf(Date);
      expect(t.system.current).toBeNull();
      expect(t.state()).toBeUndefined();
    }
  });

  it('after a failed recovery a new session puts the old settings back first, then sets them', async () => {
    const t = setup({
      version: 1,
      port: 28100,
      backup: { current: 'home' },
      setAt: '2026-12-08T03:00:00.000Z',
      lastAliveAt: '2026-12-08T04:10:00.000Z',
    });
    t.system.current = 28100;
    t.system.fail = true;
    await t.own.recover();
    // The proxy may point at the filter, but nothing guards it in this run.
    expect(t.own.active).toBe(true);
    expect(t.own.applied).toBe(false);
    await t.own.alive();
    expect(t.system.calls).not.toContain('keepSafe');
    t.system.fail = false;
    await t.own.turnOn(28100);
    expect(t.own.applied).toBe(true);
    expect(t.system.armed).toEqual({ backup: { current: 'home' } });
    expect(t.state()).toMatchObject({ backup: { current: 'home' } });
  });

  it('recovery that fails keeps the file for the next try, reported once', async () => {
    const t = setup({
      version: 1,
      port: 28100,
      backup: { current: 'home' },
      setAt: '2026-12-08T03:00:00.000Z',
      lastAliveAt: '2026-12-08T04:10:00.000Z',
    });
    t.system.current = 28100;
    t.system.fail = true;
    expect(await t.own.recover()).toEqual(new Date('2026-12-08T04:10:00.000Z'));
    expect(t.own.active).toBe(true);
    expect(t.state()).toMatchObject({ closedReported: true });
    t.system.fail = false;
    await t.own.turnOff();
    expect(t.system.current).toBe('home');
    expect(t.state()).toBeUndefined();
  });

  it('nothing saved: nothing to recover', async () => {
    for (const empty of [undefined, null, []]) {
      const t = setup(empty);
      expect(await t.own.recover()).toBeNull();
      expect(t.system.calls).toEqual([]);
    }
  });
});
