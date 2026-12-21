import {
  FACE_MODEL_VERSION,
  type Alert,
  type CodeListItem,
  type CodeStatus,
  type Employee,
  type Me,
  type MyTask,
  type MyUpdate,
  type Project,
  type Task,
  type TaskStatusCounts,
  type Update,
  type WorkSession,
} from '@lk/shared';
import type { AccessCode, User, WorkSession as WorkSessionRow } from '../generated/prisma/client';
import { dbDateToString } from '../lib/clock';
import type { AlertRow } from '../repositories/alert.repository';
import type { ProgressUpdateRow } from '../repositories/progress-update.repository';
import type { ProjectRow } from '../repositories/project.repository';
import type { TaskRow } from '../repositories/task.repository';
import { scheduleOf } from './schedule';
import { mayEditSentTask, mayReadOriginal, type TaskViewer } from './viewer';

// Explicit field lists: password hashes, code hashes and face templates can never leak
// into a response by accident.

export function toMe(user: User): Me {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    jobRoleId: user.jobRoleId,
    deviceMode: user.deviceMode,
    workType: user.workType,
    idleIntervalMin: user.idleIntervalMin,
    faceEnrolled: user.faceTemplate !== null,
  };
}

/** `managedDepartmentIds`: the departments the employee is a sub-admin of (Phase 13). */
export function toEmployee(user: User, managedDepartmentIds: readonly string[]): Employee {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    emergencyContactName: user.emergencyContactName,
    emergencyContactPhone: user.emergencyContactPhone,
    joiningDate: dbDateToString(user.joiningDate),
    status: user.status,
    jobRoleId: user.jobRoleId,
    deviceMode: user.deviceMode,
    workType: user.workType,
    schedule: scheduleOf(user),
    idleIntervalMin: user.idleIntervalMin,
    faceEnrolled: user.faceTemplate !== null,
    faceModelVersion: user.faceModelVersion,
    faceEnrolledAt: user.faceEnrolledAt?.toISOString() ?? null,
    faceModelCurrent: user.faceModelVersion === FACE_MODEL_VERSION,
    hasProfilePhoto: user.profilePhotoAt !== null,
    createdAt: user.createdAt.toISOString(),
    deactivatedAt: user.deactivatedAt?.toISOString() ?? null,
    managedDepartmentIds: [...managedDepartmentIds],
  };
}

/** The status as of `now`, even if the expiry job has not run yet. */
export function effectiveCodeStatus(code: AccessCode, now: Date): CodeStatus {
  if (code.status === 'ACTIVE' && code.expiresAt <= now) return 'EXPIRED';
  if (code.status === 'CLAIMED' && code.claimExpiresAt && code.claimExpiresAt <= now) {
    return 'EXPIRED';
  }
  return code.status;
}

export function toCodeListItem(code: AccessCode, now: Date): CodeListItem {
  return {
    id: code.id,
    purpose: code.purpose,
    status: effectiveCodeStatus(code, now),
    deviceMode: code.deviceMode,
    workType: code.workType,
    // Owner-only list. Only invites carry these; null on reset and re-scan codes.
    schedule: code.purpose === 'INVITE' ? scheduleOf(code) : null,
    monthlySalary: code.monthlySalary,
    kmRatePaise: code.kmRatePaise,
    presetJobRoleId: code.presetJobRoleId,
    note: code.note,
    targetUserId: code.targetUserId,
    registeredUserId: code.registeredUserId,
    expiresAt: code.expiresAt.toISOString(),
    claimExpiresAt: code.claimExpiresAt?.toISOString() ?? null,
    createdAt: code.createdAt.toISOString(),
  };
}

export function toWorkSession(session: WorkSessionRow): WorkSession {
  return {
    id: session.id,
    startedAt: session.startedAt.toISOString(),
    endedAt: session.endedAt?.toISOString() ?? null,
    endReason: session.endReason,
    lastHeartbeatAt: session.lastHeartbeatAt?.toISOString() ?? null,
    countedFrom: session.countedFrom?.toISOString() ?? null,
  };
}

/**
 * The employee's view: no owner wording, no assignee details. `trackedMs`: the counted time with
 * the task picked under "Working on" (services/task-time.service.ts). The price is shown only
 * when the assignee (the reader of this view) is a freelancer (Phase 15).
 */
export function toMyTask(task: TaskRow, trackedMs: number): MyTask {
  return {
    id: task.id,
    title: task.title,
    descriptionTechnical: task.descriptionTechnical,
    jobRoleId: task.jobRoleId,
    priority: task.priority,
    status: task.status,
    source: task.source,
    blockedReason: task.blockedReason,
    assignedAt: task.assignedAt?.toISOString() ?? null,
    completedAt: task.completedAt?.toISOString() ?? null,
    updatedAt: task.updatedAt.toISOString(),
    project: task.project
      ? {
          id: task.project.id,
          title: task.project.title,
          summaryTechnical: task.project.summaryTechnical,
        }
      : null,
    createdBy: { name: task.createdBy.name, owner: task.createdBy.role === 'OWNER' },
    price: task.assignee?.workType === 'FREELANCER' ? task.price : null,
    trackedMs,
  };
}

/**
 * The owner's (or, Phase 14, a sub-admin's) view. The sender's own words only for them. The
 * price only for the owner: a sub-admin never sees it (Phase 15).
 */
export function toTask(task: TaskRow, viewer: TaskViewer, trackedMs: number): Task {
  return {
    ...toMyTask(task, trackedMs),
    price: viewer.kind === 'owner' ? task.price : null,
    projectId: task.projectId,
    descriptionOriginal: mayReadOriginal(viewer, task.createdById)
      ? task.descriptionOriginal
      : null,
    assigneeId: task.assigneeId,
    assigneeName: task.assignee?.name ?? null,
    createdAt: task.createdAt.toISOString(),
    canEdit: task.status !== 'COMPLETED' && mayEditSentTask(viewer, task.events.length > 0),
  };
}

export function emptyTaskCounts(): TaskStatusCounts {
  return { UNASSIGNED: 0, PENDING: 0, IN_PROGRESS: 0, BLOCKED: 0, COMPLETED: 0 };
}

export function toProject(
  project: ProjectRow,
  counts: TaskStatusCounts,
  viewer: TaskViewer,
): Project {
  return {
    id: project.id,
    title: project.title,
    briefOriginal: mayReadOriginal(viewer, project.createdById) ? project.briefOriginal : null,
    summaryTechnical: project.summaryTechnical,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
    counts,
    managerId: project.managerId,
    managerName: project.manager?.name ?? null,
  };
}

/** The employee's own update. A task that was moved to someone else is not named any more. */
export function toMyUpdate(update: ProgressUpdateRow): MyUpdate {
  const ownTask = update.task && update.task.assigneeId === update.employeeId ? update.task : null;
  return {
    id: update.id,
    task: ownTask ? { id: ownTask.id, title: ownTask.title } : null,
    textTechnical: update.textTechnical,
    textPlain: update.textPlain,
    blockers: update.blockers,
    createdAt: update.createdAt.toISOString(),
    readByOwnerAt: update.readByOwnerAt?.toISOString() ?? null,
  };
}

export function toUpdate(update: ProgressUpdateRow): Update {
  return {
    ...toMyUpdate(update),
    employeeId: update.employeeId,
    employeeName: update.employee.name,
    task: update.task
      ? { id: update.task.id, title: update.task.title, status: update.task.status }
      : null,
  };
}

export function toAlert(alert: AlertRow): Alert {
  return {
    id: alert.id,
    kind: alert.kind,
    employeeId: alert.userId,
    employeeName: alert.user?.name ?? null,
    departmentId: alert.user?.jobRole?.departmentId ?? null,
    idleReason: alert.idleReason,
    score: alert.score,
    securityKind: alert.securityKind,
    tamperKind: alert.tamperKind,
    deviceId: alert.deviceId,
    workdayKind: alert.workdayKind,
    workdayMinutes: alert.workdayMinutes,
    workdayTargetMinutes: alert.workdayTargetMinutes,
    breakRequest: alert.breakRequest
      ? {
          id: alert.breakRequest.id,
          minutes: alert.breakRequest.minutes,
          status: alert.breakRequest.status,
          decidedAt: alert.breakRequest.decidedAt?.toISOString() ?? null,
          decidedByName: alert.breakRequest.decidedBy?.name ?? null,
        }
      : null,
    message: alert.message,
    at: alert.at.toISOString(),
    receivedAt: alert.receivedAt.toISOString(),
    notified: alert.notified,
    employeeAckAt: alert.employeeAckAt?.toISOString() ?? null,
    ownerAckAt: alert.ownerAckAt?.toISOString() ?? null,
    ackByName: alert.ownerAckBy?.name ?? null,
  };
}
