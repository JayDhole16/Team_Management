// Phase 18: who may chat with whom (decided with the user 2026-12-16). Pure, so it has unit
// tests; services/chat.service.ts loads the facts.

export interface ChatPerson {
  id: string;
  /** Phase 19: a CLIENT chats only with the owner. */
  role: 'OWNER' | 'EMPLOYEE' | 'CLIENT';
  status: 'ACTIVE' | 'DEACTIVATED';
  /** From the job role; null without a role or when the department is archived. */
  departmentId: string | null;
  /** The departments this employee is a sub-admin of (not archived). */
  managedDepartmentIds: readonly string[];
}

/**
 * A one-to-one message may be sent between two active people when:
 * - one of them is the owner (the owner chats with everyone);
 * - they are in the same department;
 * - they are both in one project (a task of theirs is in it, or they run it as its sub-admin);
 * - one is a sub-admin of the other's department.
 * Phase 19: a client chats only with the owner (never with employees or other clients).
 */
export function mayDirect(a: ChatPerson, b: ChatPerson, shareProject: boolean): boolean {
  if (a.id === b.id) return false;
  if (a.status !== 'ACTIVE' || b.status !== 'ACTIVE') return false;
  if (a.role === 'OWNER' || b.role === 'OWNER') return true;
  if (a.role === 'CLIENT' || b.role === 'CLIENT') return false;
  if (a.departmentId !== null && a.departmentId === b.departmentId) return true;
  if (shareProject) return true;
  if (b.departmentId !== null && a.managedDepartmentIds.includes(b.departmentId)) return true;
  if (a.departmentId !== null && b.managedDepartmentIds.includes(a.departmentId)) return true;
  return false;
}

/** Why a one-to-one chat is read only for `viewer` (null: they may send). */
export function directReadOnlyReason(
  viewer: ChatPerson,
  other: ChatPerson | null,
  shareProject: boolean,
): string | null {
  if (other?.role === 'CLIENT' && other.status !== 'ACTIVE') {
    return 'This client account is closed.';
  }
  if (!other || other.status !== 'ACTIVE') return 'This person no longer works here.';
  return mayDirect(viewer, other, shareProject)
    ? null
    : 'You can no longer message this person (different department and no shared project).';
}

/** The two ids of a one-to-one chat in the stored order (`user_a_id` < `user_b_id`). */
export function directPair(x: string, y: string): [string, string] {
  const a = x.toLowerCase();
  const b = y.toLowerCase();
  return a < b ? [a, b] : [b, a];
}
