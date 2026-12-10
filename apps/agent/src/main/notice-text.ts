import type { CloseReason } from '../enforcement/app-guard';
import type { BlockNotice } from '../shared/ipc-contract';

/** The words of the restricted-mode notices. Pure, so they have unit tests. */
export function appNotice(
  label: string,
  seconds: number,
  nowMs: number,
  reason: CloseReason = 'not-listed',
): BlockNotice {
  return {
    title: `${label} will close`,
    body:
      reason === 'own-proxy'
        ? `${label} was opened with its own proxy settings, which is not allowed during work sessions. Save your work now, then open it the normal way.`
        : `${label} is not allowed during work sessions. Save your work now.`,
    closesAt: nowMs + seconds * 1000,
  };
}

export function siteNotice(host: string): BlockNotice {
  return {
    title: 'Website not allowed',
    body: `${host} is not allowed during work sessions. Ask the owner to add it if you need it for work.`,
    closesAt: null,
  };
}

/** Phase 16: a working-day notice, words from the shared package (plain text). */
export function workdayNotice(popup: { title: string; body: string }): BlockNotice {
  return { title: popup.title, body: popup.body, closesAt: null, holdMs: WORKDAY_NOTICE_MS };
}

export const WORKDAY_NOTICE_MS = 30_000;

/**
 * How long a notice stays: until the app has closed, a few seconds for a website, or longer for
 * a working-day notice (`holdMs`).
 */
export function noticeMs(notice: BlockNotice, nowMs: number): number {
  if (notice.holdMs !== undefined) return notice.holdMs;
  return notice.closesAt === null ? 8_000 : Math.max(notice.closesAt - nowMs, 0) + 3_000;
}
