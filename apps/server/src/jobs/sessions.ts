import type { FastifyBaseLogger } from 'fastify';
import type { ServiceContext } from '../services/context';
import { pruneAlerts } from '../services/alert.service';
import { pruneFieldPoints } from '../services/field.service';
import { pruneRestrictionLogs } from '../services/restriction.service';
import { autoCloseSessions, pruneHeartbeats } from '../services/session.service';

const AUTOCLOSE_INTERVAL_MS = 30_000;
const PRUNE_INTERVAL_MS = 60 * 60_000;

/**
 * Closes silent sessions (every 30 s); hourly deletes heartbeats older than 90 days,
 * acknowledged alerts older than 6 months, blocked attempts older than 90 days, tamper
 * events older than 6 months and field workers' location points older than 13 months.
 * Returns a function that stops the job.
 */
export function startSessionJobs(ctx: ServiceContext, log: FastifyBaseLogger): () => void {
  const autoClose = async () => {
    try {
      const { autoClosed, maxDuration } = await autoCloseSessions(ctx);
      if (autoClosed + maxDuration > 0) log.info({ autoClosed, maxDuration }, 'sessions closed');
    } catch (err) {
      log.warn({ err }, 'session auto-close job failed; will retry');
    }
  };
  const prune = async () => {
    try {
      const count = await pruneHeartbeats(ctx);
      if (count > 0) log.info({ count }, 'old heartbeats deleted');
      const alerts = await pruneAlerts(ctx);
      if (alerts > 0) log.info({ count: alerts }, 'old acknowledged alerts deleted');
      const restriction = await pruneRestrictionLogs(ctx);
      if (restriction.attempts + restriction.tamper > 0) {
        log.info(restriction, 'old blocked attempts and tamper events deleted');
      }
      const fieldPoints = await pruneFieldPoints(ctx);
      if (fieldPoints > 0) log.info({ count: fieldPoints }, 'old field location points deleted');
    } catch (err) {
      log.warn({ err }, 'heartbeat prune job failed; will retry');
    }
  };
  const timers = [
    setInterval(() => void autoClose(), AUTOCLOSE_INTERVAL_MS),
    setInterval(() => void prune(), PRUNE_INTERVAL_MS),
  ];
  for (const timer of timers) timer.unref();
  void autoClose();
  void prune();
  return () => {
    for (const timer of timers) clearInterval(timer);
  };
}
