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
  if (existing && existing.userId !== userId) {
    // A shared browser: an employee pressing "Enable notifications" must not silently take the
    // owner's idle and security alerts away from it (Phase 18 opened push to every employee).
    const holder = await repos.users.findById(existing.userId);
    const me = await repos.users.findById(userId);
    if (holder?.role === 'OWNER' && holder.status === 'ACTIVE' && me?.role !== 'OWNER') {
      throw new AppError(
        409,
        'PUSH_ENDPOINT_TAKEN',
        "This browser already gets the owner's notifications. Use your own browser or phone.",
      );
    }
  }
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

/** Phase 18: at most one chat notification per chat and person in this time. */
export const CHAT_PUSH_GAP_MS = 60_000;
const lastChatPush = new Map<string, number>();

/** "New message from Rahul" (in a project group: "Rahul in Website"). Never the text. */
/** Where each kind of user opens their chats. */
export type ChatBase = '/owner' | '/me' | '/client';

export function chatPushPayload(
  e: { chatId: string; senderName: string; projectTitle: string | null },
  base: ChatBase,
): PushPayload {
  return {
    title: 'New message',
    body: e.projectTitle ? `${e.senderName} in ${e.projectTitle}` : `From ${e.senderName}`,
    url: `${base}/chats/${e.chatId}`,
    tag: `chat:${e.chatId}`,
  };
}

/**
 * Phase 18: tells the other people of a chat about a new message on their phones and browsers.
 * The owner only for chats they are in (not the ones they may merely read). Throttled per chat
 * and person; the message text is never sent.
 */
export async function pushChatMessage(
  ctx: ServiceContext,
  e: {
    chatId: string;
    senderId: string;
    senderName: string;
    projectTitle: string | null;
    memberIds: string[];
    ownerIsMember: boolean;
  },
): Promise<{ sent: number }> {
  const sender = ctx.push;
  if (!sender) return { sent: 0 };
  const { repos } = ctx.data;
  const nowMs = ctx.clock().getTime();
  for (const [key, at] of lastChatPush)
    if (nowMs - at >= CHAT_PUSH_GAP_MS) lastChatPush.delete(key);
  const ownerSubs = e.ownerIsMember ? await repos.pushSubscriptions.listForOwners() : [];
  const ownerIds = new Set(ownerSubs.map((s) => s.userId));
  const others = e.memberIds.filter((id) => id !== e.senderId && !ownerIds.has(id));
  const clientIds = new Set(
    (await Promise.all(others.map((id) => repos.users.findById(id))))
      .filter((u) => u?.role === 'CLIENT')
      .map((u) => u?.id),
  );
  const subs = [
    ...ownerSubs
      .filter((s) => s.userId !== e.senderId)
      .map((sub) => ({ sub, payload: JSON.stringify(chatPushPayload(e, '/owner')) })),
    ...(await repos.pushSubscriptions.listForUsers(others)).map((sub) => ({
      sub,
      // Phase 19: a client's link opens the client pages.
      payload: JSON.stringify(chatPushPayload(e, clientIds.has(sub.userId) ? '/client' : '/me')),
    })),
  ].filter(({ sub }) => {
    const key = `${e.chatId}:${sub.userId}`;
    const last = lastChatPush.get(key);
    return last === undefined || nowMs - last >= CHAT_PUSH_GAP_MS;
  });
  let sent = 0;
  const pushedUsers = new Set<string>();
  await Promise.all(
    subs.map(async ({ sub, payload }) => {
      const result = await sender.send(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
      );
      if (result.ok) {
        sent += 1;
        pushedUsers.add(sub.userId);
        await repos.pushSubscriptions.touch(sub.id, ctx.clock());
      } else if (result.gone) {
        await repos.pushSubscriptions.deleteById(sub.id);
      }
    }),
  );
  for (const userId of pushedUsers) lastChatPush.set(`${e.chatId}:${userId}`, nowMs);
  return { sent };
}

/** Phase 19: the owner hears of a new project request (the client's name, never the text). */
export function requestPushPayload(e: { requestId: string; clientName: string }): PushPayload {
  return {
    title: 'New project request',
    body: `From ${e.clientName}`,
    url: '/owner/clients',
    tag: `request:${e.requestId}`,
  };
}

/** Phase 19: the client hears that their request was answered. */
export function requestDecidedPushPayload(e: {
  requestId: string;
  status: 'ACCEPTED' | 'DECLINED';
}): PushPayload {
  return {
    title: e.status === 'ACCEPTED' ? 'Request accepted' : 'Request declined',
    body: 'Open Leaders Key to see it.',
    url: '/client',
    tag: `request:${e.requestId}`,
  };
}

async function sendToAll(
  ctx: ServiceContext,
  subs: { id: string; endpoint: string; p256dh: string; auth: string }[],
  payload: PushPayload,
): Promise<{ sent: number }> {
  const sender = ctx.push;
  if (!sender) return { sent: 0 };
  const body = JSON.stringify(payload);
  let sent = 0;
  await Promise.all(
    subs.map(async (sub) => {
      const result = await sender.send(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        body,
      );
      if (result.ok) {
        sent += 1;
        await ctx.data.repos.pushSubscriptions.touch(sub.id, ctx.clock());
      } else if (result.gone) {
        await ctx.data.repos.pushSubscriptions.deleteById(sub.id);
      }
    }),
  );
  return { sent };
}

export async function pushProjectRequest(
  ctx: ServiceContext,
  e: { requestId: string; clientName: string },
): Promise<{ sent: number }> {
  if (!ctx.push) return { sent: 0 };
  return sendToAll(
    ctx,
    await ctx.data.repos.pushSubscriptions.listForOwners(),
    requestPushPayload(e),
  );
}

export async function pushRequestDecided(
  ctx: ServiceContext,
  e: { requestId: string; clientId: string; status: 'ACCEPTED' | 'DECLINED' },
): Promise<{ sent: number }> {
  if (!ctx.push) return { sent: 0 };
  return sendToAll(
    ctx,
    await ctx.data.repos.pushSubscriptions.listForUsers([e.clientId]),
    requestDecidedPushPayload(e),
  );
}
