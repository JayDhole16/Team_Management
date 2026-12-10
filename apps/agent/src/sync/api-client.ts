import {
  AGENT_VERSION_HEADER,
  AgentConfigSchema,
  AgentFaceTemplateSchema,
  AgentLoginResponseSchema,
  ApiErrorSchema,
  BreakRequestViewSchema,
  DayInfoSchema,
  HeartbeatResultSchema,
  IdleEventResultSchema,
  RestrictionReportResultSchema,
  WorkingOnSchema,
  WorkSessionSchema,
  type AgentConfig,
  type AgentFaceTemplate,
  type AgentLoginBody,
  type AgentLoginResponse,
  type BreakRequestView,
  type DayInfo,
  type Heartbeat,
  type HeartbeatResult,
  type IdleEventBody,
  type IdleEventResult,
  type RestrictionReportInput,
  type RestrictionReportResult,
  type StopSessionBody,
  type WorkingOn,
  type WorkSession,
} from '@lk/shared';
import { z } from 'zod';

/**
 * - offline: no answer, or a temporary server problem (network down, server stopped or starting,
 *   timeout, 5xx, 408, 429). Try again later; queued heartbeats are kept.
 * - unauthorized: the device token no longer works (signed out, deactivated, password reset).
 * - outdated: the server refuses this agent version.
 * - rejected: the server answered with an error for this request (wrong password, bad input).
 */
export type AgentErrorKind = 'offline' | 'unauthorized' | 'outdated' | 'rejected';

export class AgentApiError extends Error {
  constructor(
    readonly kind: AgentErrorKind,
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'AgentApiError';
  }
}

export interface AgentApi {
  login(body: AgentLoginBody): Promise<AgentLoginResponse>;
  config(): Promise<AgentConfig>;
  heartbeat(beats: Heartbeat[]): Promise<HeartbeatResult>;
  startSession(): Promise<WorkSession>;
  /** Phase 16: with the break picked; no body is a plain stop. */
  stopSession(body?: StopSessionBody): Promise<WorkSession | null>;
  /** Phase 16: breaks are over; ask the owner for an extra break. */
  requestExtraBreak(minutes: number): Promise<BreakRequestView>;
  cancelBreakRequest(id: string): Promise<BreakRequestView>;
  endDay(): Promise<DayInfo>;
  logout(): Promise<void>;
  /** The employee's own face template, for matching on this computer. */
  faceTemplate(): Promise<AgentFaceTemplate>;
  idleEvent(body: IdleEventBody): Promise<IdleEventResult>;
  ackIdleEvent(alertId: string, at: string): Promise<void>;
  /** Restricted mode: status, tamper events and blocked attempts (names only). */
  restrictionReport(body: RestrictionReportInput): Promise<RestrictionReportResult>;
  /** Freelancers (Phase 15): the task the time goes to, and the ones they may pick. */
  getWorkingOn(): Promise<WorkingOn>;
  setWorkingOn(taskId: string | null): Promise<WorkingOn>;
}

interface Options {
  baseUrl: string;
  agentVersion: string;
  /** The saved device token, or null before sign-in. */
  token: () => string | null;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const OFFLINE_MESSAGE = "Can't reach the server. Check your internet connection.";
const BUSY_MESSAGE = 'The server is not ready. Try again in a moment.';

/** Worth retrying later (never drop queued heartbeats for these). */
const isTemporary = (status: number) => status >= 500 || status === 408 || status === 429;

export function createAgentApi(options: Options): AgentApi {
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20_000;

  async function request<S extends z.ZodType>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    schema: S,
    body?: unknown,
    auth = true,
  ): Promise<z.infer<S>> {
    const headers: Record<string, string> = { [AGENT_VERSION_HEADER]: options.agentVersion };
    const token = options.token();
    if (auth && token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';

    let res: Response;
    try {
      res = await doFetch(`${options.baseUrl}/api/v1${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        // The server address is fixed; never follow a redirect somewhere else with the token.
        redirect: 'error',
      });
    } catch {
      throw new AgentApiError('offline', OFFLINE_MESSAGE);
    }

    let json: unknown;
    try {
      json = await res.json();
    } catch {
      json = undefined;
    }
    if (!res.ok) {
      const parsed = ApiErrorSchema.safeParse(json);
      const code = parsed.success ? parsed.data.error.code : null;
      const message = parsed.success ? parsed.data.error.message : `Server error (${res.status})`;
      if (isTemporary(res.status)) {
        throw new AgentApiError('offline', BUSY_MESSAGE, res.status, code);
      }
      if (res.status === 401 && auth) {
        throw new AgentApiError('unauthorized', message, res.status, code);
      }
      if (res.status === 426) throw new AgentApiError('outdated', message, res.status, code);
      throw new AgentApiError('rejected', message, res.status, code);
    }
    const envelope = z.object({ data: schema }).safeParse(json);
    if (!envelope.success) {
      throw new AgentApiError('rejected', 'The server sent an unexpected answer.', res.status);
    }
    return (envelope.data as { data: z.infer<S> }).data;
  }

  return {
    login: (body) => request('POST', '/agent/login', AgentLoginResponseSchema, body, false),
    config: () => request('GET', '/agent/config', AgentConfigSchema),
    heartbeat: (beats) =>
      request('POST', '/agent/heartbeat', HeartbeatResultSchema, { heartbeats: beats }),
    startSession: () => request('POST', '/sessions/start', WorkSessionSchema),
    stopSession: (body) => request('POST', '/sessions/stop', WorkSessionSchema.nullable(), body),
    requestExtraBreak: (minutes) =>
      request('POST', '/me/break-requests', BreakRequestViewSchema, { minutes }),
    cancelBreakRequest: (id) =>
      request('DELETE', `/me/break-requests/${encodeURIComponent(id)}`, BreakRequestViewSchema),
    endDay: () => request('POST', '/sessions/end-day', DayInfoSchema),
    logout: async () => {
      await request('POST', '/agent/logout', z.object({ ok: z.literal(true) }));
    },
    faceTemplate: () => request('GET', '/agent/face-template', AgentFaceTemplateSchema),
    idleEvent: (body) => request('POST', '/agent/idle-event', IdleEventResultSchema, body),
    ackIdleEvent: async (alertId, at) => {
      await request(
        'POST',
        `/agent/idle-events/${encodeURIComponent(alertId)}/ack`,
        z.object({ ok: z.literal(true) }),
        { at },
      );
    },
    restrictionReport: (body) =>
      request('POST', '/agent/restriction-report', RestrictionReportResultSchema, body),
    getWorkingOn: () => request('GET', '/me/working-on', WorkingOnSchema),
    setWorkingOn: (taskId) => request('PUT', '/me/working-on', WorkingOnSchema, { taskId }),
  };
}
