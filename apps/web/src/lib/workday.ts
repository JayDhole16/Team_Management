import {
  AWAY_BREAK_MIN,
  BREAK_CHOICE_MIN,
  BREAK_KIND_LABELS,
  breakLabel,
  formatMinutes,
  hoursWords,
  type BreakChoice,
  type BreakRequestView,
  type CurrentBreak,
  type WorkdayState,
} from '@lk/shared';
import { formatTime } from './time';

/**
 * Phase 16: texts and countdowns for the break picker on My Day. Pure, so they have unit tests;
 * the server decides every rule (choices, breaks over), the page only shows its answer.
 */

/** "Lunch break · 30 min". */
export const choiceLabel = (choice: BreakChoice): string =>
  `${BREAK_KIND_LABELS[choice]} · ${BREAK_CHOICE_MIN[choice]} min`;

/**
 * "45m of your 1 hour break left", "No break time left". Rounded down to whole minutes. The day's
 * break time is the employee's own (a part-timer's breaks add up to it); 1 hour when unknown.
 */
export function breakLeftText(breakLeftSec: number, breakAllowanceSec = 3600): string {
  const min = Math.floor(Math.max(0, breakLeftSec) / 60);
  const allowance = Math.max(1, Math.round(breakAllowanceSec / 60));
  return min > 0
    ? `${formatMinutes(min)} of your ${hoursWords(allowance)} break left`
    : 'No break time left';
}

/** Why there are no day rules today, or null when they apply. */
export function rulesOffText(state: WorkdayState): string | null {
  if (state.rulesOn) return null;
  switch (state.offReason) {
    case 'HOLIDAY':
      return state.holidayName
        ? `Today is a holiday (${state.holidayName}). Break times and day alerts are off.`
        : 'Today is a holiday. Break times and day alerts are off.';
    case 'PAID_LEAVE':
      return 'Today is your paid leave. Break times and day alerts are off.';
    case 'SUNDAY':
      return 'Sunday: break times and day alerts are off.';
    case 'FREELANCER':
    case null:
      return null;
  }
}

export interface BreakStatus {
  /** "Lunch break · back by 13:30", "Away (signed out) · back by 13:30", or "Break". */
  title: string;
  /** Seconds until the planned end (0 once it has passed); null for a plain break. */
  leftSec: number | null;
  /** Whole minutes past the planned end (0 before it). */
  overMin: number;
}

/** The running break, at the server's current time. */
export function breakStatus(current: CurrentBreak, serverNowMs: number): BreakStatus {
  const label = breakLabel(current.kind, current.awayReason);
  if (!current.plannedEndAt) return { title: label, leftSec: null, overMin: 0 };
  const endMs = Date.parse(current.plannedEndAt);
  const diff = endMs - serverNowMs;
  return {
    title: `${label} · back by ${formatTime(current.plannedEndAt)}`,
    leftSec: Math.max(0, Math.ceil(diff / 1000)),
    overMin: diff < 0 ? Math.floor(-diff / 60_000) : 0,
  };
}

/** What the picker shows; the server's `choices` and `breaksOver` decide it. */
export type BreakPickerView =
  | { kind: 'choices'; choices: BreakChoice[] }
  | { kind: 'approved'; request: BreakRequestView }
  | { kind: 'waiting'; request: BreakRequestView }
  | { kind: 'over' };

export function breakPickerView(state: WorkdayState): BreakPickerView {
  if (state.request?.status === 'APPROVED') return { kind: 'approved', request: state.request };
  if (state.request?.status === 'PENDING') return { kind: 'waiting', request: state.request };
  if (!state.breaksOver && state.choices.length > 0) {
    return { kind: 'choices', choices: state.choices };
  }
  return { kind: 'over' };
}

/** The minutes field of the extra-break request: a whole number from 5 to 60, else an error. */
export function parseExtraMinutes(
  text: string,
  min: number,
  max: number,
): { ok: true; minutes: number } | { ok: false; message: string } {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return { ok: false, message: 'Type the minutes as a number.' };
  const minutes = Number(trimmed);
  if (minutes < min || minutes > max) {
    return { ok: false, message: `Ask for ${min} to ${max} minutes.` };
  }
  return { ok: true, minutes };
}

/** Owner, Holidays: "Diwali added. Paid leave on that day was removed for 2 employees." */
export function holidayAddedText(name: string, paidLeaveRemoved: number): string {
  if (paidLeaveRemoved === 0) return `${name} added.`;
  const who = paidLeaveRemoved === 1 ? '1 team member' : `${paidLeaveRemoved} team members`;
  return `${name} added. Paid leave on that day was removed for ${who}.`;
}

/**
 * Log out while working (decided 2026-12-11): the time away is a break, which the server starts.
 * `workday` null (not loaded, or no day rules) or no running session: the plain warning.
 */
export function logoutWarning(workday: WorkdayState | null, working: boolean): string {
  if (!working || !workday?.rulesOn) return 'Logging out ends your work session. Log out now?';
  if (workday.request?.status === 'APPROVED') {
    return `Logging out stops your work and starts your approved extra break (${workday.request.minutes} min). Log out now?`;
  }
  if (!workday.breaksOver && workday.choices.length > 0) {
    const counts = workday.choices.includes('TEA')
      ? `It counts as a Tea break (${AWAY_BREAK_MIN} min).`
      : `It counts as a ${AWAY_BREAK_MIN}-min break.`;
    return `Logging out stops your work and starts a break. ${counts} Log out now?`;
  }
  return (
    'Your breaks for today are over. Logging out now starts a break without the owner’s ' +
    'approval, and the owner is told. To ask for an extra break or end your day, press Cancel ' +
    'and use My Day. Log out anyway?'
  );
}
