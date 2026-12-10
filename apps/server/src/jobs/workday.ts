import type { FastifyBaseLogger } from 'fastify';
import { istDateString } from '../lib/clock';
import type { ServiceContext } from '../services/context';
import { istDayRange } from '../services/hours';
import { runWorkdayChecks, sweepShortDays } from '../services/workday.service';
import { previousDay, SHORT_DAY_SWEEP_AFTER_MIN } from '../services/workday-rules';

const CHECK_INTERVAL_MS = 30_000;
/** With WORKDAY_TEST_SCALE above 1 (development only) the rule times are short: check often. */
const SCALED_CHECK_INTERVAL_MS = 5_000;

/**
 * The IST day whose "day ended short" sweep is due now: yesterday, once it is 00:05 (decided
 * 2026-12-10), unless it already ran for that day. Null when nothing is due.
 */
export function shortDaySweepDue(now: Date, lastSweptDay: string | null): string | null {
  const today = istDateString(now);
  const minutesIntoDay = (now.getTime() - istDayRange(today).start.getTime()) / 60_000;
  if (minutesIntoDay < SHORT_DAY_SWEEP_AFTER_MIN) return null;
  const yesterday = previousDay(today);
  return lastSweptDay === yesterday ? null : yesterday;
}

/**
 * Phase 16 (every 30 s): break reminders and overrun alerts, "Your 8 hours are done", the 9 h
 * alert, and closing breaks and requests left from an earlier day. After 00:05 IST (also at
 * start-up): DAY_SHORT for yesterday's days that were never ended. Every notice and alert is
 * sent once (marks in the database), so a restart or a second run sends nothing twice.
 */
export function startWorkdayJob(ctx: ServiceContext, log: FastifyBaseLogger): () => void {
  let lastSweptDay: string | null = null;
  let running = false;
  if (ctx.env.WORKDAY_TEST_SCALE > 1) {
    // Loud on purpose: a leftover test scale shrinks every break and day rule.
    log.warn(
      { scale: ctx.env.WORKDAY_TEST_SCALE },
      'WORKDAY_TEST_SCALE is above 1: break and day rules run faster (testing only)',
    );
  }
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const result = await runWorkdayChecks(ctx);
      if (Object.values(result).some((n) => n > 0)) log.info(result, 'working-day checks');
      const due = shortDaySweepDue(ctx.clock(), lastSweptDay);
      if (due) {
        const raised = await sweepShortDays(ctx, due);
        lastSweptDay = due;
        if (raised > 0) log.info({ day: due, raised }, 'short days alerted');
      }
    } catch (err) {
      log.warn({ err }, 'working-day job failed; will retry');
    } finally {
      running = false;
    }
  };
  const interval = ctx.env.WORKDAY_TEST_SCALE > 1 ? SCALED_CHECK_INTERVAL_MS : CHECK_INTERVAL_MS;
  const timer = setInterval(() => void tick(), interval);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
