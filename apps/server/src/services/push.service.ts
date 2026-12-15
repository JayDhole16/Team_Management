import {
  alertGoesToTeam,
  describeAlert,
  workdayAlertTitle,
  WorkdayAlertKindSchema,
  SECURITY_KIND_LABELS,
  SecurityAlertKindSchema,
  type Alert,
  type PushConfig,
  type PushPayload,
  type PushSubscribeBody,
  type PushUnsubscribeBody,
} from '@lk/shared';
import { AppError, badRequest } from '../lib/errors';
import type { ServiceContext } from './context';

/** Subscriptions per user (browsers and phones of the owner or a sub-admin). */
export const MAX_PUSH_SUBSCRIPTIONS = 10;

/**
 * The server POSTs to the subscription endpoint, so only the browsers' real push services are
 * accepted (no requests to internal addresses): Chrome/Edge/Android (FCM), Firefox, Windows,
 * Safari/iPhone.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
  /^web\.push\.apple\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  return PUSH_HOSTS.some((host) => host.test(url.hostname));
}

const pushDisabled = () =>
  new AppError(503, 'PUSH_DISABLED', 'Phone notifications are not set up on the server yet.');

export function pushConfig(ctx: ServiceContext): PushConfig {
  return { enabled: ctx.push !== null, publicKey: ctx.push?.publicKey ?? null };
}

export async function subscribePush(
  ctx: ServiceContext,
  userId: string,
  body: PushSubscribeBody,
): Promise<PushConfig> {
  if (!ctx.push) throw pushDisabled();
  if (!isAllowedPushEndpoint(body.endpoint)) {
    throw badRequest('This browser push service is not supported.', 'PUSH_ENDPOINT_REFUSED');
  }
  const { repos } = ctx.data;
  const existing = await repos.pushSubscriptions.findByEndpoint(body.endpoint);
  if (existing?.userId !== userId) {
    if ((await repos.pushSubscriptions.countForUser(userId)) >= MAX_PUSH_SUBSCRIPTIONS) {
      throw badRequest(
        `At most ${MAX_PUSH_SUBSCRIPTIONS} devices can get notifications. Turn one off first.`,
        'PUSH_LIMIT',
      );
    }
  }
  await repos.pushSubscriptions.upsert({
    userId: userId,
    endpoint: body.endpoint,
    p256dh: body.keys.p256dh,
    auth: body.keys.auth,
  });
  return pushConfig(ctx);
}

export async function unsubscribePush(
  ctx: ServiceContext,
  userId: string,
  body: PushUnsubscribeBody,
): Promise<{ removed: boolean }> {
  const removed = await ctx.data.repos.pushSubscriptions.deleteForUser(userId, body.endpoint);
  return { removed: removed > 0 };
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "18 Oct, 10:30" in India time. */
const alertTime = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));

/**
 * Idle and tamper (restricted mode): the employee's name and a short reason (never the agent's
 * detail text). Security: a generic line only (no names or addresses on a lock screen); the
 * details are on the Alerts page. All carry the alert's time, because a phone that was off can
 * get it up to 24 hours later.
 */
/** Where a sub-admin's notification opens (Phase 13). */
export const TEAM_ALERTS_URL = '/me/team/alerts';

export function alertPushPayload(alert: Alert, url = '/owner/alerts'): PushPayload {
  const kind = SecurityAlertKindSchema.safeParse(alert.securityKind);
  const body =
    alert.kind === 'IDLE' || alert.kind === 'TAMPER' || alert.kind === 'WORKDAY'
      ? `${describeAlert(alert)} (${alertTime(alert.at)})`
      : `${capitalize(kind.success ? SECURITY_KIND_LABELS[kind.data] : 'something needs a look')} (${alertTime(alert.at)}). Open the dashboard.`;
  const titles = {
    IDLE: 'Idle alert',
    SECURITY: 'Security alert',
    TAMPER: 'Restricted mode alert',
    WORKDAY: 'Working hours alert',
  };
  const workday = WorkdayAlertKindSchema.safeParse(alert.workdayKind);
  return {
    title:
      alert.kind === 'WORKDAY' && workday.success
        ? workdayAlertTitle(workday.data, alert.workdayTargetMinutes)
        : titles[alert.kind],
    body,
    url,
    tag: alert.id,
  };
}

/**
 * Sends an alert to every owner device and (Phase 13) to the devices of the sub-admins of the
 * employee's department. A subscription the browser has dropped (404/410) is deleted.
 * Endpoints and keys are never logged.
 */
export async function pushAlert(
  ctx: ServiceContext,
  alert: Alert,
): Promise<{ sent: number; failed: number; removed: number }> {
  const sender = ctx.push;
  // A quiet alert (reported late, or outside a work session) is not pushed.
  if (!sender || !alert.notified) return { sent: 0, failed: 0, removed: 0 };
  const { repos } = ctx.data;
  const ownerPayload = JSON.stringify(alertPushPayload(alert));
  const teamPayload = JSON.stringify(alertPushPayload(alert, TEAM_ALERTS_URL));
  // Never to the employee the alert is about (a sub-admin in their own department).
  const managerIds =
    alert.departmentId && alertGoesToTeam(alert)
      ? (await repos.departments.managerIdsOf(alert.departmentId)).filter(
          (id) => id !== alert.employeeId,
        )
      : [];
  const subs = [
    ...(await repos.pushSubscriptions.listForOwners()).map((sub) => ({
      sub,
      payload: ownerPayload,
    })),
    ...(await repos.pushSubscriptions.listForUsers(managerIds)).map((sub) => ({
      sub,
      payload: teamPayload,
    })),
  ];
  let sent = 0;
  let failed = 0;
  let removed = 0;
  await Promise.all(
    subs.map(async ({ sub, payload }) => {
      const result = await sender.send(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
      );
      if (result.ok) {
        sent += 1;
        await repos.pushSubscriptions.touch(sub.id, ctx.clock());
      } else if (result.gone) {
        removed += 1;
        await repos.pushSubscriptions.deleteById(sub.id);
      } else {
        failed += 1;
      }
    }),
  );
  return { sent, failed, removed };
}
