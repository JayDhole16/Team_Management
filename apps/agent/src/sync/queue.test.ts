import { describe, expect, it } from 'vitest';
import { HeartbeatQueue, memoryQueueStore, QUEUE_CAP, QUEUE_MAX_AGE_MS } from './queue';

const T0 = Date.parse('2026-10-20T04:00:00.000Z');
const beat = (ms: number) => ({ at: new Date(ms).toISOString(), state: 'ACTIVE' as const });

describe('HeartbeatQueue', () => {
  it('writes every heartbeat to the store and removes it only after it was sent', () => {
    const store = memoryQueueStore();
    const q = new HeartbeatQueue(store, () => new Date(T0));
    q.push(beat(T0 - 60_000));
    q.push(beat(T0 - 30_000));
    expect(store.saved).toHaveLength(2);
    expect(q.peekBatch(1)).toEqual([beat(T0 - 60_000)]);
    expect(q.size).toBe(2); // peeking removes nothing
    q.removeFirst(1);
    expect(store.saved).toEqual([beat(T0 - 30_000)]);
  });

  it('survives a restart: loads what was saved, ignores a damaged file', () => {
    const saved = [beat(T0 - 90_000), beat(T0 - 60_000)];
    expect(new HeartbeatQueue(memoryQueueStore(saved), () => new Date(T0)).size).toBe(2);
    expect(new HeartbeatQueue(memoryQueueStore('{oops'), () => new Date(T0)).size).toBe(0);
    expect(
      new HeartbeatQueue(memoryQueueStore([{ at: 'x', state: 'NOPE' }]), () => new Date(T0)).size,
    ).toBe(0);
  });

  it('drops heartbeats the server would refuse as too old (12 h)', () => {
    let now = T0;
    const q = new HeartbeatQueue(memoryQueueStore(), () => new Date(now));
    q.push(beat(T0));
    now = T0 + QUEUE_MAX_AGE_MS + 1;
    expect(q.peekBatch()).toEqual([]);
    expect(q.size).toBe(0);
  });

  it('a failed disk write keeps the queue working in memory', () => {
    const errors: unknown[] = [];
    const store = {
      load: () => [],
      save: () => {
        throw Object.assign(new Error('locked'), { code: 'EPERM' });
      },
    };
    const q = new HeartbeatQueue(
      store,
      () => new Date(T0),
      (err) => errors.push(err),
    );
    q.push(beat(T0));
    expect(q.size).toBe(1);
    expect(errors).toHaveLength(1);
  });

  it('keeps the newest 1440 when full, and batches at most 1500', () => {
    const q = new HeartbeatQueue(memoryQueueStore(), () => new Date(T0));
    for (let i = QUEUE_CAP + 10; i > 0; i--) q.push(beat(T0 - i * 1000));
    expect(q.size).toBe(QUEUE_CAP);
    expect(q.peekBatch()[0]).toEqual(beat(T0 - QUEUE_CAP * 1000));
    expect(q.peekBatch(100)).toHaveLength(100);
  });
});
