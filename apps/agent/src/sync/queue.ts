import { HEARTBEAT_BATCH_MAX, HeartbeatSchema, type Heartbeat } from '@lk/shared';
import { z } from 'zod';

/** The server ignores heartbeats older than 12 h; a few minutes of margin for slow sends. */
export const QUEUE_MAX_AGE_MS = 12 * 60 * 60_000 - 5 * 60_000;
/** 12 h of heartbeats every 30 s. When full, the oldest are dropped first. */
export const QUEUE_CAP = 1440;

/** Where the queue lives between runs (a JSON file in the agent's data folder). */
export interface QueueStore {
  load(): unknown;
  save(beats: readonly Heartbeat[]): void;
}

const StoredSchema = z.array(HeartbeatSchema);

/**
 * Heartbeats waiting to be sent, oldest first. Every heartbeat goes through the queue and is
 * written to disk before it is sent, so nothing is lost when the server is down, the Wi-Fi is
 * off, or the agent quits or crashes. Removed only after the server accepted the batch.
 */
export class HeartbeatQueue {
  private beats: Heartbeat[];

  constructor(
    private readonly store: QueueStore,
    private readonly now: () => Date,
    /** A failed disk write (e.g. antivirus holding the file): the queue keeps working in memory. */
    private readonly onSaveError: (err: unknown) => void = () => undefined,
  ) {
    const parsed = StoredSchema.safeParse(store.load());
    this.beats = parsed.success ? parsed.data : [];
    this.prune();
  }

  get size(): number {
    return this.beats.length;
  }

  push(beat: Heartbeat): void {
    this.beats.push(beat);
    this.prune();
    this.save();
  }

  /** The oldest beats, at most one server batch. */
  peekBatch(max = HEARTBEAT_BATCH_MAX): Heartbeat[] {
    this.prune();
    return this.beats.slice(0, max);
  }

  /** After the server accepted a batch from `peekBatch`. */
  removeFirst(count: number): void {
    if (count <= 0) return;
    this.beats = this.beats.slice(count);
    this.save();
  }

  clear(): void {
    this.beats = [];
    this.save();
  }

  private save(): void {
    try {
      this.store.save(this.beats);
    } catch (err) {
      this.onSaveError(err);
    }
  }

  private prune(): void {
    const cutoff = this.now().getTime() - QUEUE_MAX_AGE_MS;
    const fresh = this.beats.filter((b) => new Date(b.at).getTime() >= cutoff);
    this.beats = fresh.length > QUEUE_CAP ? fresh.slice(fresh.length - QUEUE_CAP) : fresh;
  }
}

/** Keeps the queue in memory only (tests, or when the data folder is not writable). */
export function memoryQueueStore(initial: unknown = []): QueueStore & { saved: Heartbeat[] } {
  const store = {
    saved: [] as Heartbeat[],
    load: () => initial,
    save(beats: readonly Heartbeat[]) {
      store.saved = [...beats];
    },
  };
  return store;
}
