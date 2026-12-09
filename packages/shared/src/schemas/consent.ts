import { z } from 'zod';

/** Bump the version whenever the text changes; employees accept a specific version. */
export const CONSENT_VERSION = '2026-12-v5';

// Approved and accepted by the client (confirmed 2026-12-09, PRD open question 6). v5 (Phase
// 10b): own laptops are restricted during work sessions too. Bump CONSENT_VERSION on any change.
export const CONSENT_TEXT = [
  'Leaders Key uses this system to track working time and activity on the device you use for work.',
  'What is recorded: when you start and stop work, whether you are active or idle, your tasks and the updates you send.',
  'Camera checks: at your set interval the desktop agent briefly opens the camera to check that you are at your desk. An on-screen indicator shows whenever the camera is on.',
  'Your face is turned into a set of numbers on your own device; only that encrypted template and the check results (present, match) are sent to the server.',
  'Profile photo: one photo is taken when you register (or re-scan your face) so the owner can confirm who you are. You see it before it is saved. It is stored encrypted, only the owner can see it, and it is deleted when you leave. No other images or video are ever stored or uploaded.',
  'During a work session (from Start day until you take a break or end the day), only approved apps and websites can be used on the computer where the desktop agent runs: a company MacBook or your own laptop. Other apps are closed after a warning and other websites do not open. On a break, before Start day and after End day nothing is restricted.',
  'On a company MacBook, websites stop working while the desktop agent is closed. On your own laptop, the desktop agent changes the website (proxy) settings only during a work session and puts them back when the session stops, when you sign out or quit the agent, and after a crash at its next start, so your internet keeps working when the agent is closed.',
  'During a work session, the names of apps and websites that are not on the allowed list (never what you do in them) are reported to the owner, also when the owner is only testing the list and nothing is blocked. The owner is also told when the desktop agent is closed during a work session or when these settings are changed.',
  'Who sees this data: only the owner of Leaders Key.',
].join('\n\n');

export const ConsentResponseSchema = z.object({
  version: z.string(),
  text: z.string(),
});
export type ConsentResponse = z.infer<typeof ConsentResponseSchema>;
