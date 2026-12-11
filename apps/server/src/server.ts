import { buildApp } from './app';
import { loadEnv } from './config/env';
import { loggerOptions } from './config/logger';
import { startExpireCodesJob } from './jobs/expire-codes';
import { startLlmWarmJob } from './jobs/llm-warm';
import { startLiveStatusJob } from './jobs/live-status';
import { startSessionJobs } from './jobs/sessions';
import { startWorkdayJob } from './jobs/workday';
import { startSalaryJob } from './jobs/salary';
import { createDataAccess } from './repositories';
import { createHealthRepository } from './repositories/health.repository';
import { createPrismaClient } from './repositories/prisma';

const env = loadEnv();
const prisma = createPrismaClient(env.DATABASE_URL);

const app = buildApp(
  { healthRepo: createHealthRepository(prisma), data: createDataAccess(prisma), env },
  { logger: loggerOptions(env.LOG_LEVEL) },
);

const bus = app.serviceContext.bus;
// Socket.IO (realtime/socket.ts) delivers these; they are also logged (ids only, no secrets).
bus.on('employee:registered', (e) => app.log.info({ userId: e.userId }, 'employee registered'));
// Kind only: the message can name an employee or an address.
bus.on('security:alert', (e) => app.log.warn({ kind: e.kind }, 'security alert'));
// Ids only: task text is never logged.
bus.on('task:assigned', (e) =>
  app.log.info({ taskId: e.taskId, assigneeId: e.assigneeId }, 'task assigned'),
);
bus.on('task:status-changed', (e) =>
  app.log.info({ taskId: e.taskId, from: e.from, to: e.to }, 'task status changed'),
);
bus.on('update:sent', (e) =>
  app.log.info({ updateId: e.updateId, employeeId: e.employeeId }, 'progress update sent'),
);

const stopExpireJob = startExpireCodesJob(app.serviceContext, app.log);
const stopSessionJobs = startSessionJobs(app.serviceContext, app.log);
const stopLiveStatusJob = startLiveStatusJob(app);
const stopWorkdayJob = startWorkdayJob(app.serviceContext, app.log);
const stopSalaryJob = startSalaryJob(app.serviceContext, app.log);
const stopLlmWarmJob = startLlmWarmJob(app.serviceContext.llm, app.log);

async function shutdown(signal: string) {
  app.log.info(`${signal} received, shutting down`);
  stopExpireJob();
  stopSessionJobs();
  stopLiveStatusJob();
  stopWorkdayJob();
  stopSalaryJob();
  stopLlmWarmJob();
  await app.close();
  // Let alert and push writes that are still running finish before the database goes.
  await app.serviceContext.background.drain();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: env.HOST, port: env.PORT });
} catch (err) {
  app.log.error(err);
  await prisma.$disconnect();
  process.exit(1);
}
