import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/errors';
import { createQueryClient, isWorkTypeChanged } from './queryClient';

describe('work type changed by the owner (Phase 15)', () => {
  it('knows the answers that mean the work type changed', () => {
    expect(isWorkTypeChanged(new ApiError(400, 'LOCATION_NOT_ALLOWED', 'x'))).toBe(true);
    expect(isWorkTypeChanged(new ApiError(403, 'NOT_FIELD_WORKER', 'x'))).toBe(true);
    expect(isWorkTypeChanged(new ApiError(403, 'NOT_FREELANCER', 'x'))).toBe(true);
    expect(isWorkTypeChanged(new ApiError(403, 'FORBIDDEN', 'x'))).toBe(false);
    expect(isWorkTypeChanged(new Error('x'))).toBe(false);
  });

  it('re-reads the user when a request or an action gets such an answer', async () => {
    const onChanged = vi.fn();
    const client = createQueryClient(onChanged);
    await client
      .getMutationCache()
      .build(client, {
        mutationFn: () => Promise.reject(new ApiError(403, 'NOT_FREELANCER', 'x')),
      })
      .execute(undefined)
      .catch(() => null);
    expect(onChanged).toHaveBeenCalledTimes(1);
    await client
      .fetchQuery({
        queryKey: ['field'],
        queryFn: () => Promise.reject(new ApiError(403, 'NOT_FIELD_WORKER', 'x')),
        retry: false,
      })
      .catch(() => null);
    expect(onChanged).toHaveBeenCalledTimes(2);
    await client
      .fetchQuery({
        queryKey: ['other'],
        queryFn: () => Promise.reject(new ApiError(404, 'NOT_FOUND', 'x')),
        retry: false,
      })
      .catch(() => null);
    expect(onChanged).toHaveBeenCalledTimes(2);
  });
});
