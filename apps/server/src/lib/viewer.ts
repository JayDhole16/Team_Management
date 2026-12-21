/**
 * Phase 14: who is looking at projects and tasks, and so what they may see and change.
 * - owner: everything.
 * - manager (a sub-admin): their direct tasks, tasks assigned to them, tasks of employees in
 *   their departments, and every task of a project they run (`projects.manager_id`; tasks they
 *   wrote in a project follow the project, decided 2026-12-10). They send tasks only to
 *   themselves and to active employees of their departments.
 * - employee: their own tasks (the Completion page).
 * Kept here, outside the services, because the repositories build their scope filters from it.
 */
export type TaskViewer =
  | { kind: 'owner'; userId: string }
  | { kind: 'manager'; userId: string; departmentIds: readonly string[] }
  | { kind: 'employee'; userId: string };

/** The viewers of the project and task pages (routes allowed to `['OWNER', 'MANAGER']`). */
export type WorkViewer = Extract<TaskViewer, { kind: 'owner' | 'manager' }>;

/**
 * A task the owner has sent (to anyone, at any time) is edited only by the owner (2026-12-21).
 * A sub-admin may still pass it on; sending it again does not make it theirs.
 */
export function mayEditSentTask(viewer: TaskViewer, sentByOwner: boolean): boolean {
  return viewer.kind === 'owner' || (viewer.kind === 'manager' && !sentByOwner);
}

/** The sender's own words (a brief, a direct task's plain text): the owner and their writer only. */
export function mayReadOriginal(viewer: TaskViewer, createdById: string): boolean {
  return viewer.kind === 'owner' || viewer.userId === createdById;
}
