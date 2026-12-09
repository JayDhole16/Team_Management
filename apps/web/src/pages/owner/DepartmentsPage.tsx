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
        Each job role belongs to a department, and an employee is in the department of their job
        role. To make someone a sub-admin of a department, open their page under Employees. A
        department can be archived once it has no job roles.
      </p>
      <AddDepartment />
      {(departments.isPending || roles.isPending) && <Spinner label="Loading departments…" />}
      <ErrorBox error={departments.error ?? roles.error} />
      {departments.data && roles.data && (
        <>
          {active.length === 0 && (
            <EmptyState title="No departments yet">Add the first one above.</EmptyState>
          )}
          <ul className="grid gap-3 lg:grid-cols-2">
            {active.map((d) => (
              <li key={d.id} data-testid="department-card">
                <DepartmentCard dept={d} roles={roles.data} departments={active} />
              </li>
            ))}
          </ul>
          {loose.length > 0 && (
            <Card className="space-y-2">
              <h2 className="font-semibold">Job roles without a department</h2>
              <p className="text-sm text-gray-700">
                Employees with these roles are in no department, so no sub-admin sees them.
              </p>
              <RoleList roles={loose} departments={active} />
            </Card>
          )}
          {archived.length > 0 && (
            <Card className="space-y-2">
              <h2 className="font-semibold">Archived departments</h2>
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
      // The department column and filter on Employees.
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
  roles,
  departments,
}: {
  dept: Department;
  roles: JobRole[];
  departments: Department[];
}) {
  const refresh = useRefreshDepartments();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(dept.name);
  const rename = useMutation({
    mutationFn: () => updateDepartment(dept.id, { name: name.trim() }),
    onSuccess: async () => {
      setRenaming(false);
      await refresh();
    },
  });
  const archive = useMutation({
    mutationFn: () => updateDepartment(dept.id, { archived: true }),
    onSuccess: refresh,
  });
  const own = rolesIn(roles, dept.id);
  const managers = dept.managers.map((m) => m.name);

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold break-words text-gray-900">{dept.name}</h2>
          <p className="text-sm text-gray-600">
            {dept.employeeCount === 1 ? '1 employee' : `${dept.employeeCount} employees`}
            {' · '}
            {managers.length > 0 ? `Sub-admin: ${listNames(managers)}` : 'No sub-admin'}
          </p>
        </div>
        {!renaming && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setRenaming(true)}>
              Rename
            </Button>
            {/* Only an empty department: new employees could still pick its job roles. */}
            {own.length === 0 && (
              <Button
                variant="ghost"
                loading={archive.isPending}
                onClick={() => {
                  if (window.confirm(`Archive ${dept.name}? Its sub-admins lose access to it.`)) {
                    archive.mutate();
                  }
                }}
              >
                Archive
              </Button>
            )}
          </div>
        )}
      </div>
      {renaming && (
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
      )}
      <ErrorBox error={rename.error ?? archive.error} />
      {own.length === 0 ? (
        <p className="text-sm text-gray-600">No job roles yet.</p>
      ) : (
        <RoleList roles={own} departments={departments} />
      )}
      <AddJobRole departmentId={dept.id} />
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
        <Badge tone="grey">Archived</Badge>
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

/** Shown on an employee's page: why a department list may be empty. */
export function NoDepartmentsNotice() {
  return <Notice tone="grey">No departments yet. Add them on the Departments page first.</Notice>;
}
