import { AWAY_BREAK_MIN, type WorkdayState } from '@lk/shared';
import { breakOffer } from './break-text';

/**
 * Quit or Sign out while working (decided with the user 2026-12-11): the time away is a break.
 * Pure, so the words and the timers have unit tests; the main process shows the question.
 *
 * - `plain`: no day rules (freelancer, Sunday, holiday, paid leave, an older server).
 * - `away`: Continue starts the break (a Tea while one is left, else 15 min; an approved extra
 *   break if there is one), then the agent quits or signs out. With no answer the break starts on
 *   its own after `autoBreakMs`; the question says nothing about that and stays open.
 * - `breaksOver`: ask the owner for an extra break, or End day. With no answer the owner is told
 *   and the break starts after `autoBreakMs` (the server does both on the AWAY stop).
 */
export type LeaveAction = 'quit' | 'signOut';

export type LeaveQuestion =
  | { kind: 'none' }
  | { kind: 'plain'; title: string; message: string; detail: string }
  | { kind: 'away'; title: string; message: string; detail: string; autoBreakMs: number }
  | {
      kind: 'breaksOver';
      title: string;
      message: string;
      detail: string;
      /** False while a request already waits for the owner. */
      canAsk: boolean;
      endDayLabel: string;
      autoBreakMs: number;
    };

export const ASK_AWAY_BREAK_LABEL = `Ask for a ${AWAY_BREAK_MIN}-min break`;

export function leaveQuestion(input: {
  action: LeaveAction;
  /** A work session is running on this computer. */
  working: boolean;
  workday: WorkdayState | null;
}): LeaveQuestion {
  const { action, working, workday } = input;
  if (!working) return { kind: 'none' };
  const quit = action === 'quit';
  const title = quit ? 'Quit Leaders Key Agent?' : 'Sign out?';
  const doing = quit ? 'Quitting' : 'Signing out';
  const offer = breakOffer(workday);
  if (offer.kind === 'plain' || !workday) {
    return {
      kind: 'plain',
      title,
      message: `${doing} stops time tracking.`,
      detail: 'Use "Stop session (break)" for a break instead.',
    };
  }
  if (offer.kind === 'over' || offer.kind === 'waiting') {
    return {
      kind: 'breaksOver',
      title: 'Your breaks for today are over',
      message: 'Your breaks for today are over',
      detail:
        offer.kind === 'waiting'
          ? `You asked the owner for an extra break (${offer.minutes} min). Wait for their answer, or end your day.`
          : `To leave now, ask the owner for a ${AWAY_BREAK_MIN}-min break, or end your day.`,
      canAsk: offer.kind === 'over',
      endDayLabel: quit ? 'End day and quit' : 'End day and sign out',
      autoBreakMs: workday.quitBreaksOverAnswerSec * 1000,
    };
  }
  const counts =
    offer.kind === 'approved'
      ? `It starts your approved extra break (${offer.minutes} min).`
      : offer.choices.includes('TEA')
        ? `It counts as a Tea break (${AWAY_BREAK_MIN} min).`
        : `It counts as a ${AWAY_BREAK_MIN}-min break.`;
  return {
    kind: 'away',
    title,
    message: `${doing} stops your work and starts a break.`,
    detail: counts,
    autoBreakMs: workday.quitAnswerSec * 1000,
  };
}
