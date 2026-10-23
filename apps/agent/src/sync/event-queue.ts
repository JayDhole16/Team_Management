import { IdleReasonSchema, type IdleEventBody } from '@lk/shared';
import { z } from 'zod';
import { QUEUE_MAX_AGE_MS } from './queue';

/** Failed checks are rare (one per absence); this only stops a broken loop filling the disk. */
export const EVENT_QUEUE_CAP = 100;

const ItemSchema = z.object({
  localId: z.string(),
  at: z.string(),
  reason: IdleReasonSchema,
  score: z.number().optional(),
  screenLocked: z.literal(true).optional(),
  /** Set once the server stored it. */
  alertId: z.string().nullable(),
  /** The employee dismissed "Are you there?". */
  ackAt: z.string().nullable(),
  ackSent: z.boolean(),
});
export type QueuedIdleEvent = z.infer<typeof ItemSchema>;

export interface EventQueueStore {
  load(): unknown;
  save(items: readonly QueuedIdleEvent[]): void;
}

export type EventWork =
  | { kind: 'send'; item: QueuedIdleEvent; body: IdleEventBody }
  | { kind: 'ack'; item: QueuedIdleEvent; alertId: string; at: string };

/**
 * Failed idle checks and the employee's "I'm here" answers, written to disk before they are
 * sent (.claude/rules/agent.md: survive server downtime). An event that is still waiting when
 * the employee answers carries the answer with it; otherwise the answer follows on its own.
 */
export class IdleEventQueue {
  private items: QueuedIdleEvent[];
  private seq = 0;

  constructor(
    private readonly store: EventQueueStore,
    private readonly now: () => Date,
    private readonly onSaveError: (err: unknown) => void = () => undefined,
  ) {
    const parsed = z.array(ItemSchema).safeParse(store.load());
    this.items = parsed.success ? parsed.data : [];
    this.prune();
  }

  get size(): number {
    return this.items.length;
  }

  add(event: {
    at: string;
    reason: QueuedIdleEvent['reason'];
    score?: number;
    screenLocked?: true;
  }): string {
    const localId = `${Date.parse(event.at)}-${this.seq++}`;
    this.items.push({ localId, ...event, alertId: null, ackAt: null, ackSent: false });
    this.prune();
    this.save();
    return localId;
  }

  ack(localId: string, at: string): void {
    const item = this.items.find((i) => i.localId === localId);
    if (!item || item.ackAt) return;
    item.ackAt = at;
    this.save();
  }

  /** The newest failed check the employee has not answered yet (to reopen the prompt). */
  unanswered(): QueuedIdleEvent | null {
    this.prune();
    return [...this.items].reverse().find((i) => i.ackAt === null) ?? null;
  }

  /** The next thing to send, oldest first, or null. */
  next(): EventWork | null {
    this.prune();
    for (const item of this.items) {
      if (item.alertId === null) {
        const body: IdleEventBody = {
          at: item.at,
          reason: item.reason,
          ...(item.score !== undefined ? { score: item.score } : {}),
          ...(item.screenLocked ? { screenLocked: true as const } : {}),
          ...(item.ackAt ? { employeeAckAt: item.ackAt } : {}),
        };
        return { kind: 'send', item, body };
      }
      if (item.ackAt && !item.ackSent) {
        return { kind: 'ack', item, alertId: item.alertId, at: item.ackAt };
      }
    }
    return null;
  }

  /** The server answered the send. `alertId` null: it ignored it (too old), drop it. */
  sent(localId: string, alertId: string | null, withAck: boolean): void {
    const item = this.items.find((i) => i.localId === localId);
    if (!item) return;
    if (alertId === null || withAck) this.remove(localId);
    else {
      item.alertId = alertId;
      this.save();
    }
  }

  acked(localId: string): void {
    this.remove(localId);
  }

  /** A request the server will never accept: drop it rather than block the queue. */
  drop(localId: string): void {
    this.remove(localId);
  }

  clear(): void {
    this.items = [];
    this.save();
  }

  private remove(localId: string): void {
    this.items = this.items.filter((i) => i.localId !== localId);
    this.save();
  }

  private prune(): void {
    const cutoff = this.now().getTime() - QUEUE_MAX_AGE_MS;
    this.items = this.items.filter((i) => Date.parse(i.at) >= cutoff).slice(-EVENT_QUEUE_CAP);
  }

  private save(): void {
    try {
      this.store.save(this.items);
    } catch (err) {
      this.onSaveError(err);
    }
  }
}
