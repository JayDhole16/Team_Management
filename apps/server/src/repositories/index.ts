import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { createAccessCodeRepository } from './access-code.repository';
import { createAlertRepository } from './alert.repository';
import { createAuditRepository } from './audit.repository';
import { createBlockedAttemptRepository } from './blocked-attempt.repository';
import { createHolidayRepository, createPaidLeaveRepository } from './calendar.repository';
import { createChatRepository } from './chat.repository';
import { createClientRepository } from './client.repository';
import { createConsentRepository } from './consent.repository';
import { createDayEndRepository } from './day-end.repository';
import { createDepartmentRepository } from './department.repository';
import { createDeviceRepository } from './device.repository';
import { createFieldPointRepository } from './field-point.repository';
import { createJobRoleRepository } from './job-role.repository';
import { createProgressUpdateRepository } from './progress-update.repository';
import { createProfilePhotoRepository } from './profile-photo.repository';
import { createProjectRepository } from './project.repository';
import { createPushSubscriptionRepository } from './push-subscription.repository';
import { createHeartbeatRepository } from './heartbeat.repository';
import { createRefreshTokenRepository } from './refresh-token.repository';
import { createRestrictionRepository } from './restriction.repository';
import {
  createPayMonthRepository,
  createPaySlipRepository,
  createSalaryRepository,
} from './salary.repository';
import { createSearchRepository } from './search.repository';
import { createSessionGapRepository } from './session-gap.repository';
import { createTamperEventRepository } from './tamper-event.repository';
import { createTaskRepository } from './task.repository';
import { createTaskTimeRepository } from './task-time.repository';
import { createUserRepository } from './user.repository';
import { createWorkSessionRepository } from './work-session.repository';
import {
  createBreakRequestRepository,
  createDayMarkRepository,
  createWorkBreakRepository,
} from './workday.repository';

/** A Prisma client or the client of an open transaction. */
export type Db = PrismaClient | Prisma.TransactionClient;

export function createRepos(db: Db) {
  return {
    users: createUserRepository(db),
    jobRoles: createJobRoleRepository(db),
    departments: createDepartmentRepository(db),
    accessCodes: createAccessCodeRepository(db),
    refreshTokens: createRefreshTokenRepository(db),
    devices: createDeviceRepository(db),
    consent: createConsentRepository(db),
    audit: createAuditRepository(db),
    sessions: createWorkSessionRepository(db),
    dayEnds: createDayEndRepository(db),
    heartbeats: createHeartbeatRepository(db),
    sessionGaps: createSessionGapRepository(db),
    projects: createProjectRepository(db),
    tasks: createTaskRepository(db),
    updates: createProgressUpdateRepository(db),
    alerts: createAlertRepository(db),
    pushSubscriptions: createPushSubscriptionRepository(db),
    profilePhotos: createProfilePhotoRepository(db),
    restriction: createRestrictionRepository(db),
    blockedAttempts: createBlockedAttemptRepository(db),
    tamperEvents: createTamperEventRepository(db),
    fieldPoints: createFieldPointRepository(db),
    taskTime: createTaskTimeRepository(db),
    breaks: createWorkBreakRepository(db),
    breakRequests: createBreakRequestRepository(db),
    dayMarks: createDayMarkRepository(db),
    holidays: createHolidayRepository(db),
    paidLeaves: createPaidLeaveRepository(db),
    salaries: createSalaryRepository(db),
    payMonths: createPayMonthRepository(db),
    paySlips: createPaySlipRepository(db),
    chats: createChatRepository(db),
    clients: createClientRepository(db),
    search: createSearchRepository(db),
  };
}
export type Repos = ReturnType<typeof createRepos>;

/** What services get: repos for single statements, `transaction` for multi-table writes. */
export interface DataAccess {
  repos: Repos;
  transaction<T>(fn: (repos: Repos) => Promise<T>): Promise<T>;
}

export function createDataAccess(prisma: PrismaClient): DataAccess {
  return {
    repos: createRepos(prisma),
    transaction: (fn) => prisma.$transaction((tx) => fn(createRepos(tx))),
  };
}

/** Prisma unique-constraint violation (e.g. duplicate email). */
export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 'P2002'
  );
}
