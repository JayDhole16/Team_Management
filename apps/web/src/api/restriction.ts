import {
  AllowlistEntrySchema,
  BlockedAttemptGroupSchema,
  RestrictionSettingsSchema,
  type AllowlistEntry,
  type AllowlistKind,
  type BlockedAttemptGroup,
  type PatchAllowlistEntryBody,
  type RestrictionPatchBody,
  type RestrictionSettings,
} from '@lk/shared';
import { z } from 'zod';
import { apiDelete, apiGet, apiPatch, apiPost } from './client';
import { toQuery } from './query';

/** Query keys of the Access rules page (first element; TanStack matches by prefix). */
export const RESTRICTION_KEY = ['restriction'] as const;
export const BLOCKED_ATTEMPTS_KEY = ['blocked-attempts'] as const;

export const getRestriction = (): Promise<RestrictionSettings> =>
  apiGet('/restriction', RestrictionSettingsSchema);

/** The main switch (`mode`) or the own-laptop switch (`ownMode`, Phase 10b). */
export const setRestrictionMode = (body: RestrictionPatchBody): Promise<RestrictionSettings> =>
  apiPatch('/restriction', RestrictionSettingsSchema, body);

export interface NewAllowlistEntry {
  kind: AllowlistKind;
  value: string;
  label: string;
  /** WIN_APP only: who must have signed the program. */
  publisher?: string;
}

export const createAllowlistEntry = (body: NewAllowlistEntry): Promise<AllowlistEntry> =>
  apiPost('/allowlist', AllowlistEntrySchema, body);

export const updateAllowlistEntry = (
  id: string,
  body: PatchAllowlistEntryBody,
): Promise<AllowlistEntry> =>
  apiPatch(`/allowlist/${encodeURIComponent(id)}`, AllowlistEntrySchema, body);

export const deleteAllowlistEntry = (id: string): Promise<{ ok: boolean }> =>
  apiDelete(`/allowlist/${encodeURIComponent(id)}`, z.object({ ok: z.boolean() }));

export interface BlockedAttemptFilter {
  days: 7 | 30;
  employeeId?: string | undefined;
}

export const listBlockedAttempts = (filter: BlockedAttemptFilter): Promise<BlockedAttemptGroup[]> =>
  apiGet(
    `/blocked-attempts${toQuery({ days: String(filter.days), employeeId: filter.employeeId })}`,
    z.array(BlockedAttemptGroupSchema),
  );
