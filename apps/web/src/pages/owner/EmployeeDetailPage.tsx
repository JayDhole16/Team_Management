import {
  IDLE_INTERVAL_MAX,
  IDLE_INTERVAL_MIN,
  RESTRICTION_SCOPE_LABELS,
  RESTRICTION_STATE_LABELS,
  scheduleLabel,
  type CodeCreated,
  type Department,
  type DeviceView,
  type DeviceMode,
  type Employee,
  type EmployeePatchBody,
  type JobRole,
  type WorkSchedule,
  type WorkType,
} from '@lk/shared';
import { buildEmployeePatch } from './employeePatch';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { createFaceRescanCode, createPasswordResetCode, revokeCode } from '../../api/codes';
import {
  deactivateEmployee,
  fetchEmployeePhoto,
  getEmployee,
  listEmployeeDevices,
  reactivateEmployee,
  updateEmployee,
} from '../../api/employees';
import { listAlerts } from '../../api/alerts';
import { serverNow } from '../../api/clock';
import { getFieldVisits } from '../../api/field';
import { listDepartments, setSubAdminDepartments } from '../../api/departments';
import { listJobRoles } from '../../api/jobRoles';
import { AlertCard, useLive } from '../../components/AlertViews';
import { ALERTS_KEY } from '../../realtime/effects';
import { listTasks } from '../../api/tasks';
import { listUpdates } from '../../api/updates';
import { InboxLink, RecentUpdates } from '../../components/UpdateViews';
import { TaskPriceTime, TaskStatusBadge } from '../../components/TaskViews';
import { sortTasks } from '../../lib/tasks';
import { CodePanel } from '../../components/CodePanel';
import { ScheduleFields } from '../../components/ScheduleFields';
import { UserHoursCard } from '../../components/HoursViews';
import { PaidLeaveCard } from '../../components/PaidLeaveCard';
import { SalaryCard } from '../../components/SalaryCard';
import {
  Button,
  Card,
  ErrorBox,
  Field,
  Modal,
  Notice,
  PageHeader,
  SelectField,
  Spinner,
} from '../../components/ui';
import { departmentNameOf, sameIds, subAdminChoices, toggleId } from '../../lib/departments';
import { DEVICE_MODE_LABEL, roleLabel, WORK_TYPE_HELP, WORK_TYPE_LABEL } from '../../lib/labels';
import { formatDateTime, formatDay, formatMonth, istMonth } from '../../lib/time';
import { NoDepartmentsNotice } from './DepartmentsPage';
import { StatusBadge } from './EmployeesPage';

export function EmployeeDetailPage() {
  const { id = '' } = useParams();
  const employee = useQuery({ queryKey: ['employee', id], queryFn: () => getEmployee(id) });
  const roles = useQuery({ queryKey: ['job-roles'], queryFn: listJobRoles });
  const departments = useQuery({ queryKey: ['departments'], queryFn: listDepartments });
  const live = useLive().data?.employees.find((e) => e.userId === id);

  if (employee.isPending) return <Spinner label="Loading…" />;
  if (!employee.data) return <ErrorBox error={employee.error} />;
  const emp = employee.data;

  return (
    <div className="space-y-4">
      <Link
        to="/owner/employees"
        className="inline-flex min-h-11 items-center text-sm text-blue-800"
      >
        ‹ All team members
      </Link>
      <PageHeader title={emp.name} actions={<StatusBadge status={emp.status} live={live} />} />
      <Profile emp={emp} roles={roles.data} departments={departments.data} />
      <UserHoursCard userId={emp.id} />
      {emp.workType === 'FIELD' && <FieldVisitsCard userId={emp.id} />}
      {emp.workType !== 'FREELANCER' && (
        <PaidLeaveCard userId={emp.id} canAdd={emp.status === 'ACTIVE'} />
      )}
      {/* Phase 17: also for a removed team member (their last month is still paid). */}
      <SalaryCard userId={emp.id} workType={emp.workType} />
      <Tasks userId={emp.id} />
      <Updates userId={emp.id} />
      <IdleEvents userId={emp.id} />
      <Devices userId={emp.id} companyMac={emp.deviceMode === 'COMPANY_MACBOOK'} />
      <TamperEvents userId={emp.id} />
      {emp.status === 'ACTIVE' && <Settings key={emp.id} emp={emp} roles={roles.data ?? []} />}
      {emp.status === 'ACTIVE' && (
        <SubAdminAccess
          key={`sub-admin:${emp.id}`}
          emp={emp}
          departments={departments.data}
          error={departments.error}
        />
      )}
      <Actions emp={emp} />
    </div>
  );
}

function Profile({
  emp,
  roles,
  departments,
}: {
  emp: Employee;
  roles: JobRole[] | undefined;
  departments: Department[] | undefined;
}) {
  const rows: [string, string][] = [
    ['Email', emp.email],
    ['Phone', emp.phone ?? '—'],
    [
      'Emergency contact',
      [emp.emergencyContactName, emp.emergencyContactPhone].filter(Boolean).join(', ') || '—',
    ],
    ['Job role', roleLabel(roles, emp.jobRoleId)],
    ['Department', departmentNameOf(emp.jobRoleId, roles, departments)],
    ['Work type', WORK_TYPE_LABEL[emp.workType]],
    ...(emp.workType === 'FREELANCER'
      ? []
      : ([['Hours', scheduleLabel(emp.schedule)]] as [string, string][])),
    // A field worker has no desktop agent: no device and no idle checks.
    ...(emp.workType === 'FIELD'
      ? ([
          ['Device type', 'None (the website on their phone)'],
          ['Idle check', 'None (field worker)'],
        ] as [string, string][])
      : ([
          ['Device type', emp.deviceMode ? DEVICE_MODE_LABEL[emp.deviceMode] : '—'],
          ['Idle check', `every ${emp.idleIntervalMin} min`],
        ] as [string, string][])),
    ['Joined', formatDay(emp.joiningDate)],
    ['Face scan', faceScanText(emp)],
  ];
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Profile</h2>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        {emp.hasProfilePhoto && <ProfilePhoto emp={emp} />}
        <dl className="grid flex-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-gray-600">{label}</dt>
              <dd className={`break-words text-gray-900 ${label === 'Email' ? 'normal-case' : ''}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

/** A field worker's visits this month, with the link to the full Field visits page. */
function FieldVisitsCard({ userId }: { userId: string }) {
  const month = istMonth(serverNow());
  const visits = useQuery({
    queryKey: ['field-visits', userId, month],
    queryFn: () => getFieldVisits({ userId, month }),
  });
  const checkIns =
    visits.data?.days.reduce(
      (n, day) => n + day.points.filter((p) => p.kind === 'CHECK_IN').length,
      0,
    ) ?? 0;
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Field visits</h2>
      <ErrorBox error={visits.error} />
      {visits.data && (
        <p className="text-sm text-gray-800">
          {formatMonth(month)}: {visits.data.days.length} days, {checkIns} check-ins,{' '}
          {visits.data.totalKm.toFixed(1)} km (straight line).
        </p>
      )}
      <Link
        to={`/owner/field-visits?employeeId=${encodeURIComponent(userId)}&month=${month}`}
        className="inline-flex min-h-11 items-center text-sm font-medium text-blue-800 underline"
      >
        Open Field visits
      </Link>
    </Card>
  );
}

function faceScanText(emp: Employee): string {
  if (!emp.faceEnrolled) return 'Not enrolled yet (issue a face re-scan code)';
  const when = emp.faceEnrolledAt ? ` on ${formatDateTime(emp.faceEnrolledAt)}` : '';
  return emp.faceModelCurrent
    ? `Enrolled${when}`
    : `Enrolled${when} with an older app version: issue a face re-scan code`;
}

/**
 * The one stored image (PRD Q13), so the owner can check who registered. Fetched with the
 * owner's token into memory and shown from a temporary URL that is dropped on leaving.
 */
function ProfilePhoto({ emp }: { emp: Employee }) {
  const photo = useQuery({
    queryKey: ['employee-photo', emp.id, emp.faceEnrolledAt],
    queryFn: () => fetchEmployeePhoto(emp.id),
    staleTime: Infinity,
    gcTime: 0,
  });
  // The temporary URL is made and dropped by the same effect, so it is never shown revoked.
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = imgRef.current;
    if (!photo.data || !img) return;
    const url = URL.createObjectURL(photo.data);
    img.src = url;
    return () => {
      img.removeAttribute('src');
      URL.revokeObjectURL(url);
    };
  }, [photo.data]);
  if (photo.isError) return <p className="text-sm text-gray-600">Photo could not be loaded.</p>;
  return photo.data ? (
    <img
      ref={imgRef}
      alt={`Profile photo of ${emp.name}`}
      className="h-32 w-32 shrink-0 rounded-xl border border-gray-200 object-cover"
      data-testid="employee-photo"
    />
  ) : (
    <div className="h-32 w-32 shrink-0 animate-pulse rounded-xl bg-gray-100" aria-hidden />
  );
}

/** Failed idle checks of this employee, with reasons (docs/SCREENS.md, employee page). */
function IdleEvents({ userId }: { userId: string }) {
  const events = useQuery({
    queryKey: [ALERTS_KEY[0], 'employee', userId],
    queryFn: () => listAlerts({ employeeId: userId, kind: 'IDLE', limit: 5 }),
  });
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Idle events</h2>
      <ErrorBox error={events.error} />
      {events.data?.items.length === 0 && (
        <p className="text-sm text-gray-600">No failed idle checks.</p>
      )}
      <ul className="space-y-2">
        {events.data?.items.map((a) => (
          <li key={a.id}>
            <AlertCard alert={a} />
          </li>
        ))}
      </ul>
      {events.data && events.data.items.length > 0 && (
        <Link
          to={`/owner/alerts?show=all&employeeId=${userId}`}
          className="inline-flex min-h-11 items-center text-sm text-blue-800"
        >
          See all alerts for this team member
        </Link>
      )}
    </Card>
  );
}

const OS_LABEL: Record<string, string> = { macos: 'macOS', windows: 'Windows' };

/** The employee's desktop agents (docs/SCREENS.md, employee page, "Device info"). */
function Devices({ userId, companyMac }: { userId: string; companyMac: boolean }) {
  const devices = useQuery({
    queryKey: ['employee-devices', userId],
    queryFn: () => listEmployeeDevices(userId),
    refetchInterval: 60_000,
  });
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Device info</h2>
      <ErrorBox error={devices.error} />
      {devices.data?.length === 0 && (
        <p className="text-sm text-gray-600">
          The desktop agent has not been signed in on any computer yet.
        </p>
      )}
      <ul className="space-y-2">
        {devices.data?.map((d) => (
          <li key={d.id} className="rounded-md border border-gray-200 p-3 text-sm">
            <p className="font-medium break-words">
              {d.hostname} · {OS_LABEL[d.os] ?? d.os}
              {d.osVersion ? ` ${d.osVersion}` : ''}
            </p>
            <p className="text-gray-600">
              Agent {d.agentVersion} ·{' '}
              {d.lastSeenAt ? `last seen ${formatDateTime(d.lastSeenAt)}` : 'never seen'} ·{' '}
              {d.signedIn ? 'signed in' : 'signed out'}
            </p>
            <RestrictedLine device={d} companyMac={companyMac} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/**
 * Shown once the agent has reported on restricted mode, labelled company MacBook or own laptop
 * (Phase 10b). "Not used" is shown only for company MacBook employees (a Mac not set up).
 */
function RestrictedLine({ device, companyMac }: { device: DeviceView; companyMac: boolean }) {
  if (device.restrictionState === null) return null;
  if (!companyMac && device.restrictionState === 'NOT_APPLICABLE' && !device.companySetup) {
    return null;
  }
  const scope = device.restrictionScope;
  const setup =
    scope === 'OWN' || device.companySetup === null
      ? null
      : device.companySetup
        ? 'company MacBook setup done'
        : 'no company MacBook setup';
  return (
    <p className="text-gray-700" data-testid="restricted-line">
      Restricted mode{scope ? ` (${RESTRICTION_SCOPE_LABELS[scope]})` : ''}:{' '}
      {RESTRICTION_STATE_LABELS[device.restrictionState]}
      {setup ? ` · ${setup}` : ''}
      {device.restrictionReportedAt
        ? ` · reported ${formatDateTime(device.restrictionReportedAt)}`
        : ''}
    </p>
  );
}

/** Restricted-mode alerts of this employee (tamper and device mismatch). */
function TamperEvents({ userId }: { userId: string }) {
  const events = useQuery({
    queryKey: [ALERTS_KEY[0], 'employee-tamper', userId],
    queryFn: () => listAlerts({ employeeId: userId, kind: 'TAMPER', limit: 5 }),
  });
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Restricted mode alerts</h2>
      <ErrorBox error={events.error} />
      {events.data?.items.length === 0 && (
        <p className="text-sm text-gray-600">No restricted-mode problems.</p>
      )}
      <ul className="space-y-2">
        {events.data?.items.map((a) => (
          <li key={a.id}>
            <AlertCard alert={a} />
          </li>
        ))}
      </ul>
      <Link
        to="/owner/access-rules"
        className="inline-flex min-h-11 items-center text-sm text-blue-800"
      >
        Access rules
      </Link>
    </Card>
  );
}

function Tasks({ userId }: { userId: string }) {
  const tasks = useQuery({
    queryKey: ['tasks', { assigneeId: userId }],
    queryFn: () => listTasks({ assigneeId: userId }),
  });
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Tasks</h2>
      {tasks.isPending && <Spinner label="Loading tasks…" />}
      <ErrorBox error={tasks.error} />
      {tasks.data?.length === 0 && <p className="text-sm text-gray-600">No tasks sent yet.</p>}
      {tasks.data && tasks.data.length > 0 && (
        <ul className="divide-y divide-gray-100">
          {sortTasks(tasks.data).map((task) => (
            <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 break-words">
                <span className="block text-sm font-medium">{task.title}</span>
                <span className="block text-xs text-gray-600">
                  {task.project?.title ?? 'Direct task'}
                </span>
                {/* Phase 15: the price (owner only) and the hours of a freelancer's task. */}
                <TaskPriceTime price={task.price} trackedMs={task.trackedMs} />
              </div>
              <TaskStatusBadge status={task.status} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Updates({ userId }: { userId: string }) {
  const updates = useQuery({
    queryKey: ['updates', 'employee', userId],
    queryFn: () => listUpdates({ employeeId: userId, limit: 5 }),
  });
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Updates</h2>
      {updates.isPending && <Spinner label="Loading updates…" />}
      <ErrorBox error={updates.error} />
      {updates.data?.items.length === 0 && <p className="text-sm text-gray-600">No updates yet.</p>}
      {updates.data && updates.data.items.length > 0 && (
        <>
          <RecentUpdates updates={updates.data.items} showName={false} />
          <InboxLink employeeId={userId}>See all updates</InboxLink>
        </>
      )}
    </Card>
  );
}

function Settings({ emp, roles }: { emp: Employee; roles: JobRole[] }) {
  const queryClient = useQueryClient();
  const [jobRoleId, setJobRoleId] = useState(emp.jobRoleId ?? '');
  const [workType, setWorkType] = useState<WorkType>(emp.workType);
  const [deviceMode, setDeviceMode] = useState<DeviceMode | ''>(emp.deviceMode ?? '');
  const [idle, setIdle] = useState(String(emp.idleIntervalMin));
  const [joiningDate, setJoiningDate] = useState(emp.joiningDate);
  const [schedule, setSchedule] = useState<WorkSchedule>(emp.schedule);
  const [idleError, setIdleError] = useState<string | undefined>();
  const [noChanges, setNoChanges] = useState(false);
  const save = useMutation({
    mutationFn: (body: EmployeePatchBody) => updateEmployee(emp.id, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(['employee', emp.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['employees'] });
      // A new job role can mean a new department (its employee count).
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
    },
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const result = buildEmployeePatch(emp, {
      jobRoleId,
      workType,
      deviceMode,
      idle,
      joiningDate,
      schedule,
    });
    if (!result.ok) {
      setIdleError(result.idleError);
      return;
    }
    setIdleError(undefined);
    if (Object.keys(result.body).length === 0) {
      setNoChanges(true);
      return;
    }
    if (
      result.body.workType === 'FIELD' &&
      !window.confirm(
        `Make ${emp.name} a field worker? Their desktop agent signs out now and they work from the website on their phone. Their location is saved at Start day, check-ins and End day.`,
      )
    ) {
      return;
    }
    if (
      result.body.deviceMode === 'COMPANY_MACBOOK' &&
      !window.confirm(
        `Mark this as a Company MacBook? Once the MacBook is set up for restricted mode, only the apps and websites on the Access rules page will work on ${emp.name}'s MacBook.`,
      )
    ) {
      return;
    }
    save.mutate(result.body);
  }

  /** Editing again hides an old "Saved." or "No changes" message. */
  const edited =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setNoChanges(false);
      save.reset();
    };

  return (
    <Card>
      <h2 className="mb-2 font-semibold">Settings</h2>
      <form onSubmit={onSubmit} className="grid gap-4 md:grid-cols-2" noValidate>
        <SelectField
          label="Job role"
          value={jobRoleId}
          onChange={(e) => edited(setJobRoleId)(e.target.value)}
        >
          <option value="">No role</option>
          {roles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Work type"
          value={workType}
          onChange={(e) => edited(setWorkType)(e.target.value as WorkType)}
          hint={`${WORK_TYPE_HELP[workType]} You can change it while they are not working.`}
        >
          {(Object.keys(WORK_TYPE_LABEL) as WorkType[]).map((type) => (
            <option key={type} value={type}>
              {WORK_TYPE_LABEL[type]}
            </option>
          ))}
        </SelectField>
        {workType !== 'FIELD' && (
          <SelectField
            label="Device type"
            value={deviceMode}
            onChange={(e) => edited(setDeviceMode)(e.target.value as DeviceMode)}
            hint={
              workType === 'FREELANCER'
                ? 'Nothing is blocked for a freelancer on either device type.'
                : 'A Company MacBook is restricted once an admin has set it up. Own laptops follow the Own laptops switch on Access rules (On unless you turn it off).'
            }
          >
            {(Object.keys(DEVICE_MODE_LABEL) as DeviceMode[]).map((mode) => (
              <option key={mode} value={mode}>
                {DEVICE_MODE_LABEL[mode]}
              </option>
            ))}
          </SelectField>
        )}
        <Field
          label="Idle check every (minutes)"
          type="number"
          inputMode="numeric"
          min={IDLE_INTERVAL_MIN}
          max={IDLE_INTERVAL_MAX}
          value={idle}
          error={idleError}
          onChange={(e) => edited(setIdle)(e.target.value)}
        />
        <Field
          label="Joining date"
          type="date"
          value={joiningDate}
          onChange={(e) => edited(setJoiningDate)(e.target.value)}
        />
        {workType !== 'FREELANCER' && (
          <div className="space-y-1 md:col-span-2">
            <ScheduleFields
              name={`schedule-${emp.id}`}
              value={schedule}
              onChange={edited(setSchedule)}
            />
            <p className="text-xs text-gray-600">
              A change counts from now (today's breaks and alerts too). Salary drafts use it when
              they are made or recalculated.
            </p>
          </div>
        )}
        <div className="space-y-2 md:col-span-2">
          <ErrorBox error={save.error} />
          {save.isSuccess && <Notice tone="green">Saved.</Notice>}
          {noChanges && <Notice>Nothing has changed.</Notice>}
          <Button type="submit" loading={save.isPending}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Actions({ emp }: { emp: Employee }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState<CodeCreated | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  }

  const refresh = (updated: Employee) => {
    queryClient.setQueryData(['employee', emp.id], updated);
    void queryClient.invalidateQueries({ queryKey: ['employees'] });
    // Removing closes the open work session.
    void queryClient.invalidateQueries({ queryKey: ['hours-today', emp.id] });
    void queryClient.invalidateQueries({ queryKey: ['hours-month', emp.id] });
    // Remove takes sub-admin access away and changes the department counts.
    void queryClient.invalidateQueries({ queryKey: ['departments'] });
  };

  const issue = (name: string, create: (id: string) => Promise<CodeCreated>) =>
    run(name, async () => setCode(await create(emp.id)));

  function remove() {
    const ok = window.confirm(
      `Remove ${emp.name}? They are signed out everywhere, their work session ends, their face scan is deleted and any sub-admin access is taken away. Their hours and history are kept, and you can bring them back from "Removed team members".`,
    );
    if (ok) void run('remove', async () => refresh(await deactivateEmployee(emp.id)));
  }

  return (
    <Card>
      <h2 className="mb-2 font-semibold">Actions</h2>
      <ErrorBox error={error} />
      {emp.status === 'ACTIVE' ? (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button
            variant="secondary"
            loading={busy === 'reset'}
            onClick={() => void issue('reset', createPasswordResetCode)}
          >
            Issue password-reset code
          </Button>
          <Button
            variant="secondary"
            loading={busy === 'rescan'}
            onClick={() => void issue('rescan', createFaceRescanCode)}
          >
            Issue face re-scan code
          </Button>
          <Button variant="danger" loading={busy === 'remove'} onClick={remove}>
            Remove team member
          </Button>
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          <p className="text-sm text-gray-700">
            Removed. Their hours and history are kept. If you bring them back they can log in again;
            their face scan was deleted, so also give them a face re-scan code (they enter it on
            their Profile page). Sub-admin access is not given back by itself.
          </p>
          <Button
            loading={busy === 'reactivate'}
            onClick={() =>
              void run('reactivate', async () => refresh(await reactivateEmployee(emp.id)))
            }
          >
            Bring back
          </Button>
        </div>
      )}
      <Modal open={code !== null} title="One-time code" onClose={() => setCode(null)}>
        {code && (
          <CodePanel
            created={code}
            onRevoke={() => revokeCode(code.id)}
            onDone={() => setCode(null)}
          />
        )}
      </Modal>
    </Card>
  );
}

/**
 * Phase 13: the departments this employee is a sub-admin of. Sub-admins see live status,
 * alerts and working hours of the employees in those departments; they cannot change
 * settings, see profile photos or add or remove employees.
 */
function SubAdminAccess({
  emp,
  departments,
  error,
}: {
  emp: Employee;
  departments: Department[] | undefined;
  error: unknown;
}) {
  const queryClient = useQueryClient();
  const [ticked, setTicked] = useState<string[]>(emp.managedDepartmentIds);
  const save = useMutation({
    mutationFn: () => setSubAdminDepartments(emp.id, ticked),
    onSuccess: (updated) => {
      setTicked(updated.managedDepartmentIds);
      queryClient.setQueryData(['employee', emp.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['departments'] });
    },
  });
  const choices = departments ? subAdminChoices(departments, emp.managedDepartmentIds) : [];
  const changed = !sameIds(ticked, emp.managedDepartmentIds);

  return (
    <Card>
      <h2 className="mb-1 font-semibold">Sub-admin access</h2>
      <p className="mb-3 text-sm text-gray-700">
        A sub-admin sees live status, alerts and working hours of the team members in the ticked
        departments. They cannot change settings, see profile photos or add or remove team members.
      </p>
      <ErrorBox error={error} />
      {departments && choices.length === 0 && <NoDepartmentsNotice />}
      {choices.length > 0 && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <fieldset className="space-y-1">
            <legend className="sr-only">Departments {emp.name} is a sub-admin of</legend>
            {choices.map((d) => (
              <label
                key={d.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-gray-50"
              >
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={ticked.includes(d.id)}
                  onChange={(e) => setTicked(toggleId(ticked, d.id, e.target.checked))}
                />
                <span className="break-words">
                  {d.name}
                  {d.archived && ' (archived: gives no access)'}
                </span>
              </label>
            ))}
          </fieldset>
          <ErrorBox error={save.error} />
          {save.isSuccess && !changed && (
            <Notice tone="green">
              Saved. {emp.name} sees the change at once (the page refreshes by itself).
            </Notice>
          )}
          <Button type="submit" loading={save.isPending} disabled={!changed}>
            Save sub-admin access
          </Button>
        </form>
      )}
    </Card>
  );
}
