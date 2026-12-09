import {
  AckAllResultSchema,
  AlertPageSchema,
  AlertSchema,
  LiveListSchema,
  OpenAlertCountSchema,
  TeamAccessSchema,
  TeamMemberSchema,
  type AckAllResult,
  type Alert,
  type AlertPage,
  type LiveList,
  type OpenAlertCount,
  type TeamAccess,
  type TeamMember,
  type TeamMemberListQuery,
} from '@lk/shared';
import { z } from 'zod';
import type { AlertFilter } from './alerts';
import { apiGet, apiPatch, apiPost } from './client';
import { toQuery } from './query';

/**
 * Phase 13: a sub-admin's view of their departments. The server checks the departments on
 * every request; these pages only show what it returns.
 */

/** Any employee: the departments they are a sub-admin of (empty for most employees). */
export const fetchTeamAccess = (): Promise<TeamAccess> => apiGet('/me/team', TeamAccessSchema);

export const listTeamMembers = (query: TeamMemberListQuery = {}): Promise<TeamMember[]> =>
  apiGet(`/team/members${toQuery(query)}`, z.array(TeamMemberSchema));

export const getTeamMember = (id: string): Promise<TeamMember> =>
  apiGet(`/team/members/${encodeURIComponent(id)}`, TeamMemberSchema);

export const fetchTeamLive = (): Promise<LiveList> => apiGet('/team/live', LiveListSchema);

export const listTeamAlerts = (filter: AlertFilter, cursor?: string): Promise<AlertPage> =>
  apiGet(
    `/team/alerts${toQuery({
      status: filter.openOnly ? 'open' : 'all',
      employeeId: filter.employeeId,
      kind: filter.kind,
      limit: filter.limit?.toString(),
      cursor,
    })}`,
    AlertPageSchema,
  );

export const fetchTeamOpenAlertCount = (): Promise<OpenAlertCount> =>
  apiGet('/team/alerts/open-count', OpenAlertCountSchema);

export const ackTeamAlert = (id: string): Promise<Alert> =>
  apiPatch(`/team/alerts/${encodeURIComponent(id)}/ack`, AlertSchema, {});

export const ackAllTeamAlerts = (upTo: string): Promise<AckAllResult> =>
  apiPost('/team/alerts/ack-all', AckAllResultSchema, { upTo });
