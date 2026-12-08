import { randomUUID } from 'node:crypto';
import {
  AgentTamperKindSchema,
  AllowlistKindSchema,
  istDate,
  RESTRICTION_REPORT_MAX_ATTEMPTS,
  RESTRICTION_REPORT_MAX_TAMPER,
  stripUnsafeChars,
  type AgentTamperKind,
  type AllowlistKind,
  type BlockedAttemptItem,
  type RestrictionReportInput,
  type RestrictionStatus,
  type TamperEventItem,
} from '@lk/shared';
import { z } from 'zod';
import { QUEUE_MAX_AGE_MS } from '../sync/queue';

/** A broken loop must not fill the disk. */
export const OUTBOX_TAMPER_CAP = 100;
export const OUTBOX_ATTEMPT_CAP = 500;
/** Counters of earlier days that were fully sent are kept this long, then dropped. */
const ATTEMPT_KEEP_DAYS = 7;
/** Status alone (nothing else new) is re-sent this often, so the owner sees it is current. */
export const STATUS_REFRESH_MS = 15 * 60_000;
/** An event dated back is kept this far inside the age window, so it is sent before pruning. */
const TAMPER_AT_MARGIN_MS = 30 * 60_000;

const TamperSchema = z.object({
  localId: z.string(),
  kind: AgentTamperKindSchema,
  at: z.string(),
  detail: z.string().optional(),
});

const AttemptSchema = z.object({
  day: z.string(),
  kind: AllowlistKindSchema,
  value: z.string(),
  label: z.string().optional(),
  /** WIN_APP: who signed the program (the latest one seen). */
  publisher: z.string().optional(),
  blocked: z.boolean(),
  count: z.number().int(),
  firstAt: z.string(),
  lastAt: z.string(),
  /** The highest count the server has confirmed. */
  sent: z.number().int(),
});
type Attempt = z.infer<typeof AttemptSchema>;

const DataSchema = z.object({
  tamper: z.array(TamperSchema),
  attempts: z.array(AttemptSchema),
  lastStatus: z.string().nullable(),
  lastSentAt: z.number().nullable(),
});
type Data = z.infer<typeof DataSchema>;

export interface OutboxStore {
  load(): unknown;
  save(data: Data): void;
}

const EMPTY: Data = { tamper: [], attempts: [], lastStatus: null, lastSentAt: null };

/** App names come from the app itself: drop invisible and control characters, keep it short. */
export function cleanLabel(text: string, max: number): string | undefined {
  const cleaned = stripUnsafeChars(text).replace(/\s+/g, ' ').trim().slice(0, max).trim();
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * What restricted mode reports to the owner, kept on disk until the server confirms it
 * (agent rule: survive server downtime). Blocked attempts are running totals per Asia/Kolkata
 * day, so a report that is sent twice is never counted twice (the server keeps the larger
 * number). Only names are kept: never page contents or window titles.
 */
export class RestrictionOutbox {
  private data: Data;

  constructor(
    private readonly store: OutboxStore,
    private readonly now: () => Date,
    private readonly onSaveError: (err: unknown) => void = () => undefined,
  ) {
    const parsed = DataSchema.safeParse(store.load());
    this.data = parsed.success ? parsed.data : { ...EMPTY };
    this.prune();
  }

  get tamperCount(): number {
    return this.data.tamper.length;
  }

  /**
   * `at`: when it happened, if earlier than now (an agent that was closed unexpectedly is found
   * at the next start). Kept inside the outbox's age window, or it would be dropped unsent.
   */
  addTamper(kind: AgentTamperKind, detail?: string, at?: Date): void {
    const clean = detail === undefined ? undefined : cleanLabel(detail, 200);
    const now = this.now().getTime();
    const earliest = now - QUEUE_MAX_AGE_MS + TAMPER_AT_MARGIN_MS;
    const when = at === undefined ? now : Math.min(now, Math.max(earliest, at.getTime()));
    this.data.tamper.push({
      localId: randomUUID(),
      kind,
      at: new Date(when).toISOString(),
      ...(clean ? { detail: clean } : {}),
    });
    this.prune();
    this.save();
  }

  countAttempt(a: {
    kind: AllowlistKind;
    value: string;
    label?: string;
    publisher?: string;
    blocked: boolean;
  }): void {
    const now = this.now();
    const at = now.toISOString();
    const day = istDate(now);
    const found = this.data.attempts.find(
      (x) => x.day === day && x.kind === a.kind && x.value === a.value && x.blocked === a.blocked,
    );
    const publisher =
      a.kind === 'WIN_APP' && a.publisher !== undefined ? cleanLabel(a.publisher, 200) : undefined;
    if (found) {
      found.count = Math.min(found.count + 1, 1_000_000);
      found.lastAt = at;
      if (publisher) found.publisher = publisher;
    } else {
      const label = a.label === undefined ? undefined : cleanLabel(a.label, 100);
      this.data.attempts.push({
        day,
        kind: a.kind,
        value: a.value,
        ...(label ? { label } : {}),
        ...(publisher ? { publisher } : {}),
        blocked: a.blocked,
        count: 1,
        firstAt: at,
        lastAt: at,
        sent: 0,
      });
    }
    this.prune();
    this.save();
  }

  /** The report to send now, or null when there is nothing new and the status is recent. */
  pending(status: RestrictionStatus): RestrictionReportInput | null {
    this.prune();
    const tamper: TamperEventItem[] = this.data.tamper
      .slice(0, RESTRICTION_REPORT_MAX_TAMPER)
      .map((t) => ({
        localId: t.localId,
        kind: t.kind,
        at: t.at,
        ...(t.detail ? { detail: t.detail } : {}),
      }));
    const attempts: BlockedAttemptItem[] = this.data.attempts
      .filter((a) => a.count > a.sent)
      .sort((a, b) => a.lastAt.localeCompare(b.lastAt))
      .slice(0, RESTRICTION_REPORT_MAX_ATTEMPTS)
      .map((a): BlockedAttemptItem => ({
        day: a.day,
        kind: a.kind,
        value: a.value,
        ...(a.label ? { label: a.label } : {}),
        ...(a.publisher ? { publisher: a.publisher } : {}),
        blocked: a.blocked,
        count: a.count,
        firstAt: a.firstAt,
        lastAt: a.lastAt,
      }));
    const statusText = JSON.stringify(status);
    const stale =
      this.data.lastSentAt === null ||
      this.now().getTime() - this.data.lastSentAt >= STATUS_REFRESH_MS;
    if (
      tamper.length === 0 &&
      attempts.length === 0 &&
      statusText === this.data.lastStatus &&
      !stale
    ) {
      return null;
    }
    return { status, tamper, attempts };
  }

  /** The server stored this report (or refused it for good: then it is dropped too). */
  sent(report: RestrictionReportInput): void {
    const ids = new Set((report.tamper ?? []).map((t) => t.localId));
    this.data.tamper = this.data.tamper.filter((t) => !ids.has(t.localId));
    for (const r of report.attempts ?? []) {
      const a = this.data.attempts.find(
        (x) =>
          x.day === r.day && x.kind === r.kind && x.value === r.value && x.blocked === r.blocked,
      );
      if (a) a.sent = Math.max(a.sent, r.count);
    }
    this.data.lastStatus = JSON.stringify(report.status);
    this.data.lastSentAt = this.now().getTime();
    this.prune();
    this.save();
  }

  /** Sign-out: the counts belong to the employee who signed out. Tamper events are about this
   *  computer and stay for the next sign-in (signing out must not wipe them). */
  clearAttempts(): void {
    this.data = { ...this.data, attempts: [], lastStatus: null, lastSentAt: null };
    this.save();
  }

  private prune(): void {
    const now = this.now();
    const cutoff = now.getTime() - QUEUE_MAX_AGE_MS;
    this.data.tamper = this.data.tamper
      .filter((t) => Date.parse(t.at) >= cutoff)
      .slice(-OUTBOX_TAMPER_CAP);
    const today = istDate(now);
    const oldestDay = istDate(new Date(now.getTime() - ATTEMPT_KEEP_DAYS * 24 * 3_600_000));
    let attempts: Attempt[] = this.data.attempts.filter(
      (a) => a.day >= oldestDay && (a.day === today || a.count > a.sent),
    );
    if (attempts.length > OUTBOX_ATTEMPT_CAP) {
      // Oldest first out.
      attempts = attempts
        .sort((a, b) => a.lastAt.localeCompare(b.lastAt))
        .slice(-OUTBOX_ATTEMPT_CAP);
    }
    this.data.attempts = attempts;
  }

  private save(): void {
    try {
      this.store.save(this.data);
    } catch (err) {
      this.onSaveError(err);
    }
  }
}
