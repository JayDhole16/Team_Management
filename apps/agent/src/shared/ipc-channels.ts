/**
 * Channel names only (no imports), so the sandboxed preload script stays tiny. The payload
 * schemas live in ipc-contract.ts and are checked by the main process.
 */
export const IPC = {
  getState: 'agent:get-state',
  /** main -> renderer, whenever the state changes. */
  state: 'agent:state',
  acceptConsent: 'agent:accept-consent',
  login: 'agent:login',
  startSession: 'agent:start-session',
  stopSession: 'agent:stop-session',
  endDay: 'agent:end-day',
  setWorkingOn: 'agent:set-working-on',
  dismissStartPrompt: 'agent:dismiss-start-prompt',
  dismissIdlePrompt: 'agent:dismiss-idle-prompt',
  runCameraTest: 'agent:run-camera-test',
  openProfile: 'agent:open-profile',
  /** Camera check window only: fetch the job, report the result. */
  checkJob: 'check:job',
  checkResult: 'check:result',
  /** Block notice window only: what to show. */
  noticeGet: 'notice:get',
  openDashboard: 'agent:open-dashboard',
  signOut: 'agent:sign-out',
  backToLogin: 'agent:back-to-login',
} as const;
