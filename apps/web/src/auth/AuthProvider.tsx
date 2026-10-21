import type { Me } from '@lk/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import * as authApi from '../api/auth';
import { authSession, type AuthSnapshot } from './session';
import { disablePush } from '../lib/push';

export interface LoginResult {
  user: Me;
}

interface AuthApi {
  snapshot: AuthSnapshot;
  login(email: string, password: string): Promise<LoginResult>;
  logout(): Promise<void>;
  retry(): void;
}

const AuthContext = createContext<AuthApi | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const snapshot = useSyncExternalStore(authSession.subscribe, authSession.getSnapshot);

  useEffect(() => {
    void authSession.bootstrap();
  }, []);

  // Never keep one user's data in the cache after they sign out or another user signs in
  // (shared office laptops).
  const userId = snapshot.user?.id ?? null;
  const previousUserId = useRef(userId);
  useEffect(() => {
    if (userId === null || userId !== previousUserId.current) queryClient.clear();
    previousUserId.current = userId;
  }, [userId, queryClient]);

  const login = useCallback(async (email: string, password: string): Promise<LoginResult> => {
    const session = await authApi.login({ email, password });
    // No work session starts here: the employee presses "Start day" on My Day (decided with
    // the user 2026-10-21; this replaces "login starts the session", PRD E-1).
    authSession.setSession(session);
    return { user: session.user };
  }, []);

  // Throws if the server could not be reached; the user then stays signed in (see AuthSession.logout).
  // The owner's device also stops getting alert notifications (a shared or borrowed browser).
  const logout = useCallback(
    () =>
      authSession.logout(async () => {
        if (authSession.getSnapshot().user?.role === 'OWNER') await disablePush().catch(() => null);
        return authApi.logout();
      }),
    [],
  );

  const retry = useCallback(() => void authSession.bootstrap(), []);

  const value = useMemo(
    () => ({ snapshot, login, logout, retry }),
    [snapshot, login, logout, retry],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** The signed-in user. Only call this inside a page guarded by RequireRole. */
export function useUser(): Me {
  const { snapshot } = useAuth();
  if (!snapshot.user) throw new Error('useUser called without a signed-in user');
  return snapshot.user;
}
