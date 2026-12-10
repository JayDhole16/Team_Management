import {
  BREAK_CHOICE_MIN,
  BREAK_KIND_LABELS,
  breakLabel,
  formatMinutes,
  type BreakChoice,
  type CurrentBreak,
  type WorkdayState,
} from '@lk/shared';

/**
 * Phase 16: the break picker's words for the tray and the window (the website uses the same
 * shared labels). Pure, so they have unit tests. The server decides every rule.
 */

/** "18:42" in India time. */
export function formatIstTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

/** "Lunch break (30 min)". */
export const choiceLabel = (choice: BreakChoice): string =>
  `${BREAK_KIND_LABELS[choice]} (${BREAK_CHOICE_MIN[choice]} min)`;

/**
 * "Lunch break · back by 13:30", "Tea break (agent closed) · back by 13:30", or "Break" for a
 * plain one.
 */
export function breakLine(current: CurrentBreak): string {
  const label = breakLabel(current.kind, current.awayReason);
  return current.plannedEndAt ? `${label} · back by ${formatIstTime(current.plannedEndAt)}` : label;
}

/** "45m of break time left today", "No break time left today". */
export function breakLeftLine(breakLeftSec: number): string {
  const min = Math.floor(Math.max(0, breakLeftSec) / 60);
  return min > 0 ? `${formatMinutes(min)} of break time left today` : 'No break time left today';
}

/**
 * What Break offers now. `plain`: no day rules (freelancer, Sunday, holiday, paid leave, or a
 * server older than Phase 16): the plain Stop.
 */
export type BreakOffer =
  | { kind: 'plain' }
  | { kind: 'choices'; choices: BreakChoice[] }
  | { kind: 'approved'; minutes: number }
  | { kind: 'waiting'; minutes: number }
  | { kind: 'over' };

export function breakOffer(workday: WorkdayState | null): BreakOffer {
  if (!workday?.rulesOn) return { kind: 'plain' };
  const request = workday.request;
  if (request?.status === 'APPROVED') return { kind: 'approved', minutes: request.minutes };
  if (request?.status === 'PENDING') return { kind: 'waiting', minutes: request.minutes };
  if (!workday.breaksOver && workday.choices.length > 0) {
    return { kind: 'choices', choices: workday.choices };
  }
  return { kind: 'over' };
}

/** The message shown when Break is pressed and the day's breaks are used. */
export const BREAKS_OVER_TEXT =
  'Your breaks for today are over. If you want an extra break, ask the owner: you can take it only after they approve it. Or end your day.';
