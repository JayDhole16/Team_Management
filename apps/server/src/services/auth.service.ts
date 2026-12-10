import { randomUUID } from 'node:crypto';
import type { LoginBody, Me } from '@lk/shared';
import type { RefreshToken, User } from '../generated/prisma/client';
import { signAccessToken } from '../lib/access-token';
import { keyedHash, randomToken } from '../lib/crypto';
import { AppError, rateLimited } from '../lib/errors';
import { burnPasswordCheck, verifyPassword } from '../lib/passwords';
import type { Repos } from '../repositories';
import type { ServiceContext } from './context';
import { toMe } from './mappers';
import { closeSessionAtSignOut } from './session.service';
import { announceAwayBreak } from './workday.service';

export interface IssuedSession {
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  user: Me;
}

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
const invalidRefresh = () =>
  new AppError(401, 'INVALID_REFRESH_TOKEN', 'Your session has ended. Please log in again.');
export const accountDeactivated = () =>
  new AppError(403, 'ACCOUNT_DEACTIVATED', 'Your account is deactivated. Contact the owner.');

/**
 * A refresh token replaced by rotation this recently may be sent once more without counting as
 * theft (decided with the user 2026-12-10): a page reload or a lost connection can cut off the
 * answer that carried the new token, so the browser still holds the old one. Same idea as the
 * "reuse interval" of common identity providers. After it, reuse signs the user out everywhere.
 */
export const REFRESH_ROTATION_GRACE_SEC = 30;

/**
 * `familyId`: the sign-in the new token belongs to (a refresh keeps it; a login starts one).
 */
async function issueSession(
  ctx: ServiceContext,
  user: User,
  familyId: string = randomUUID(),
  repos: Repos = ctx.data.repos,
): Promise<IssuedSession> {
  const now = ctx.clock();
  const refreshToken = randomToken();
  const refreshTokenExpiresAt = new Date(
    now.getTime() + ctx.env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60_000,
  );
  // `user` was read before the password check / refresh: if a sign-out everywhere ran
  // meanwhile, these tokens carry the old version and are refused.
  await repos.refreshTokens.create({
    userId: user.id,
    tokenHash: keyedHash(ctx.env.REFRESH_TOKEN_SECRET, refreshToken),
    tokenVersion: user.tokenVersion,
    familyId,
    expiresAt: refreshTokenExpiresAt,
  });
  const access = await signAccessToken(
    { sub: user.id, role: user.role, tokenVersion: user.tokenVersion },
    ctx.env.JWT_SECRET,
    now,
    ctx.env.ACCESS_TOKEN_TTL_MIN,
  );
  return {
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt,
    refreshToken,
    refreshTokenExpiresAt,
    user: toMe(user),
  };
}

/**
 * Ends every login of a user: web refresh tokens, desktop agent device tokens and access
 * tokens. The sign-in version goes up by one, so every token issued before, or still being
 * issued while this runs, is refused. Call inside a transaction; after the commit emit
 * `user:signed-out` so their sockets close too.
 */
export async function signOutEverywhere(repos: Repos, userId: string, now: Date): Promise<void> {
  await repos.users.update(userId, { tokenVersion: { increment: 1 } });
  await repos.refreshTokens.revokeAllForUser(userId, now);
  await repos.devices.revokeAllForUser(userId, now);
}

/**
 * Email + password check shared by the web and the desktop agent login: the IP and account
 * limiters, the same error for an unknown email and a wrong password, the account-lock alert.
 */
export async function verifyCredentials(
  ctx: ServiceContext,
  input: LoginBody & { ip: string },
): Promise<User> {
  const { login: byIp, loginAccount: byAccount } = ctx.limiters;
  if (byIp.isBlocked(input.ip) || byAccount.isBlocked(input.email)) throw rateLimited();

  const user = await ctx.data.repos.users.findByEmail(input.email);
  const ok = user
    ? await verifyPassword(user.passwordHash, input.password)
    : (await burnPasswordCheck(input.password), false);
  if (!user || !ok) {
    byIp.recordFailure(input.ip);
    // Counted for unknown emails too, so the lock does not reveal which accounts exist.
    if (byAccount.recordFailure(input.email).keyLimitReached && user) {
      await ctx.data.repos.audit.record({
        action: 'auth.login_account_locked',
        entity: 'user',
        entityId: user.id,
        meta: { lastIp: input.ip, windowMinutes: 15 },
        at: ctx.clock(),
      });
      ctx.bus.emit('security:alert', {
        kind: 'LOGIN_ACCOUNT_LOCKED',
        // The name, not the email: this text goes over the socket and onto the owner's screen.
        message: `Too many wrong passwords for ${user.name}'s account. Login for it is paused for 15 minutes.`,
        at: ctx.clock().toISOString(),
      });
    }
    throw invalidCredentials();
  }
  // Only after the correct password, so this does not reveal which emails exist.
  if (user.status !== 'ACTIVE') throw accountDeactivated();
  return user;
}

export async function login(
  ctx: ServiceContext,
  input: LoginBody & { ip: string },
): Promise<IssuedSession> {
  return issueSession(ctx, await verifyCredentials(ctx, input));
}

/**
 * True when `token` was replaced by rotation at most REFRESH_ROTATION_GRACE_SEC ago and its
 * sign-in still has a usable token (so not after a logout or a sign-out everywhere).
 */
async function inRotationGrace(repos: Repos, token: RefreshToken, now: Date): Promise<boolean> {
  if (!token.rotatedAt) return false;
  const age = now.getTime() - token.rotatedAt.getTime();
  if (age < 0 || age > REFRESH_ROTATION_GRACE_SEC * 1000) return false;
  return repos.refreshTokens.familyActive(token.familyId, now);
}

/**
 * Rotates the refresh token: the old one stops working, a new one is issued. The old one sent
 * again within REFRESH_ROTATION_GRACE_SEC gets another new token; later, it counts as theft.
 */
export async function refresh(ctx: ServiceContext, refreshToken: string): Promise<IssuedSession> {
  const now = ctx.clock();
  const repos = ctx.data.repos;
  const tokenHash = keyedHash(ctx.env.REFRESH_TOKEN_SECRET, refreshToken);
  const stored = await repos.refreshTokens.findByHash(tokenHash);
  if (!stored || stored.expiresAt <= now) throw invalidRefresh();

  if (stored.revokedAt && (await inRotationGrace(repos, stored, now))) {
    // Just rotated and sent again (the answer with the new token never arrived): not theft.
    // A new token of the same sign-in is issued below; the one already issued stays valid.
  } else if (stored.revokedAt) {
    // A revoked token being reused means it may have been stolen: end every session.
    await ctx.data.transaction(async (tx) => {
      await signOutEverywhere(tx, stored.userId, now);
      await tx.audit.record({
        action: 'auth.refresh_token_reuse',
        entity: 'user',
        entityId: stored.userId,
        at: now,
      });
    });
    ctx.bus.emit('user:signed-out', { userId: stored.userId });
    ctx.bus.emit('security:alert', {
      kind: 'REFRESH_TOKEN_REUSE',
      message: 'An old login token was reused. All sessions of that user were signed out.',
      at: now.toISOString(),
    });
    throw invalidRefresh();
  }

  // The rotation and the new token in one transaction: a parallel refresh with the same token
  // waits on the row, then finds it rotated with the new token already there (so its sign-in
  // is still active and the grace applies), never a moment in between.
  return ctx.data.transaction(async (tx) => {
    if (!stored.revokedAt && (await tx.refreshTokens.rotate(stored.id, now)) !== 1) {
      const again = await tx.refreshTokens.findByHash(tokenHash);
      if (!again || !(await inRotationGrace(tx, again, now))) throw invalidRefresh();
    }
    const user = await tx.users.findById(stored.userId);
    if (!user || user.status !== 'ACTIVE') throw invalidRefresh();
    // Issued before a sign-out everywhere that did not reach this row yet.
    if (stored.tokenVersion !== user.tokenVersion) throw invalidRefresh();
    return issueSession(ctx, user, stored.familyId, tx);
  });
}

export async function logout(ctx: ServiceContext, refreshToken: string | undefined): Promise<void> {
  if (!refreshToken) return;
  const stored = await ctx.data.repos.refreshTokens.findByHash(
    keyedHash(ctx.env.REFRESH_TOKEN_SECRET, refreshToken),
  );
  if (!stored) return;
  const now = ctx.clock();
  // Only a still-valid login ends the work session (an old cookie just gets cleared).
  const revoked = await ctx.data.repos.refreshTokens.revoke(stored.id, now);
  // Every token of this sign-in, so an older one cannot come back within the grace period.
  await ctx.data.repos.refreshTokens.revokeFamily(stored.familyId, now);
  if (revoked === 1 && stored.expiresAt > now) {
    // The time away is a break (2026-12-11).
    const { closed, plan } = await ctx.data.transaction((repos) =>
      closeSessionAtSignOut(ctx, repos, stored.userId, now),
    );
    ctx.bus.emit('presence:changed', { userId: stored.userId });
    if (closed) ctx.bus.emit('session:changed', { userId: stored.userId, at: now.toISOString() });
    announceAwayBreak(ctx, stored.userId, plan, now);
  }
}
