import {
  BreakRequestBodySchema,
  IdSchema,
  StopSessionBodySchema,
  type DayInfo,
  type IdleReason,
  type RestrictionScope,
  type RestrictionState,
  type WorkdayState,
  type WorkingOn,
  type WorkType,
} from '@lk/shared';
import { z } from 'zod';

export { IPC } from './ipc-channels';

/**
 * The only channels between the agent's window (renderer) and the main process (see
 * ipc-channels.ts). The preload script exposes exactly these as `window.agent`; the main
 * process checks every payload with the schemas below. Nothing else from Node or Electron
 * reaches the page.
 */
export const AcceptConsentInputSchema = z.object({ version: z.string().min(1).max(40) }).strict();
export type AcceptConsentInput = z.infer<typeof AcceptConsentInputSchema>;

/** Light checks only; the server applies the real rules and returns a readable error. */
export const LoginInputSchema = z
  .object({
    email: z.string().trim().min(3).max(254),
    password: z.string().min(1).max(128),
  })
  .strict();
export type LoginInput = z.infer<typeof LoginInputSchema>;

/** A freelancer's "Working on" pick (Phase 15): one of their tasks, or null for none. */
export const SetWorkingOnInputSchema = z.object({ taskId: IdSchema.nullable() }).strict();
export type SetWorkingOnInput = z.infer<typeof SetWorkingOnInputSchema>;

/**
 * Phase 16: Stop with the break picked (Lunch, Tea, or the extra break the owner approved).
 * No payload: a plain stop (freelancers, and days without break rules).
 */
export const StopSessionInputSchema = StopSessionBodySchema.optional();
export type StopSessionInput = z.infer<typeof StopSessionInputSchema>;

/** Phase 16: the minutes the employee asks the owner for (5 to 60). */
export const RequestExtraBreakInputSchema = BreakRequestBodySchema;
export type RequestExtraBreakInput = z.infer<typeof RequestExtraBreakInputSchema>;

/** Channels that take no payload. */
export const NoInputSchema = z.undefined();

export type AgentScreen = 'consent' | 'login' | 'home' | 'signed-out' | 'outdated';
export type Connection = 'unknown' | 'online' | 'offline';

/** Everything the window and the tray show. Sent whole on every change (it is small). */
export interface AgentViewState {
  screen: AgentScreen;
  agentVersion: string;
  /** The server address, shown so the employee can tell IT where the agent points. */
  serverUrl: string;
  connection: Connection;
  employeeName: string | null;
  /**
   * The open work session, or null (on break / not started). `countedFrom`: when its time
   * started counting (null until this agent's first heartbeat reaches the server; decided
   * 2026-12-08 that time counts only while the agent runs).
   */
  session: { startedAt: string; countedFrom: string | null } | null;
  /** Start day / End day state of today, from the server (null before sign-in). */
  day: DayInfo | null;
  /** Server clock minus this computer's clock, so the timer matches the web dashboard. */
  serverOffsetMs: number;
  /** Heartbeats waiting for the connection to come back. */
  queued: number;
  /** An action is running (buttons disabled). */
  busy: boolean;
  /** Plain-text message about the last action, or null. */
  message: string | null;
  /** "Start your day?" / "Start work?" after the agent opened by itself (computer start-up,
   *  waking from sleep). Never after End day. */
  startPrompt: boolean;
  /** "Are you there?" after a failed idle check (PRD A-5); null when none is open. */
  idlePrompt: { reason: IdleReason; screenLocked: boolean; at: string } | null;
  /** A presence check (camera) is running right now. */
  checking: boolean;
  /** enrolled: the face can be checked; not_enrolled / needs_rescan: ask the owner for a face
   *  re-scan code (presence is still checked). */
  face: 'enrolled' | 'not_enrolled' | 'needs_rescan' | 'unknown';
  /** First-run camera test (ARCHITECTURE section 13, point 2). */
  cameraTest: CameraTestState;
  /** Restricted mode on this computer (company MacBooks only). */
  restricted: RestrictionView;
  /** From the server config (Phase 15); null before sign-in. */
  workType: WorkType | null;
  /** Freelancers only: the task their time goes to and the ones they may pick; else null. */
  workingOn: WorkingOn | null;
  /**
   * Phase 16: today's break time, choices, extra-break request and notices (from the config
   * and heartbeat answers); null before sign-in or from a server older than Phase 16.
   */
  workday: WorkdayState | null;
}

/** What the window and tray show about restricted mode. */
export interface RestrictionView {
  state: RestrictionState;
  /** The website filter runs. On a company MacBook quitting then leaves the account without
   *  internet; on an own laptop the agent puts the proxy settings back first. */
  filterOn: boolean;
  /** Company MacBook or own laptop (Phase 10b); null where restricted mode is not used. */
  scope: RestrictionScope | null;
}

export const NOT_RESTRICTED: RestrictionView = {
  state: 'NOT_APPLICABLE',
  filterOn: false,
  scope: null,
};

/**
 * needed: never reached the camera on this computer; running; ok: camera works and a face was
 * seen (`recognised` false when it did not match the registration scan); no_face; unavailable.
 */
export type CameraTestState =
  | { status: 'needed' | 'running' | 'done' }
  | { status: 'ok'; recognised: boolean | null }
  | { status: 'no_face' | 'unavailable' };

/** What one camera check found (the check window reports it; frames never leave it). */
export const CameraCheckResultSchema = z
  .object({
    cameraAvailable: z.boolean(),
    facePresent: z.boolean(),
    /** Best distance to the enrolled face, null without a face or without a template. */
    score: z.number().min(0).max(10).nullable(),
  })
  .strict();
export type CameraCheckResult = z.infer<typeof CameraCheckResultSchema>;

/** What the check window is asked to do: compare with these looks (null: presence only). */
export interface CameraCheckJob {
  looks: number[][] | null;
}

/** A restricted-mode notice (an app about to close, a website refused). Plain text only. */
export interface BlockNotice {
  title: string;
  body: string;
  /** For an app: when it closes (epoch ms), so the window can count down. */
  closesAt: number | null;
  /** Phase 16: how long a working-day notice stays (ms); others use the default. */
  holdMs?: number;
}

/** The API the preload script exposes on `window.agentNotice` (notice window only). */
export interface NoticeBridge {
  get(): Promise<BlockNotice | null>;
}

/** The API the preload script exposes on `window.agentCheck` (camera check window only). */
export interface CheckBridge {
  job(): Promise<CameraCheckJob>;
  result(result: CameraCheckResult): Promise<void>;
}

/** The API the preload script exposes on `window.agent`. */
export interface AgentBridge {
  getState(): Promise<AgentViewState>;
  onState(listener: (state: AgentViewState) => void): () => void;
  acceptConsent(input: AcceptConsentInput): Promise<void>;
  login(input: LoginInput): Promise<void>;
  startSession(): Promise<void>;
  stopSession(input?: StopSessionInput): Promise<void>;
  requestExtraBreak(input: RequestExtraBreakInput): Promise<void>;
  /** Takes back the open extra-break request. */
  cancelBreakRequest(): Promise<void>;
  endDay(): Promise<void>;
  /** Freelancers: the task the time goes to now. */
  setWorkingOn(input: SetWorkingOnInput): Promise<void>;
  dismissStartPrompt(): Promise<void>;
  /** "I'm here" on the "Are you there?" prompt. */
  dismissIdlePrompt(): Promise<void>;
  runCameraTest(): Promise<void>;
  /** Opens the web Profile page (face re-scan code). */
  openProfile(): Promise<void>;
  openDashboard(): Promise<void>;
  signOut(): Promise<void>;
  backToLogin(): Promise<void>;
}
