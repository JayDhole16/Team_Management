import type { Department, Employee, JobRole, LiveEmployee, UserStatus } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { listDepartments } from '../../api/departments';
import { listEmployees, reactivateEmployee } from '../../api/employees';
import { listJobRoles } from '../../api/jobRoles';
import { useLive } from '../../components/AlertViews';
import {
  Badge,
  Button,
  EmptyState,
  ErrorBox,
  Notice,
  PageHeader,
  SelectField,
  Spinner,
} from '../../components/ui';
import { departmentNameOf } from '../../lib/departments';
import { DEVICE_MODE_LABEL, roleLabel, WORK_TYPE_BADGE } from '../../lib/labels';
import { LIVE_STATUS } from '../../lib/liveStatus';
import { formatHours } from '../../lib/time';
import { AddEmployeeModal } from './AddEmployeeModal';

export function EmployeesPage() {
  const [roleId, setRoleId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [status, setStatus] = useState<UserStatus | ''>('ACTIVE');
  const [adding, setAdding] = useState(false);
  const roles = useQuery({ queryKey: ['job-roles'], queryFn: listJobRoles });
  const departments = useQuery({ queryKey: ['departments'], queryFn: listDepartments });
  const filter = {
    jobRoleId: roleId || undefined,
    departmentId: departmentId || undefined,
    status: status || undefined,
  };
  const removedOnly = status === 'DEACTIVATED';
  const employees = useQuery({
    queryKey: ['employees', filter],
    queryFn: () => listEmployees(filter),
  });
  // Hours and live status for everyone in one request (deactivated employees are not on it).
  const live = useLive();
  const liveById = new Map(live.data?.employees.map((e) => [e.userId, e]));

  return (
    <div>
      <PageHeader
        title="Team members"
        description="Everyone on the team: role, device, status and hours. Tap a name for details."
        actions={
          <>
            <Link
              to="/owner/invites"
              className="inline-flex min-h-11 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-medium"
            >
              Pending invites
            </Link>
            <Button onClick={() => setAdding(true)}>Add new team member</Button>
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:max-w-2xl md:grid-cols-3">
        <SelectField
          label="Department"
          value={departmentId}
          onChange={(e) => setDepartmentId(e.target.value)}
        >
          <option value="">All departments</option>
          {departments.data
            ?.filter((d) => !d.archived)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </SelectField>
        <SelectField label="Role" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
          <option value="">All roles</option>
          {roles.data?.map((role) => (
            <option key={role.id} value={role.id}>
              {role.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value as UserStatus | '')}
        >
          <option value="ACTIVE">Active</option>
          <option value="DEACTIVATED">Removed</option>
          <option value="">All</option>
        </SelectField>
      </div>
      {!removedOnly && (
        <Button variant="ghost" className="mb-2 -ml-2" onClick={() => setStatus('DEACTIVATED')}>
          Removed team members
        </Button>
      )}
      {employees.isPending && <Spinner label="Loading team members…" />}
      <ErrorBox error={employees.error ?? live.error ?? departments.error} />
      {removedOnly && employees.data && (
        <RemovedList
          employees={employees.data}
          roles={roles.data}
          departments={departments.data}
          onBack={() => setStatus('ACTIVE')}
        />
      )}
      {!removedOnly && employees.data?.length === 0 && (
        <EmptyState title="No team members here yet">
          Press &ldquo;Add new team member&rdquo; to create a code for a new person.
        </EmptyState>
      )}
      {!removedOnly && employees.data && employees.data.length > 0 && (
        <>
          {/* Phones: cards. */}
          <ul className="space-y-2 md:hidden">
            {employees.data.map((emp, i) => (
              <li key={emp.id}>
                <EmployeeCard
                  serial={i + 1}
                  employee={emp}
                  roles={roles.data}
                  departments={departments.data}
                  live={liveById.get(emp.id)}
                  loaded={live.data !== undefined}
                />
              </li>
            ))}
          </ul>
          {/* Wider screens: a table. */}
          <table className="hidden w-full overflow-hidden rounded-xl bg-white text-left text-sm shadow-sm md:table">
            <thead className="bg-gray-50 text-xs text-gray-600 uppercase">
              <tr>
                <th className="w-12 px-3 py-2">No.</th>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Department</th>
                <th className="px-3 py-2">Device</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Idle check</th>
                <th className="px-3 py-2">Today</th>
                <th className="px-3 py-2">This month</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {employees.data.map((emp, i) => (
                <tr key={emp.id} className="hover:bg-gray-50">
                  <td className="px-3 py-2 font-semibold text-gray-500 tabular-nums">{i + 1}.</td>
                  <td className="px-3 py-2">
                    <Link
                      to={`/owner/employees/${emp.id}`}
                      className="font-medium text-blue-800 underline-offset-2 hover:underline"
                    >
                      {emp.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{roleLabel(roles.data, emp.jobRoleId)}</td>
                  <td className="px-3 py-2">
                    {departmentNameOf(emp.jobRoleId, roles.data, departments.data)}
                  </td>
                  <td className="px-3 py-2">
                    <DeviceText emp={emp} />
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge status={emp.status} live={liveById.get(emp.id)} />
                  </td>
                  <td className="px-3 py-2">
                    {emp.workType === 'FIELD' ? '—' : `every ${emp.idleIntervalMin} min`}
                  </td>
                  <td className="px-3 py-2">
                    {hoursText(liveById.get(emp.id), 'todaySec', live.data !== undefined)}
                  </td>
                  <td className="px-3 py-2">
                    {hoursText(liveById.get(emp.id), 'monthSec', live.data !== undefined)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <AddEmployeeModal open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

/** The device, or none for a field worker, with a Field / Freelancer badge (Phase 15). */
function DeviceText({ emp }: { emp: Employee }) {
  const badge = WORK_TYPE_BADGE[emp.workType];
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {emp.workType === 'FIELD'
        ? 'No computer'
        : emp.deviceMode
          ? DEVICE_MODE_LABEL[emp.deviceMode]
          : '—'}
      {badge && <Badge tone="grey">{badge}</Badge>}
    </span>
  );
}

/** Removed, or (active) the live status: Working, Idle, On break, Offline. */
export function StatusBadge({
  status,
  live,
}: {
  status: UserStatus;
  live?: LiveEmployee | undefined;
}) {
  if (status !== 'ACTIVE') return <Badge tone="grey">Removed</Badge>;
  if (!live) return <Badge tone="green">Active</Badge>;
  const s = LIVE_STATUS[live.status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

/** Hours from the live board; '—' for someone not on it (deactivated). */
function hoursText(
  live: LiveEmployee | undefined,
  field: 'todaySec' | 'monthSec',
  loaded: boolean,
) {
  if (!loaded) return '…';
  return live ? formatHours(live[field]) : '—';
}

function EmployeeCard({
  serial,
  employee,
  roles,
  departments,
  live,
  loaded,
}: {
  serial: number;
  employee: Employee;
  roles: JobRole[] | undefined;
  departments: Department[] | undefined;
  live: LiveEmployee | undefined;
  loaded: boolean;
}) {
  return (
    <Link
      to={`/owner/employees/${employee.id}`}
      className="block rounded-xl border border-gray-200 bg-white p-3 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 font-medium text-gray-900">
          <span className="text-sm font-semibold text-gray-500 tabular-nums">{serial}.</span>
          <span className="break-words">{employee.name}</span>
        </span>
        <StatusBadge status={employee.status} live={live} />
      </div>
      <p className="mt-1 text-sm text-gray-600">
        {roleLabel(roles, employee.jobRoleId)} ·{' '}
        {departmentNameOf(employee.jobRoleId, roles, departments)} · <DeviceText emp={employee} />
      </p>
      <p className="mt-1 text-sm text-gray-800">
        Today {hoursText(live, 'todaySec', loaded)} · Month {hoursText(live, 'monthSec', loaded)}
      </p>
    </Link>
  );
}

/** Phase 13: "Remove employee" hides people from every list; they are kept here. */
function RemovedList({
  employees,
  roles,
  departments,
  onBack,
}: {
  employees: Employee[];
  roles: JobRole[] | undefined;
  departments: Department[] | undefined;
  onBack: () => void;
}) {
  const queryClient = useQueryClient();
  const [broughtBack, setBroughtBack] = useState<string | null>(null);
  const restore = useMutation({
    mutationFn: (emp: Employee) => reactivateEmployee(emp.id),
    onSuccess: async (emp) => {
      setBroughtBack(emp.name);
      queryClient.setQueryData(['employee', emp.id], emp);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['employees'] }),
        queryClient.invalidateQueries({ queryKey: ['live'] }),
        queryClient.invalidateQueries({ queryKey: ['departments'] }),
      ]);
    },
  });
  return (
    <section className="space-y-2" aria-labelledby="removed-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="removed-heading" className="font-semibold">
          Removed team members
        </h2>
        <Button variant="ghost" onClick={onBack}>
          Show active team members
        </Button>
      </div>
      {broughtBack && (
        <Notice tone="green">
          {broughtBack} is back and can log in again. Their face scan was deleted when they were
          removed: open their page and issue a face re-scan code.
        </Notice>
      )}
      <ErrorBox error={restore.error} />
      {employees.length === 0 && (
        <EmptyState title="No removed team members">
          Team members you remove are listed here. Their hours and history are kept.
        </EmptyState>
      )}
      <ul className="space-y-2">
        {employees.map((emp) => (
          <li
            key={emp.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white p-3 shadow-sm"
          >
            <span className="min-w-0">
              <Link
                to={`/owner/employees/${emp.id}`}
                className="font-medium break-words text-blue-800 underline-offset-2 hover:underline"
              >
                {emp.name}
              </Link>
              <span className="block text-sm text-gray-600">
                {roleLabel(roles, emp.jobRoleId)} ·{' '}
                {departmentNameOf(emp.jobRoleId, roles, departments)}
              </span>
            </span>
            <Button
              variant="secondary"
              loading={restore.isPending && restore.variables.id === emp.id}
              disabled={restore.isPending}
              onClick={() => restore.mutate(emp)}
            >
              Bring back
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
