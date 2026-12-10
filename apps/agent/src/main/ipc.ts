import { CONSENT_VERSION } from '@lk/shared';
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { z } from 'zod';
import type { AgentCore } from '../sync/agent-core';
import {
  AcceptConsentInputSchema,
  IPC,
  LoginInputSchema,
  NoInputSchema,
  RequestExtraBreakInputSchema,
  SetWorkingOnInputSchema,
  StopSessionInputSchema,
} from '../shared/ipc-contract';
import { isOwnPage } from './window';

/**
 * Handlers for the channels in ipc-contract.ts. Only our own page may call them, and every
 * payload is checked before it reaches the agent core. Passwords pass through to the server
 * once and are never stored or logged.
 */
export function registerIpc(
  core: AgentCore,
  actions: {
    openDashboard: () => void;
    openProfile: () => void;
    /** Sign out asks first while working (the time away is a break, 2026-12-11). */
    signOut: () => Promise<void>;
  },
): void {
  function handle<S extends z.ZodType>(
    channel: string,
    schema: S,
    run: (input: z.infer<S>) => unknown,
  ) {
    ipcMain.handle(channel, async (event: IpcMainInvokeEvent, payload: unknown) => {
      if (!isOwnPage(event.senderFrame?.url)) throw new Error('Refused: unknown sender');
      const input = schema.safeParse(payload);
      if (!input.success) throw new Error('Refused: invalid input');
      await run(input.data);
    });
  }

  ipcMain.handle(IPC.getState, (event) => {
    if (!isOwnPage(event.senderFrame?.url)) throw new Error('Refused: unknown sender');
    return core.getState();
  });
  // Only the consent text this build shows can be accepted.
  handle(IPC.acceptConsent, AcceptConsentInputSchema, (input) => {
    if (input.version !== CONSENT_VERSION) throw new Error('Refused: unknown consent version');
    return core.acceptConsent(CONSENT_VERSION);
  });
  handle(IPC.login, LoginInputSchema, (input) => core.login(input));
  handle(IPC.startSession, NoInputSchema, () => core.startSession());
  handle(IPC.stopSession, StopSessionInputSchema, (input) =>
    core.stopSession(input?.breakKind, input?.awayReason),
  );
  handle(IPC.requestExtraBreak, RequestExtraBreakInputSchema, (input) =>
    core.requestExtraBreak(input.minutes),
  );
  handle(IPC.cancelBreakRequest, NoInputSchema, () => core.cancelBreakRequest());
  handle(IPC.endDay, NoInputSchema, () => core.endDay());
  handle(IPC.setWorkingOn, SetWorkingOnInputSchema, (input) => core.setWorkingOn(input.taskId));
  handle(IPC.dismissStartPrompt, NoInputSchema, () => core.dismissStartPrompt());
  handle(IPC.dismissIdlePrompt, NoInputSchema, () => core.dismissIdlePrompt());
  handle(IPC.runCameraTest, NoInputSchema, () => core.runCameraTest());
  handle(IPC.openProfile, NoInputSchema, () => actions.openProfile());
  handle(IPC.openDashboard, NoInputSchema, () => actions.openDashboard());
  handle(IPC.signOut, NoInputSchema, () => actions.signOut());
  handle(IPC.backToLogin, NoInputSchema, () => core.backToLogin());
}
