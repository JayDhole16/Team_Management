import type { Department, JobRole } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  createDepartment,
  listDepartments,
  updateDepartment,
  updateJobRole,
} from '../../api/departments';
import { createJobRole, listJobRoles } from '../../api/jobRoles';
import { Icon } from '../../components/icons';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Notice,
  PageHeader,
  SelectField,
  Spinner,
} from '../../components/ui';
import { jobRoleKeyFrom, listNames, rolesIn } from '../../lib/departments';

const DEPARTMENTS_KEY = ['departments'] as const;
const JOB_ROLES_KEY = ['job-roles'] as const;

/**
 * Phase 13: departments group job roles; an employee's department follows from their job
 * role. Sub-admins are chosen on each employee's page ("Sub-admin access").
 */
export function DepartmentsPage() {
  const departments = useQuery({ queryKey: DEPARTMENTS_KEY, queryFn: listDepartments });
  const roles = useQuery({ queryKey: JOB_ROLES_KEY, queryFn: listJobRoles });
  const active = departments.data?.filter((d) => !d.archived) ?? [];
  const archived = departments.data?.filter((d) => d.archived) ?? [];
  const loose = roles.data ? rolesIn(roles.data, null) : [];

  return (
    <div className="space-y-4">
      <PageHeader title="Departments" />
      <p className="text-sm text-gray-700 md:max-w-2xl">
        Each job role belongs to a department, and a team member is in the department of their job
        role. Tap a department to see its job roles. To make someone a sub-admin of a department,
        open their page under Team members. A department can be removed once it has no job roles.
      </p>
      <AddDepartment />
      {(departments.isPending || roles.isPending) && <Spinner label="Loading departments…" />}
      <ErrorBox error={departments.error ?? roles.error} />
      {departments.data && roles.data && (
        <>
          {active.length === 0 && (
            <EmptyState title="No departments yet">Add the first one above.</EmptyState>
          )}
          <ol className="space-y-3">
            {active.map((d, i) => (
              <li key={d.id} data-testid="department-card">
                <DepartmentCard dept={d} serial={i + 1} roles={roles.data} departments={active} />
              </li>
            ))}
          </ol>
          {loose.length > 0 && (
            <Card className="space-y-2">
              <h2 className="font-semibold">Job roles without a department</h2>
              <p className="text-sm text-gray-700">
                Team members with these roles are in no department, so no sub-admin sees them.
              </p>
              <RoleList roles={loose} departments={active} />
            </Card>
          )}
          {archived.length > 0 && (
            <Card className="space-y-2">
              <h2 className="font-semibold">Removed departments</h2>
              <ul className="space-y-2">
                {archived.map((d) => (
                  <li key={d.id}>
                    <ArchivedRow dept={d} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function useRefreshDepartments() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: DEPARTMENTS_KEY }),
      queryClient.invalidateQueries({ queryKey: JOB_ROLES_KEY }),
      // The department column and filter on Team members.
      queryClient.invalidateQueries({ queryKey: ['employees'] }),
    ]);
}

function AddDepartment() {
  const refresh = useRefreshDepartments();
  const [name, setName] = useState('');
  const add = useMutation({
    mutationFn: () => createDepartment({ name: name.trim() }),
    onSuccess: async () => {
      setName('');
      await refresh();
    },
  });
  const tooShort = name.trim().length < 2;
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!tooShort) add.mutate();
  }
  return (
    <Card>
      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field
          label="New department"
          placeholder="For example: Field team"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          className="flex-1"
        />
        <Button type="submit" loading={add.isPending} disabled={tooShort}>
          Add department
        </Button>
      </form>
      <div className="mt-2">
        <ErrorBox error={add.error} />
      </div>
    </Card>
  );
}

function DepartmentCard({
  dept,
  serial,
  roles,
  departments,
}: {
  dept: Department;
  serial: number;
  roles: JobRole[];
  departments: Department[];
}) {
  const refresh = useRefreshDepartments();
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(dept.name);
  const rename = useMutation({
    mutationFn: () => updateDepartment(dept.id, { name: name.trim() }),
    onSuccess: async () => {
      setRenaming(false);
      await refresh();
    },
  });
  // "Remove" archives the department: it can be brought back from "Removed departments".
  const remove = useMutation({
    mutationFn: () => updateDepartment(dept.id, { archived: true }),
    onSuccess: refresh,
  });
  const own = rolesIn(roles, dept.id);
  const managers = dept.managers.map((m) => m.name);
  const panelId = `department-${dept.id}`;

  return (
    <Card className="space-y-3">
      <h2 className="text-gray-900">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 w-full items-center gap-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-sm font-bold text-blue-800">
            {serial}.
          </span>
          <span className="min-w-0 flex-1 font-semibold break-words">{dept.name}</span>
          <Icon
            name="chevronDown"
            className={`h-5 w-5 shrink-0 text-blue-700 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </h2>
      <p className="text-sm text-gray-600">
        {own.length === 1 ? '1 job role' : `${own.length} job roles`}
        {' · '}
        {dept.employeeCount === 1 ? '1 team member' : `${dept.employeeCount} team members`}
        {' · '}
        {managers.length > 0 ? `Sub-admin: ${listNames(managers)}` : 'No sub-admin'}
      </p>
      {open && (
        <div id={panelId} className="space-y-3 border-t border-gray-100 pt-3">
          {own.length === 0 ? (
            <p className="text-sm text-gray-600">No job roles yet.</p>
          ) : (
            <RoleList roles={own} departments={departments} />
          )}
          <AddJobRole departmentId={dept.id} />
          {renaming ? (
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim().length >= 2) rename.mutate();
              }}
            >
              <Field
                label="Department name"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                className="flex-1"
              />
              <div className="flex gap-2">
                <Button type="submit" loading={rename.isPending} disabled={name.trim().length < 2}>
                  Save
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setRenaming(false);
                    setName(dept.name);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
              <Button variant="secondary" onClick={() => setRenaming(true)}>
                Rename
              </Button>
              {/* Only an empty department: new team members could still pick its job roles. */}
              <Button
                variant="danger"
                loading={remove.isPending}
                disabled={own.length > 0}
                onClick={() => {
                  if (
                    window.confirm(
                      `Remove ${dept.name}? Its sub-admins lose access to it. You can bring it back later.`,
                    )
                  ) {
                    remove.mutate();
                  }
                }}
              >
                <Icon name="trash" className="h-4 w-4" />
                Remove department
              </Button>
              {own.length > 0 && (
                <p className="text-sm text-gray-600">
                  To remove it, first move its job roles to another department.
                </p>
              )}
            </div>
          )}
          <ErrorBox error={rename.error ?? remove.error} />
        </div>
      )}
    </Card>
  );
}

/** Each role with a "Department" select to move it (its employees move with it). */
function RoleList({ roles, departments }: { roles: JobRole[]; departments: Department[] }) {
  return (
    <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
      {roles.map((r) => (
        <li key={r.id} className="p-2">
          <MoveRole role={r} departments={departments} />
        </li>
      ))}
    </ul>
  );
}

function MoveRole({ role, departments }: { role: JobRole; departments: Department[] }) {
  const refresh = useRefreshDepartments();
  const move = useMutation({
    mutationFn: (departmentId: string | null) => updateJobRole(role.id, { departmentId }),
    onSuccess: refresh,
  });
  return (
    <div className="grid items-end gap-2 sm:grid-cols-[1fr_14rem]">
      <p className="flex min-h-11 items-center font-medium break-words text-gray-900">
        {role.label}
      </p>
      <SelectField
        label={`Department of ${role.label}`}
        value={role.departmentId ?? ''}
        disabled={move.isPending}
        onChange={(e) => move.mutate(e.target.value || null)}
      >
        {departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
        <option value="">No department</option>
      </SelectField>
      {move.error !== null && (
        <div className="sm:col-span-2">
          <ErrorBox error={move.error} />
        </div>
      )}
    </div>
  );
}

function AddJobRole({ departmentId }: { departmentId: string }) {
  const refresh = useRefreshDepartments();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState('');
  const key = jobRoleKeyFrom(label);
  const add = useMutation({
    mutationFn: () => createJobRole({ key, label: label.trim(), departmentId }),
    onSuccess: async () => {
      setLabel('');
      setOpen(false);
      await refresh();
    },
  });
  if (!open) {
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Add job role
      </Button>
    );
  }
  const invalid = label.trim().length >= 2 && key === '';
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (key) add.mutate();
      }}
    >
      <Field
        label="New job role"
        placeholder="For example: Video editor"
        value={label}
        maxLength={60}
        onChange={(e) => setLabel(e.target.value)}
        error={invalid ? 'Use English letters in the name.' : undefined}
        className="flex-1"
      />
      <div className="flex gap-2">
        <Button type="submit" loading={add.isPending} disabled={!key}>
          Add
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      {add.error !== null && <ErrorBox error={add.error} />}
    </form>
  );
}

function ArchivedRow({ dept }: { dept: Department }) {
  const refresh = useRefreshDepartments();
  const restore = useMutation({
    mutationFn: () => updateDepartment(dept.id, { archived: false }),
    onSuccess: refresh,
  });
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="flex items-center gap-2">
        <span className="break-words">{dept.name}</span>
        <Badge tone="grey">Removed</Badge>
      </span>
      <Button variant="secondary" loading={restore.isPending} onClick={() => restore.mutate()}>
        Bring back
      </Button>
      {restore.error !== null && (
        <div className="w-full">
          <ErrorBox error={restore.error} />
        </div>
      )}
    </div>
  );
}

/** Shown on a team member's page: why a department list may be empty. */
export function NoDepartmentsNotice() {
  return <Notice tone="grey">No departments yet. Add them on the Departments page first.</Notice>;
}
