import {
  FULL_TIME,
  scheduleLabel,
  type Employee,
  type EmployeeListQuery,
  type EmployeePatchBody,
} from '@lk/shared';
import type { Prisma } from '../generated/prisma/client';
import { dateOnlyToDb, dbDateToString } from '../lib/clock';
import { badRequest, conflict, notFound } from '../lib/errors';
import type { Repos } from '../repositories';
import type { EmployeeRow } from '../repositories/user.repository';
import { signOutEverywhere } from './auth.service';
import type { ServiceContext } from './context';
import { toEmployee } from './mappers';
import { sameSchedule, scheduleColumns, scheduleOf } from './schedule';
import { closeOpenSession } from './session.service';
import { closeOpenBreak, expireOpenRequests } from './workday.service';

async function findEmployee(repos: Repos, id: string): Promise<EmployeeRow> {
  const user = await repos.users.findEmployeeRow(id);
  // The owner account is never managed through these endpoints.
  if (!user || user.role !== 'EMPLOYEE') throw notFound('Team member');
  return user;
}

/** The departments this employee is a sub-admin of (Phase 13). */
const managed = (row: EmployeeRow) => row.managedDepartments.map((m) => m.departmentId);

export async function listEmployees(
  ctx: ServiceContext,
  query: EmployeeListQuery,
): Promise<Employee[]> {
  const rows = await ctx.data.repos.users.list({ role: 'EMPLOYEE', ...query });
  return rows.map((row) => toEmployee(row, managed(row)));
}

export async function getEmployee(ctx: ServiceContext, id: string): Promise<Employee> {
  const row = await findEmployee(ctx.data.repos, id);
  return toEmployee(row, managed(row));
}

/**
 * Owner edits job role, device mode, work type, full / part time, idle interval and joining date. Changes are
 * audited. The work type (Phase 15) changes only while no session is open, so a session never
 * runs under two rules; becoming a field worker signs their desktop agents out.
 */
export async function updateEmployee(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
  patch: EmployeePatchBody,
): Promise<Employee> {
  const now = ctx.clock();
  if (patch.jobRoleId && !(await ctx.data.repos.jobRoles.findById(patch.jobRoleId))) {
    throw badRequest('Unknown job role', 'UNKNOWN_JOB_ROLE');
  }
  return ctx.data.transaction(async (repos) => {
    const before = await findEmployee(repos, id);
    const data: Prisma.UserUncheckedUpdateInput = {};
    const changes: Record<string, { from: string | number | null; to: string | number | null }> =
      {};

    if (patch.jobRoleId !== undefined && patch.jobRoleId !== before.jobRoleId) {
      data.jobRoleId = patch.jobRoleId;
      changes.jobRoleId = { from: before.jobRoleId, to: patch.jobRoleId };
    }
    if (patch.deviceMode !== undefined && patch.deviceMode !== before.deviceMode) {
      data.deviceMode = patch.deviceMode;
      changes.deviceMode = { from: before.deviceMode, to: patch.deviceMode };
    }
    let agentsSignedOut = 0;
    if (patch.workType !== undefined && patch.workType !== before.workType) {
      // Same lock as Start day, End day, check-in and "Working on": they re-read the work type
      // under it, so none of them in flight acts on the old one.
      await repos.sessions.lockUser(id);
      if (await repos.sessions.findOpen(id)) {
        throw conflict(
          'They are working now. Change the work type after they take a break or end the day.',
          'EMPLOYEE_WORKING',
        );
      }
      data.workType = patch.workType;
      changes.workType = { from: before.workType, to: patch.workType };
      // Field workers have no desktop agent.
      if (patch.workType === 'FIELD')
        agentsSignedOut = await repos.devices.revokeAllForUser(id, now);
      if (before.workType === 'FREELANCER') await repos.taskTime.closeOpenForUser(id, now);
    }
    // 2026-12-15: full time / part time. A freelancer has no day rules, so part time is refused
    // for one, and becoming a freelancer goes back to full time. Applies from the next check (the
    // break picker and the hours notices read it each time).
    const workTypeAfter = patch.workType ?? before.workType;
    const scheduleBefore = scheduleOf(before);
    let scheduleAfter = patch.schedule ?? scheduleBefore;
    if (workTypeAfter === 'FREELANCER') {
      if (patch.schedule?.employmentType === 'PART_TIME') {
        throw badRequest(
          'A freelancer is paid per task: full or part time does not apply.',
          'PART_TIME_FREELANCER',
        );
      }
      scheduleAfter = FULL_TIME;
    }
    if (!sameSchedule(scheduleBefore, scheduleAfter)) {
      Object.assign(data, scheduleColumns(scheduleAfter));
      changes.schedule = { from: scheduleLabel(scheduleBefore), to: scheduleLabel(scheduleAfter) };
    }
    if (patch.idleIntervalMin !== undefined && patch.idleIntervalMin !== before.idleIntervalMin) {
      data.idleIntervalMin = patch.idleIntervalMin;
      changes.idleIntervalMin = { from: before.idleIntervalMin, to: patch.idleIntervalMin };
    }
    const beforeJoining = dbDateToString(before.joiningDate);
    if (patch.joiningDate !== undefined && patch.joiningDate !== beforeJoining) {
      data.joiningDate = dateOnlyToDb(patch.joiningDate);
      changes.joiningDate = { from: beforeJoining, to: patch.joiningDate };
    }

    if (Object.keys(changes).length === 0) return toEmployee(before, managed(before));
    const updated = await repos.users.update(id, data);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'employee.updated',
      entity: 'user',
      entityId: id,
      meta: { changes, ...(agentsSignedOut > 0 ? { agentsSignedOut } : {}) },
      at: now,
    });
    return toEmployee(updated, managed(before));
  });
}

/**
 * "Remove employee" (offboarding; called Deactivate before Phase 13): blocks login, ends every
 * login (refresh tokens, desktop agent device tokens; access tokens are rejected because the
 * auth check reads the user status), closes the open work session, revokes open codes for this
 * employee, removes their sub-admin access (and the projects they ran, Phase 14) and deletes
 * the face template. Task and hours history is kept, and "Bring back" (reactivate) restores
 * the account.
 */
export async function deactivateEmployee(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<Employee> {
  const now = ctx.clock();
  const result = await ctx.data.transaction(async (repos) => {
    // A sub-admin grant of the same employee at the same moment waits (or this waits for it).
    await repos.users.lockRow(id);
    const before = await findEmployee(repos, id);
    if (before.status === 'DEACTIVATED') return toEmployee(before, managed(before));
    const updated = await repos.users.update(id, {
      status: 'DEACTIVATED',
      deactivatedAt: now,
      faceTemplate: null,
      faceModelVersion: null,
      faceEnrolledAt: null,
      profilePhotoAt: null,
    });
    const photoDeleted = await repos.profilePhotos.remove(id);
    await signOutEverywhere(repos, id, now);
    const closedSession = await closeOpenSession(repos, id, now, 'DEACTIVATED');
    // Phase 16: a running break ends and an open extra-break request expires.
    await closeOpenBreak(repos, id, now);
    const breakRequestsExpired = await expireOpenRequests(repos, { userId: id }, now);
    await repos.accessCodes.revokeOpenForUser(id);
    const subAdminAccessRemoved = await repos.departments.removeGrants(id);
    // Phase 14: the projects they ran go back to the owner.
    const projectsUnmanaged = await repos.projects.clearManagerOf(id);
    const pushSubscriptionsRemoved = await repos.pushSubscriptions.deleteAllForUser(id);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'employee.deactivated',
      entity: 'user',
      entityId: id,
      meta: {
        faceTemplateDeleted: before.faceTemplate !== null,
        profilePhotoDeleted: photoDeleted,
        workSessionClosed: closedSession !== null,
        breakRequestsExpired,
        subAdminAccessRemoved,
        projectsUnmanaged,
        pushSubscriptionsRemoved,
      },
      at: now,
    });
    return toEmployee(updated, []);
  });
  // After the commit: close their sockets and update the live board.
  ctx.bus.emit('user:signed-out', { userId: id });
  ctx.bus.emit('presence:changed', { userId: id });
  return result;
}

/** The employee can log in again; a FACE_RESCAN code is needed to enroll the face again. */
export async function reactivateEmployee(
  ctx: ServiceContext,
  ownerId: string,
  id: string,
): Promise<Employee> {
  const now = ctx.clock();
  return ctx.data.transaction(async (repos) => {
    await repos.users.lockRow(id);
    const before = await findEmployee(repos, id);
    if (before.status === 'ACTIVE') return toEmployee(before, managed(before));
    const updated = await repos.users.update(id, { status: 'ACTIVE', deactivatedAt: null });
    // Bring back never gives sub-admin access back (Remove took it; this is a safety net).
    await repos.departments.removeGrants(id);
    await repos.audit.record({
      actorUserId: ownerId,
      action: 'employee.reactivated',
      entity: 'user',
      entityId: id,
      at: now,
    });
    return toEmployee(updated, []);
  });
}
