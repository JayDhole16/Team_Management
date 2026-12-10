import type { FastifyBaseLogger } from 'fastify';
import type { ServiceContext } from '../services/context';
import { runSalarySchedule } from '../services/salary.service';

const CHECK_INTERVAL_MS = 60_000;

/**
 * Phase 17 (every minute, and at start-up): last month's salary slips and statements are made as
 * drafts from 00:00 IST on the 10th and published from 00:00 IST on the 12th, each step once.
 * Counts only in the log, never amounts.
 */
export function startSalaryJob(ctx: ServiceContext, log: FastifyBaseLogger): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { month, created, published, failed } = await runSalarySchedule(ctx);
      if (created > 0 || published > 0) log.info({ month, created, published }, 'salary slips');
      if (failed.length > 0) {
        // User ids only; the next run tries them again.
        log.warn({ month, userIds: failed }, 'salary job: some slips could not be made');
      }
    } catch (err) {
      // Prisma errors can echo query arguments (salary amounts): name and code only.
      const e = err as { name?: string; code?: string };
      log.warn({ errName: e.name, code: e.code }, 'salary job failed; will retry');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), CHECK_INTERVAL_MS);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
