import { workdayNoticeText, type WorkdayNotice, type WorkdayState } from '@lk/shared';

/**
 * Phase 16: which of today's working-day notices the agent still has to show (break time up,
 * 8 hours done, past 9 hours, the owner's answer to an extra break). Each one is shown once: the
 * keys already shown are kept in the agent's prefs for the day. A notice older than
 * NOTICE_FRESH_MS when the agent first hears of it (the agent was closed, or the computer slept)
 * is marked as shown without popping up; the website still lists it. Pure, so it has unit tests.
 */
export const NOTICE_FRESH_MS = 15 * 60_000;
/** Keys kept per day (a day has a handful; this only bounds a damaged prefs file). */
export const SHOWN_NOTICE_KEYS_MAX = 50;

export interface ShownNotices {
  date: string;
  keys: string[];
}

export interface NoticePopup {
  title: string;
  body: string;
}

export function pickNewNotices(
  workday: WorkdayState,
  shown: ShownNotices | null,
): { popups: NoticePopup[]; shown: ShownNotices } {
  const known = new Set(shown && shown.date === workday.date ? shown.keys : []);
  const nowMs = Date.parse(workday.serverTime);
  const fresh = (n: WorkdayNotice) => nowMs - Date.parse(n.at) <= NOTICE_FRESH_MS;
  const popups = workday.notices
    .filter((n) => !known.has(n.key) && fresh(n))
    .map((n) => workdayNoticeText(n));
  for (const n of workday.notices) known.add(n.key);
  return {
    popups,
    shown: { date: workday.date, keys: [...known].slice(-SHOWN_NOTICE_KEYS_MAX) },
  };
}

/** Nothing new to save: the same day and the same keys. */
export function sameShown(a: ShownNotices | null, b: ShownNotices): boolean {
  return (
    a !== null &&
    a.date === b.date &&
    a.keys.length === b.keys.length &&
    a.keys.every((k, i) => k === b.keys[i])
  );
}
