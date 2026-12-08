import {
  RestrictionReportBodySchema,
  type RestrictionReportInput,
  type RestrictionStatus,
} from '@lk/shared';
import { describe, expect, it } from 'vitest';
import { cleanLabel, OUTBOX_TAMPER_CAP, RestrictionOutbox, STATUS_REFRESH_MS } from './outbox';

const STATUS: RestrictionStatus = {
  platform: 'macos',
  companySetup: true,
  userListed: true,
  dryRun: false,
  state: 'ENFORCING',
  proxyOk: true,
};

function setup(start = '2026-12-08T05:00:00.000Z') {
  let now = new Date(start);
  let saved: unknown = undefined;
  const store = { load: () => saved, save: (d: unknown) => (saved = structuredClone(d)) };
  const box = new RestrictionOutbox(store, () => now);
  return {
    box,
    store,
    advance: (ms: number) => (now = new Date(now.getTime() + ms)),
    reload: () => new RestrictionOutbox(store, () => now),
  };
}

describe('RestrictionOutbox', () => {
  it('sends status the first time, then only when something changed or it is stale', () => {
    const { box, advance } = setup();
    const first = box.pending(STATUS);
    expect(first).toEqual({ status: STATUS, tamper: [], attempts: [] });
    box.sent(first as RestrictionReportInput);
    expect(box.pending(STATUS)).toBeNull();
    expect(box.pending({ ...STATUS, proxyOk: false })).not.toBeNull();
    advance(STATUS_REFRESH_MS);
    expect(box.pending(STATUS)).not.toBeNull();
  });

  it('keeps running totals per day and kind; a resend is never counted twice', () => {
    const { box, advance } = setup();
    box.countAttempt({ kind: 'DOMAIN', value: 'youtube.com', blocked: true });
    advance(1000);
    box.countAttempt({ kind: 'DOMAIN', value: 'youtube.com', blocked: true });
    box.countAttempt({ kind: 'DOMAIN', value: 'youtube.com', blocked: false });
    const report = box.pending(STATUS) as RestrictionReportInput;
    expect(report.attempts).toEqual([
      expect.objectContaining({ value: 'youtube.com', blocked: true, count: 2, day: '2026-12-08' }),
      expect.objectContaining({ value: 'youtube.com', blocked: false, count: 1 }),
    ]);
    expect(RestrictionReportBodySchema.safeParse(report).success).toBe(true);
    box.sent(report);
    expect(box.pending(STATUS)).toBeNull();
    // One more today: the total (3) goes, not the difference.
    box.countAttempt({ kind: 'DOMAIN', value: 'youtube.com', blocked: true });
    expect((box.pending(STATUS) as RestrictionReportInput).attempts).toEqual([
      expect.objectContaining({ count: 3 }),
    ]);
  });

  it('a new Asia/Kolkata day starts a new counter', () => {
    // 18:29 UTC = 23:59 IST.
    const { box, advance } = setup('2026-12-08T18:29:00.000Z');
    box.countAttempt({ kind: 'APP', value: 'com.spotify.client', label: 'Spotify', blocked: true });
    advance(2 * 60_000);
    box.countAttempt({ kind: 'APP', value: 'com.spotify.client', label: 'Spotify', blocked: true });
    const days = (box.pending(STATUS) as RestrictionReportInput).attempts?.map((a) => a.day);
    expect(days).toEqual(['2026-12-08', '2026-12-09']);
  });

  it('tamper events go once, with their local id, and survive a restart until sent', () => {
    const { box, reload } = setup();
    box.addTamper('PROXY_CHANGED');
    box.addTamper('APP_NOT_CLOSED', 'Spotify');
    const again = reload();
    const report = again.pending(STATUS) as RestrictionReportInput;
    expect(report.tamper).toEqual([
      expect.objectContaining({ kind: 'PROXY_CHANGED' }),
      expect.objectContaining({ kind: 'APP_NOT_CLOSED', detail: 'Spotify' }),
    ]);
    expect(RestrictionReportBodySchema.safeParse(report).success).toBe(true);
    again.sent(report);
    expect(again.tamperCount).toBe(0);
  });

  it('drops tamper events older than the server accepts, and caps the list', () => {
    const { box, advance } = setup();
    box.addTamper('PROXY_CHANGED');
    advance(12 * 60 * 60_000);
    expect(box.tamperCount).toBe(1);
    box.addTamper('PROXY_CHANGED');
    expect(box.tamperCount).toBe(1);
    for (let i = 0; i < OUTBOX_TAMPER_CAP + 10; i += 1) box.addTamper('PROXY_PORT_TAKEN');
    expect(box.tamperCount).toBe(OUTBOX_TAMPER_CAP);
    // At most 20 per report.
    expect((box.pending(STATUS) as RestrictionReportInput).tamper).toHaveLength(20);
  });

  it('a fully sent counter of an earlier day is dropped', () => {
    const { box, advance } = setup();
    box.countAttempt({ kind: 'DOMAIN', value: 'a.example', blocked: true });
    box.sent(box.pending(STATUS) as RestrictionReportInput);
    advance(24 * 3_600_000);
    box.countAttempt({ kind: 'DOMAIN', value: 'b.example', blocked: true });
    const report = box.pending(STATUS) as RestrictionReportInput;
    expect(report.attempts?.map((a) => a.value)).toEqual(['b.example']);
  });

  it('a damaged file counts as empty', () => {
    const store = { load: () => ({ nonsense: true }), save: () => undefined };
    const box = new RestrictionOutbox(store, () => new Date());
    expect(box.tamperCount).toBe(0);
  });

  it('sign-out drops the counts but keeps tamper events for the next sign-in', () => {
    const store = { load: () => undefined, save: () => undefined };
    const box = new RestrictionOutbox(store, () => new Date('2026-12-08T10:00:00Z'));
    box.addTamper('SETUP_REMOVED');
    box.countAttempt({ kind: 'DOMAIN', value: 'a.example', blocked: false });
    box.clearAttempts();
    const report = box.pending(STATUS) as RestrictionReportInput;
    expect(report.tamper?.map((t) => t.kind)).toEqual(['SETUP_REMOVED']);
    expect(report.attempts ?? []).toEqual([]);
  });

  it('labels lose invisible characters and are cut to length', () => {
    expect(cleanLabel('Spo‮tify\u0000  App', 100)).toBe('Spotify App');
    expect(cleanLabel('​', 100)).toBeUndefined();
    expect(cleanLabel('x'.repeat(300), 100)).toHaveLength(100);
  });

  it('Windows programs carry their publisher; other kinds never do (Phase 10b)', () => {
    const { box } = setup();
    box.countAttempt({ kind: 'WIN_APP', value: 'spotify.exe', label: 'Spotify', blocked: true });
    box.countAttempt({
      kind: 'WIN_APP',
      value: 'spotify.exe',
      label: 'Spotify',
      publisher: 'Spotify AB',
      blocked: true,
    });
    box.countAttempt({ kind: 'DOMAIN', value: 'youtube.com', publisher: 'x', blocked: true });
    const report = box.pending(STATUS) as RestrictionReportInput;
    expect(report.attempts).toEqual([
      expect.objectContaining({
        kind: 'WIN_APP',
        value: 'spotify.exe',
        publisher: 'Spotify AB',
        count: 2,
      }),
      expect.not.objectContaining({ publisher: expect.anything() }),
    ]);
    expect(RestrictionReportBodySchema.safeParse(report).success).toBe(true);
  });

  it('a tamper event can be dated back, but stays inside the window it is kept for', () => {
    const { box } = setup();
    box.addTamper('AGENT_CLOSED', 'x', new Date('2026-12-08T04:30:00.000Z'));
    box.addTamper('AGENT_CLOSED', 'y', new Date('2026-12-01T00:00:00.000Z')); // a week ago
    box.addTamper('AGENT_CLOSED', 'z', new Date('2026-12-09T00:00:00.000Z')); // in the future
    const report = box.pending(STATUS) as RestrictionReportInput;
    expect(report.tamper?.map((t) => t.at)).toEqual([
      '2026-12-08T04:30:00.000Z',
      '2026-12-07T17:35:00.000Z', // 12 h - 5 min queue window, plus a 30 min margin
      '2026-12-08T05:00:00.000Z',
    ]);
    expect(RestrictionReportBodySchema.safeParse(report).success).toBe(true);
  });
});
