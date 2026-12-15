import { z } from 'zod';

/** Bump the version whenever the text changes; employees accept a specific version. */
export const CONSENT_VERSION = '2026-12-v8';

/** Every version ever shown, oldest first (add the new one at the end when bumping). */
export const CONSENT_HISTORY = [
  '2026-10-v1',
  '2026-10-v2',
  '2026-12-v3',
  '2026-12-v4',
  '2026-12-v5',
  '2026-12-v6',
  '2026-12-v7',
  '2026-12-v8',
] as const;

/** Own laptops are restricted only for employees who accepted v5 (Phase 10b) or later. */
export const OWN_LAPTOP_MIN_CONSENT = '2026-12-v5';
/** Field workers' location is recorded only after they accepted v6 (Phase 15) or later. */
export const LOCATION_MIN_CONSENT = '2026-12-v6';
/** The route is tracked while working only after they accepted v7 (decided 2026-12-11). */
export const TRACKING_MIN_CONSENT = '2026-12-v7';
/** Chat (Phase 18) is open to an employee only after they accepted v8 (the owner can read chats). */
export const CHAT_MIN_CONSENT = '2026-12-v8';

/** True when `version` is `min` or newer. An unknown version is never enough. */
export function consentAtLeast(version: string, min: string): boolean {
  const history: readonly string[] = CONSENT_HISTORY;
  const at = history.indexOf(version);
  const need = history.indexOf(min);
  return at >= 0 && need >= 0 && at >= need;
}

// v5 was approved and accepted by the client (confirmed 2026-12-09, PRD open question 6). v6
// (Phase 15, decided with the user 2026-12-10, client approval pending): field workers'
// location, freelancers are not restricted, and sub-admins in "Who sees this data". v7
// (decided with the user 2026-12-11, client approval pending): field workers' route is tracked
// while they work with the page open, they see their own km and route, and their department's
// sub-admin sees their visits. v8 (Phase 18, decided with the user 2026-12-16, client approval
// pending): chat, and the owner can read every chat. Bump CONSENT_VERSION (and CONSENT_HISTORY) on any change.
export const CONSENT_TEXT = [
  'Leaders Key uses this system to track working time and activity on the device you use for work.',
  'What is recorded: when you start and stop work, whether you are active or idle, your tasks and the updates you send.',
  'Camera checks (not for field workers): at your set interval the desktop agent briefly opens the camera to check that you are at your desk. An on-screen indicator shows whenever the camera is on.',
  'Your face is turned into a set of numbers on your own device; only that encrypted template and the check results (present, match) are sent to the server.',
  'Profile photo: one photo is taken when you register (or re-scan your face) so the owner can confirm who you are. You see it before it is saved. It is stored encrypted, only the owner can see it, and it is deleted when you leave. No other images or video are ever stored or uploaded.',
  "During a work session (from Start day until you take a break or end the day), only approved apps and websites can be used on the computer where the desktop agent runs: a company MacBook or your own laptop. Other apps are closed after a warning and other websites do not open. On a break, before Start day and after End day nothing is restricted. This does not apply to freelancers' computers.",
  'On a company MacBook, websites stop working while the desktop agent is closed. On your own laptop, the desktop agent changes the website (proxy) settings only during a work session and puts them back when the session stops, when you sign out or quit the agent, and after a crash at its next start, so your internet keeps working when the agent is closed.',
  'During a work session, the names of apps and websites that are not on the allowed list (never what you do in them) are reported to the owner, also when the owner is only testing the list and nothing is blocked. The owner is also told when the desktop agent is closed during a work session or when these settings are changed.',
  'Field workers: while you are working (from Start day, not on a break, until End day) and the My Day page is open on your phone, the website records your location (latitude and longitude) about every 50 metres you travel, to measure your km. It stops on a break, after End day and when the page is closed or the phone is locked; it never runs in the background. Your location is also saved when you press Start day, "Check in here" and End day. If you do not allow location, your day still counts and the owner sees that the location was not available. Locations are used for visits and travelling allowance and are kept for 13 months. You see your own km and route; the owner and the sub-admin of your department see your locations, visits and route (a sub-admin only from the day you accept this text). When someone opens a location or route in Google Maps, Google receives those points.',
  'Chat: messages you send in the Leaders Key chat (one-to-one and project groups) are stored on the company server. The people in the chat see them, and the owner can read every chat, also chats between employees. Messages are never used by the AI.',
  'Who sees this data: the owner of Leaders Key. Sub-admins chosen by the owner see the live status, alerts, working hours and tasks of the employees in their departments, and the locations, visits, route and km of their field workers, never face data or the profile photo.',
].join('\n\n');

export const ConsentResponseSchema = z.object({
  version: z.string(),
  text: z.string(),
});
export type ConsentResponse = z.infer<typeof ConsentResponseSchema>;

/** GET /me/consent: the current text and whether this employee accepted it. */
export const MyConsentSchema = ConsentResponseSchema.extend({ accepted: z.boolean() });
export type MyConsent = z.infer<typeof MyConsentSchema>;

/** POST /me/consent: accept the current version on the website (field workers, Phase 15). */
export const ConsentAcceptBodySchema = z
  .object({ version: z.string().min(1).max(40), accepted: z.literal(true) })
  .strict();
export type ConsentAcceptBody = z.infer<typeof ConsentAcceptBodySchema>;
