import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/errors';

/**
 * Phase 15: answers meaning the owner changed this employee's work type after the page got its
 * user (field worker, freelancer or office worker). The signed-in user is read again then.
 */
const WORK_TYPE_CHANGED = new Set(['LOCATION_NOT_ALLOWED', 'NOT_FIELD_WORKER', 'NOT_FREELANCER']);

export function isWorkTypeChanged(err: unknown): boolean {
  return err instanceof ApiError && WORK_TYPE_CHANGED.has(err.code);
}

/** `onWorkTypeChanged` re-reads the signed-in user (main.tsx: a token refresh). */
export function createQueryClient(onWorkTypeChanged: () => void = () => undefined): QueryClient {
  const onError = (err: unknown) => {
    if (isWorkTypeChanged(err)) onWorkTypeChanged();
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        // Retry network/server hiccups, never 4xx answers (they will not change).
        retry: (count, err) =>
          count < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
        staleTime: 10_000,
      },
      mutations: { retry: false },
    },
  });
}
