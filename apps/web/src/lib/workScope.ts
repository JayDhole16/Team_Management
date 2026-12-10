import type { TaskCreator } from '@lk/shared';

/**
 * Phase 14: the project and task pages are shared by the owner (`/owner/...`) and sub-admins
 * (`/me/team/...`). The server decides what each may see and change; the scope only changes
 * links, the people offered in the pickers and some wording.
 */
export type WorkScope = 'owner' | 'team';

export function workBase(scope: WorkScope): '/owner' | '/me/team' {
  return scope === 'owner' ? '/owner' : '/me/team';
}

/** Someone who can be sent a task. */
export interface Assignee {
  id: string;
  name: string;
  email: string;
  jobRoleId: string | null;
}

/**
 * A sub-admin can send tasks to themselves too: their own entry is always `me` (named "… (me)"),
 * in place when their department list has them, else added at the end.
 */
export function withSelf<T extends Assignee>(members: readonly T[], me: Assignee): Assignee[] {
  return members.some((m) => m.id === me.id)
    ? members.map((m) => (m.id === me.id ? { ...m, name: me.name } : m))
    : [...members, me];
}

/** Shown on a task card: who sent it, when it is worth saying. */
export function senderText(createdBy: TaskCreator, scope: WorkScope): string | null {
  if (scope === 'owner') return createdBy.owner ? null : `Sent by ${createdBy.name} (sub-admin)`;
  return createdBy.owner ? 'From the owner' : `From ${createdBy.name}`;
}

/** The label for the sender's own words (the server sends them only to the owner and the writer). */
export function originalLabel(createdBy: TaskCreator, scope: WorkScope): string {
  if (scope === 'team' || createdBy.owner) return 'You wrote';
  return `${createdBy.name} wrote`;
}

/**
 * The employees who can run a project (Phase 14): sub-admin access to at least one department
 * that is not archived (the server refuses anyone else with INVALID_MANAGER).
 */
export function subAdminChoices<T extends { managedDepartmentIds: readonly string[] }>(
  employees: readonly T[],
  departments: readonly { id: string; archived: boolean }[],
): T[] {
  const open = new Set(departments.filter((d) => !d.archived).map((d) => d.id));
  return employees.filter((e) => e.managedDepartmentIds.some((id) => open.has(id)));
}
