import type { Department, JobRole } from '@lk/shared';

/**
 * Phase 13 helpers for the Departments page, the Sub-admin access card and the team pages.
 * Pure, so they have unit tests.
 */

/** "Video Editor 2" -> "video_editor_2": the key the server wants for a new job role. */
export function jobRoleKeyFrom(label: string): string {
  const key = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .replace(/_+$/, '')
    .slice(0, 40)
    .replace(/_+$/, '');
  return key.length >= 2 ? key : '';
}

/** The department name of a job role ('—' when it has none or is unknown). */
export function departmentNameOf(
  jobRoleId: string | null,
  roles: JobRole[] | undefined,
  departments: Department[] | undefined,
): string {
  const role = roles?.find((r) => r.id === jobRoleId);
  const dept = departments?.find((d) => d.id === role?.departmentId);
  return dept?.name ?? '—';
}

/** Job roles of a department, or (null) the roles in no department, sorted by label. */
export function rolesIn(roles: JobRole[], departmentId: string | null): JobRole[] {
  return roles
    .filter((r) => r.departmentId === departmentId)
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * What the Sub-admin access card lists: every department in use, plus an archived one this
 * employee still holds (so it can be unticked). Archived departments give no access.
 */
export function subAdminChoices(departments: Department[], managedIds: string[]): Department[] {
  return departments.filter((d) => !d.archived || managedIds.includes(d.id));
}

/** Tick or untick one id, keeping the order and each id once. */
export function toggleId(ids: string[], id: string, on: boolean): string[] {
  const rest = ids.filter((x) => x !== id);
  return on ? [...rest, id] : rest;
}

/** Same set of ids, in any order. */
export function sameIds(a: string[], b: string[]): boolean {
  const set = new Set(a);
  return a.length === b.length && b.every((id) => set.has(id));
}

/** "Development" / "Development and Graphics" / "Development, Graphics and Editing". */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
