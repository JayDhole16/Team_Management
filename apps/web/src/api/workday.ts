import {
  AlertSchema,
  BreakRequestViewSchema,
  WorkdayStateSchema,
  type Alert,
  type BreakRequestView,
  type WorkdayState,
} from '@lk/shared';
import { apiDelete, apiGet, apiPost } from './client';

/** Phase 16: today's break time, choices, the open extra-break request and notices. */
export const fetchWorkday = (): Promise<WorkdayState> => apiGet('/me/workday', WorkdayStateSchema);

/** Breaks are over: ask the owner for an extra break of `minutes`. */
export const requestExtraBreak = (minutes: number): Promise<BreakRequestView> =>
  apiPost('/me/break-requests', BreakRequestViewSchema, { minutes });

export const cancelBreakRequest = (id: string): Promise<BreakRequestView> =>
  apiDelete(`/me/break-requests/${encodeURIComponent(id)}`, BreakRequestViewSchema);

/** Owner only. Returns the request's alert, now acknowledged. */
export const approveBreakRequest = (id: string): Promise<Alert> =>
  apiPost(`/break-requests/${encodeURIComponent(id)}/approve`, AlertSchema, {});

export const rejectBreakRequest = (id: string): Promise<Alert> =>
  apiPost(`/break-requests/${encodeURIComponent(id)}/reject`, AlertSchema, {});
