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
        ? `${label} was opened with its own proxy settings, which is not allowed on this company MacBook. Save your work now, then open it the normal way.`
        : `${label} is not allowed on this company MacBook. Save your work now.`,
    closesAt: nowMs + seconds * 1000,
  };
}

export function siteNotice(host: string): BlockNotice {
  return {
    title: 'Website not allowed',
    body: `${host} is not allowed on this company MacBook. Ask the owner to add it if you need it for work.`,
    closesAt: null,
  };
}

/** How long a notice stays: until the app has closed, or a few seconds for a website. */
export function noticeMs(notice: BlockNotice, nowMs: number): number {
  return notice.closesAt === null ? 8_000 : Math.max(notice.closesAt - nowMs, 0) + 3_000;
}
