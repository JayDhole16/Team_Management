import { describe, expect, it } from 'vitest';
import { IdleEventQueue, type QueuedIdleEvent } from './event-queue';

const t0 = Date.parse('2026-10-23T10:00:00Z');

function setup(initial: unknown = []) {
  let saved: readonly QueuedIdleEvent[] = [];
  let now = t0;
  const q = new IdleEventQueue(
    { load: () => initial, save: (items) => (saved = items) },
    () => new Date(now),
  );
  return {
    q,
    saved: () => saved,
    advance: (ms: number) => (now += ms),
  };
}

const at = (ms = 0) => new Date(t0 + ms).toISOString();

describe('IdleEventQueue', () => {
  it('sends an event, then its acknowledgement', () => {
    const { q, saved } = setup();
    const id = q.add({ at: at(), reason: 'NO_FACE', score: 0.9 });
    expect(saved()).toHaveLength(1);
    const send = q.next();
    expect(send).toMatchObject({ kind: 'send', body: { at: at(), reason: 'NO_FACE', score: 0.9 } });
    q.sent(id, 'alert-1', false);
    expect(q.next()).toBeNull();
    q.ack(id, at(5000));
    expect(q.next()).toMatchObject({ kind: 'ack', alertId: 'alert-1', at: at(5000) });
    q.acked(id);
    expect(q.size).toBe(0);
  });

  it('an answer given while still offline travels with the event', () => {
    const { q } = setup();
    const id = q.add({ at: at(), reason: 'NO_ACTIVITY', screenLocked: true });
    q.ack(id, at(1000));
    const send = q.next();
    expect(send).toMatchObject({
      kind: 'send',
      body: { reason: 'NO_ACTIVITY', screenLocked: true, employeeAckAt: at(1000) },
    });
    q.sent(id, 'alert-2', true);
    expect(q.size).toBe(0);
  });

  it('drops an event the server ignored (too old) and anything older than 12 h', () => {
    const { q, advance } = setup();
    const a = q.add({ at: at(), reason: 'NO_FACE' });
    q.sent(a, null, false);
    expect(q.size).toBe(0);
    q.add({ at: at(), reason: 'NO_FACE' });
    advance(13 * 60 * 60_000);
    expect(q.next()).toBeNull();
  });

  it('survives a restart and ignores a damaged file', () => {
    const first = setup();
    first.q.add({ at: at(), reason: 'FACE_MISMATCH', score: 1.1 });
    const again = setup(JSON.parse(JSON.stringify(first.saved())));
    expect(again.q.next()).toMatchObject({ kind: 'send', body: { reason: 'FACE_MISMATCH' } });
    expect(setup({ nonsense: true }).q.size).toBe(0);
  });

  it('a second answer keeps the first time', () => {
    const { q } = setup();
    const id = q.add({ at: at(), reason: 'NO_FACE' });
    q.ack(id, at(1000));
    q.ack(id, at(9000));
    expect(q.next()).toMatchObject({ body: { employeeAckAt: at(1000) } });
  });
});
