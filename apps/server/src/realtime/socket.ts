import {
  alertGoesToTeam,
  SOCKET_UNAUTHORIZED,
  TamperKindSchema,
  WorkdayAlertKindSchema,
  type SocketEventMap,
} from '@lk/shared';
import type { FastifyInstance } from 'fastify';
import { Server, type Socket } from 'socket.io';
import { verifyAccessToken } from '../lib/access-token';
import type { ServiceContext } from '../services/context';

export const OWNER_ROOM = 'owner';
export const userRoom = (userId: string) => `user:${userId}`;
/** Phase 13: the sub-admins of one department. */
export const departmentRoom = (departmentId: string) => `dept:${departmentId}`;
/** Phase 13: every sub-admin (for payloads without data, such as `alert:acked`). */
export const MANAGERS_ROOM = 'managers';

/** The rooms of an employee who is a sub-admin, from their (not archived) grants. */
async function teamRooms(ctx: ServiceContext, userId: string): Promise<string[]> {
  const managed = await ctx.data.repos.departments.managedBy(userId);
  return managed.length === 0
    ? []
    : [MANAGERS_ROOM, ...managed.map((m) => departmentRoom(m.department.id))];
}

/** Leaves the team rooms that are no longer granted and joins the granted ones. */
function setTeamRooms(
  socket: { rooms: Set<string>; leave(room: string): unknown; join(rooms: string[]): unknown },
  rooms: string[],
): void {
  const wanted = new Set(rooms);
  for (const room of [...socket.rooms]) {
    if ((room === MANAGERS_ROOM || room.startsWith('dept:')) && !wanted.has(room)) {
      socket.leave(room);
    }
  }
  if (rooms.length > 0) socket.join(rooms);
}

interface SocketData {
  userId: string;
  expiresAt: Date;
}

type ServerToClient = {
  [K in keyof SocketEventMap]: (payload: SocketEventMap[K]) => void;
};

// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- clients send nothing
type ClientToServer = {};

/** No Origin (not a browser) or the same host as the request. */
export function isSameOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (origin === undefined) return true;
  try {
    return host !== undefined && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** The public host: behind a trusted proxy that rewrites Host (TRUST_PROXY), X-Forwarded-Host. */
export function requestHost(
  headers: Record<string, string | string[] | undefined>,
  trustProxy: boolean,
): string | undefined {
  const forwarded = headers['x-forwarded-host'];
  if (trustProxy && typeof forwarded === 'string') return forwarded.split(',')[0]?.trim();
  const host = headers.host;
  return typeof host === 'string' ? host : undefined;
}

/** Socket.IO payloads are small JSON; nothing is ever read from the client. */
const MAX_CLIENT_MESSAGE_BYTES = 4096;

/**
 * Socket.IO on the API's HTTP server (ARCHITECTURE section 8). Same login rules as REST
 * (plugins/auth.ts): a valid access token in `auth.token`, the user re-read and ACTIVE.
 * Every failure gives the same UNAUTHORIZED error. Rooms: `owner`, `user:<id>`, and for
 * sub-admins (Phase 13) `managers` plus `dept:<id>` per department.
 *
 * - A socket is closed when its access token expires; the web app reconnects with a fresh one.
 * - Deactivating an employee, or any sign-out everywhere (password reset, token reuse), closes
 *   their sockets at once.
 * - Only ids, names and server-written messages are sent: never task or update text, emails
 *   or phone numbers.
 */
export function attachRealtime(app: FastifyInstance, ctx: ServiceContext) {
  const io = new Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>(
    app.server,
    {
      path: '/socket.io',
      serveClient: false,
      maxHttpBufferSize: MAX_CLIENT_MESSAGE_BYTES,
      // A connection that has not logged in within 10 s is dropped.
      connectTimeout: 10_000,
      // Same origin only (the web app and the API share one address); no CORS headers.
      cors: undefined,
      // Browsers always send Origin; a page on another site is refused. (Auth is a bearer token,
      // not a cookie, so this is a second layer.) Non-browser clients send none.
      allowRequest: (req, callback) =>
        callback(
          null,
          isSameOrigin(req.headers.origin, requestHost(req.headers, ctx.env.TRUST_PROXY)),
        ),
    },
  );

  io.use((socket, next) => {
    const unauthorized = () => next(new Error(SOCKET_UNAUTHORIZED));
    const token: unknown = (socket.handshake.auth as Record<string, unknown> | undefined)?.token;
    if (typeof token !== 'string' || token.length > 4096) return unauthorized();
    void (async () => {
      const claims = await verifyAccessToken(token, ctx.env.JWT_SECRET, ctx.clock());
      if (!claims) return unauthorized();
      const user = await ctx.data.repos.users.findById(claims.sub);
      if (!user || user.status !== 'ACTIVE') return unauthorized();
      if (claims.tokenVersion !== user.tokenVersion) return unauthorized();
      socket.data.userId = user.id;
      socket.data.expiresAt = claims.expiresAt;
      await socket.join(
        user.role === 'OWNER'
          ? [OWNER_ROOM]
          : [userRoom(user.id), ...(await teamRooms(ctx, user.id))],
      );
      // Deactivated between the check above and the join? Its disconnect may have missed this
      // socket, so look again now that it is in the room.
      const again = await ctx.data.repos.users.findById(user.id);
      if (again?.status !== 'ACTIVE') return unauthorized();
      if (claims.tokenVersion !== again.tokenVersion) return unauthorized();
      // The same for sub-admin access granted or removed meanwhile (Phase 13).
      if (user.role !== 'OWNER') setTeamRooms(socket, await teamRooms(ctx, user.id));
      next();
    })().catch(() => unauthorized());
  });

  io.on(
    'connection',
    (socket: Socket<ClientToServer, ServerToClient, Record<string, never>, SocketData>) => {
      const ms = socket.data.expiresAt.getTime() - ctx.clock().getTime();
      const timer = setTimeout(() => socket.disconnect(true), Math.max(0, ms));
      timer.unref();
      socket.on('disconnect', () => clearTimeout(timer));
    },
  );

  const owner = io.to(OWNER_ROOM);
  /** The owner plus the sub-admins of this department (none when it is null). */
  const ownerAndTeam = (departmentId: string | null) =>
    io.to(departmentId ? [OWNER_ROOM, departmentRoom(departmentId)] : [OWNER_ROOM]);
  /**
   * Phase 14: `task:changed` (ids only) to the owner and the people whose pages show the task or
   * project: its writer, its project's sub-admin, the employees doing it (also the one it was
   * taken from) and their departments' sub-admins. Other sub-admins never hear of it.
   */
  const taskChanged = (
    target: { taskId: string | null; projectId: string | null; employeeIds: string[] },
    at: string,
    userIds: string[] = [],
  ) =>
    ctx.background.spawn('announce task change', async () => {
      const audience = await ctx.data.repos.tasks.changeAudience(target);
      io.to([
        OWNER_ROOM,
        ...audience.departmentIds.map(departmentRoom),
        ...[...new Set([...audience.userIds, ...userIds])].map(userRoom),
      ]).emit('task:changed', { taskId: target.taskId, at });
    });
  const off = [
    ctx.bus.on('status:changed', (e) =>
      ownerAndTeam(e.departmentId).emit('status:changed', {
        userId: e.userId,
        status: e.status,
        agentRunning: e.agentRunning,
        at: e.at,
      }),
    ),
    ctx.bus.on('alert:created', ({ alert }) => {
      // Idle, restricted-mode and (Phase 16) working-day alerts also go to the department's
      // sub-admins, except to the employee the alert is about (a sub-admin in their own
      // department). Extra-break requests go to the owner only.
      const team = ownerAndTeam(alertGoesToTeam(alert) ? alert.departmentId : null);
      const to = alert.employeeId ? team.except(userRoom(alert.employeeId)) : team;
      if (!alert.notified) {
        // Late or outside a session: refresh the lists, no beep or toast.
        (alert.kind === 'SECURITY' ? owner : to).emit('alert:stored', {
          alertId: alert.id,
          at: alert.at,
        });
      } else if (alert.kind === 'IDLE' && alert.employeeId && alert.idleReason) {
        to.emit('idle:alert', {
          alertId: alert.id,
          userId: alert.employeeId,
          name: alert.employeeName ?? 'A team member',
          reason: alert.idleReason,
          at: alert.at,
        });
      } else if (alert.kind === 'TAMPER' && alert.employeeId) {
        const kind = TamperKindSchema.safeParse(alert.tamperKind);
        if (kind.success) {
          to.emit('tamper:alert', {
            alertId: alert.id,
            userId: alert.employeeId,
            name: alert.employeeName ?? 'A team member',
            tamperKind: kind.data,
            at: alert.at,
          });
        }
      } else if (alert.kind === 'WORKDAY' && alert.employeeId) {
        const kind = WorkdayAlertKindSchema.safeParse(alert.workdayKind);
        if (kind.success) {
          to.emit('workday:alert', {
            alertId: alert.id,
            userId: alert.employeeId,
            name: alert.employeeName ?? 'A team member',
            workdayKind: kind.data,
            minutes: alert.workdayMinutes,
            targetMinutes: alert.workdayTargetMinutes,
            at: alert.at,
          });
        }
      } else if (alert.kind === 'SECURITY') {
        owner.emit('security:alert', {
          alertId: alert.id,
          kind: alert.securityKind ?? 'SECURITY',
          message: alert.message ?? 'Security alert',
          at: alert.at,
        });
      }
    }),
    // No data in it, so every sub-admin's list may refresh too.
    ctx.bus.on('alert:acked', (e) => io.to([OWNER_ROOM, MANAGERS_ROOM]).emit('alert:acked', e)),
    // The owner changed this employee's sub-admin access: move their sockets to the right
    // rooms and tell their pages.
    // One lane, so two quick changes (grant then revoke) are applied in order, each reading
    // the grants as they are when it runs.
    ctx.bus.on('team:access-changed', ({ userId }) => {
      ctx.background.run(
        'update team rooms',
        async () => {
          const rooms = await teamRooms(ctx, userId);
          for (const s of await io.in(userRoom(userId)).fetchSockets()) setTeamRooms(s, rooms);
          io.to(userRoom(userId)).emit('team:access-changed', { at: ctx.clock().toISOString() });
        },
        'team-rooms',
      );
    }),
    ctx.bus.on('employee:registered', (e) => {
      // Name, role and device type only (no email or phone over the socket).
      ctx.background.spawn('announce registration', async () => {
        const role = await ctx.data.repos.jobRoles.findById(e.jobRoleId);
        owner.emit('employee:registered', {
          userId: e.userId,
          name: e.name,
          jobRole: role?.label ?? null,
          deviceMode: e.deviceMode,
          workType: e.workType,
          at: e.at,
        });
      });
    }),
    ctx.bus.on('update:sent', (e) =>
      owner.emit('update:new', { updateId: e.updateId, employeeId: e.employeeId, at: e.at }),
    ),
    ctx.bus.on('task:status-changed', (e) => {
      owner.emit('task:status-changed', { taskId: e.taskId, at: e.at });
      taskChanged({ taskId: e.taskId, projectId: null, employeeIds: [e.assigneeId] }, e.at);
    }),
    // To the new assignee only, and without `previousAssigneeId`.
    ctx.bus.on('task:assigned', (e) => {
      io.to(userRoom(e.assigneeId)).emit('task:assigned', { taskId: e.taskId, at: e.at });
      // A sub-admin may have sent it, so the owner's pages refresh too.
      const employeeIds = e.previousAssigneeId
        ? [e.assigneeId, e.previousAssigneeId]
        : [e.assigneeId];
      taskChanged({ taskId: e.taskId, projectId: null, employeeIds }, e.at);
    }),
    ctx.bus.on('work:changed', (e) =>
      taskChanged({ taskId: e.taskId, projectId: e.projectId, employeeIds: [] }, e.at, e.userIds),
    ),
    // Their own tabs refresh the timer (the web tab or the desktop agent changed the session).
    ctx.bus.on('session:changed', (e) =>
      io.to(userRoom(e.userId)).emit('session:changed', { at: e.at }),
    ),
    // Phase 18: ids only. The owner hears of every chat (they can read all); the members on
    // their own rooms (the sender's other tabs too).
    ctx.bus.on('chat:message', (e) =>
      io
        .to([OWNER_ROOM, ...e.memberIds.map(userRoom)])
        .emit('chat:message', { chatId: e.chatId, senderId: e.senderId, at: e.at }),
    ),
    // 2026-12-16: a deleted chat disappears from the owner's and the members' pages.
    ctx.bus.on('chat:deleted', (e) =>
      io
        .to([OWNER_ROOM, ...e.memberIds.map(userRoom)])
        .emit('chat:deleted', { chatId: e.chatId, at: e.at }),
    ),
    // Phase 19: ids and the status only, never the request text.
    ctx.bus.on('request:new', (e) =>
      owner.emit('request:new', { requestId: e.requestId, at: e.at }),
    ),
    ctx.bus.on('request:changed', (e) =>
      io
        .to(userRoom(e.clientId))
        .emit('request:changed', { requestId: e.requestId, status: e.status, at: e.at }),
    ),
    ctx.bus.on('client:registered', (e) =>
      owner.emit('client:registered', {
        userId: e.userId,
        name: e.name,
        companyName: e.companyName,
        at: e.at,
      }),
    ),
    ctx.bus.on('salary:published', (e) =>
      io.to(userRoom(e.userId)).emit('salary:published', { month: e.month }),
    ),
    ctx.bus.on('salary:changed', (e) =>
      io.to(userRoom(e.userId)).emit('salary:changed', { month: e.month }),
    ),
    // Phase 16: break reminders and working-day notices to the employee's own tabs.
    ctx.bus.on('workday:notice', (e) =>
      io.to(userRoom(e.userId)).emit('workday:notice', {
        kind: e.kind,
        minutes: e.minutes,
        at: e.at,
      }),
    ),
    // Sign-out everywhere (also sent on deactivation): owner sockets are not in a user room, so
    // match on the socket's user.
    ctx.bus.on('user:signed-out', ({ userId }) => {
      ctx.background.spawn('close signed-out sockets', async () => {
        for (const s of await io.local.fetchSockets()) {
          if (s.data.userId === userId) s.disconnect(true);
        }
      });
    }),
  ];

  // Before the HTTP server closes: open websockets would otherwise keep `app.close()` waiting.
  app.addHook('preClose', async () => {
    for (const unsubscribe of off) unsubscribe();
    io.local.disconnectSockets(true);
    io.engine.close();
  });
  return io;
}
