import type { DayInfo } from '@lk/shared';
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
  /** The open work session, or null (on break / not started). */
  session: { startedAt: string } | null;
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
}

/** The API the preload script exposes on `window.agent`. */
export interface AgentBridge {
  getState(): Promise<AgentViewState>;
  onState(listener: (state: AgentViewState) => void): () => void;
  acceptConsent(input: AcceptConsentInput): Promise<void>;
  login(input: LoginInput): Promise<void>;
  startSession(): Promise<void>;
  stopSession(): Promise<void>;
  endDay(): Promise<void>;
  dismissStartPrompt(): Promise<void>;
  openDashboard(): Promise<void>;
  signOut(): Promise<void>;
  backToLogin(): Promise<void>;
}
