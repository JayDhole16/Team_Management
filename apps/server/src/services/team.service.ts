import type {
  AckAllBody,
  AckAllResult,
  Alert,
  AlertListQuery,
  AlertPage,
  LiveList,
  OpenAlertCount,
  TeamMember,
  TeamMemberListQuery,
} from '@lk/shared';
import { notFound } from '../lib/errors';
import type { TeamMemberRow } from '../repositories/user.repository';
import {
  ackAlert,
  ackAllAlerts,
  listAlerts,
  openAlertCount,
  teamAlertScope,
} from './alert.service';
import type { ServiceContext } from './context';
import { listLive } from './live.service';

/**
 * Phase 13: what a sub-admin sees of their departments (the auth plugin passes in the
 * departments, read from the database on every request). Employees, live status, alerts and
 * hours (reports) only; never device mode, face data, photos or contact numbers. Anything
 * outside their departments answers 404, like something that does not exist.
 */

function toTeamMember(row: TeamMemberRow): TeamMember {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    jobRoleId: row.jobRoleId,
    jobRole: row.jobRole?.label ?? null,
    departmentId: row.jobRole?.departmentId ?? null,
    department: row.jobRole?.department?.name ?? null,
  };
}

export async function listTeamMembers(
  ctx: ServiceContext,
  departmentIds: string[],
  query: TeamMemberListQuery,
): Promise<TeamMember[]> {
  if (query.departmentId && !departmentIds.includes(query.departmentId)) {
    throw notFound('Department');
  }
  const rows = await ctx.data.repos.users.listTeamMembers(departmentIds, query.departmentId);
  return rows.map(toTeamMember);
}

export async function getTeamMember(
  ctx: ServiceContext,
  departmentIds: string[],
  id: string,
): Promise<TeamMember> {
  const row = await ctx.data.repos.users.findTeamMember(departmentIds, id);
  if (!row) throw notFound('Team member');
  return toTeamMember(row);
}

export async function teamLive(ctx: ServiceContext, departmentIds: string[]): Promise<LiveList> {
  return listLive(ctx, await ctx.data.repos.users.teamMemberIds(departmentIds));
}

/**
 * What a sub-admin sees of an alert: no face-match score (face data stays with the owner)
 * and no device id.
 */
function forTeam(alert: Alert): Alert {
  return { ...alert, score: null, deviceId: null, breakRequest: null };
}

/** Alerts of their departments' employees, never their own (see `teamAlertScope`). */
export async function teamAlerts(
  ctx: ServiceContext,
  viewerId: string,
  departmentIds: string[],
  query: AlertListQuery,
): Promise<AlertPage> {
  const page = await listAlerts(ctx, query, teamAlertScope(departmentIds, viewerId));
  return { ...page, items: page.items.map(forTeam) };
}

export function teamOpenAlertCount(
  ctx: ServiceContext,
  viewerId: string,
  departmentIds: string[],
): Promise<OpenAlertCount> {
  return openAlertCount(ctx, teamAlertScope(departmentIds, viewerId));
}

/** Audited; the owner sees who acknowledged it. Their own alerts answer 404. */
export async function ackTeamAlert(
  ctx: ServiceContext,
  viewerId: string,
  departmentIds: string[],
  id: string,
): Promise<Alert> {
  return forTeam(await ackAlert(ctx, viewerId, id, teamAlertScope(departmentIds, viewerId)));
}

export function ackAllTeamAlerts(
  ctx: ServiceContext,
  viewerId: string,
  departmentIds: string[],
  body: AckAllBody,
): Promise<AckAllResult> {
  return ackAllAlerts(ctx, viewerId, body, teamAlertScope(departmentIds, viewerId));
}
