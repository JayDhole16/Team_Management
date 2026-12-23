import { FULL_TIME, type DeviceMode, type WorkSchedule, type WorkType } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { createClientInvite, createInvite, revokeCode } from '../../api/codes';
import { listJobRoles } from '../../api/jobRoles';
import { CodePanel } from '../../components/CodePanel';
import { ScheduleFields } from '../../components/ScheduleFields';
import { Button, ErrorBox, Field, Modal, SelectField } from '../../components/ui';
import { DEVICE_MODE_LABEL, WORK_TYPE_HELP, WORK_TYPE_LABEL } from '../../lib/labels';
import { parseKmRate, parseSalary } from '../../lib/salary';

const DEVICE_HELP: Record<DeviceMode, string> = {
  COMPANY_MACBOOK:
    'Once an admin has set up the MacBook, only approved apps and websites work on it during work sessions.',
  PERSONAL:
    'Their own laptop. Restricted only during work sessions, and only if you turn on Own laptops on the Access rules page.',
};

const WORK_TYPES: WorkType[] = ['OFFICE', 'FIELD', 'FREELANCER'];

/**
 * "Add new employee": the owner sets the work type (Office pre-selected), the device mode
 * (required, no default; not asked for a field worker, who has no desktop agent), an optional
 * job role (locked for the employee) and a note, then gets a one-time code. Since 2026-12-15 also
 * full time or part time (hours a day and the breaks) and an optional monthly salary (with the rate
 * per km for a field worker); a freelancer is paid per task, so neither is asked. The employee
 * never sees or sets these: they are copied from the code when the account is made.
 * Phase 19: "Who are you adding?" Employee or Client. A client gets a code with only a note; they
 * register without job role, device or face scan, and can only chat with the owner and send
 * project requests.
 */
export function AddEmployeeModal({
  open,
  onClose,
  initialWho = 'EMPLOYEE',
}: {
  open: boolean;
  onClose: () => void;
  /** Phase 19: the Clients page opens it on Client. */
  initialWho?: 'EMPLOYEE' | 'CLIENT';
}) {
  const queryClient = useQueryClient();
  const roles = useQuery({ queryKey: ['job-roles'], queryFn: listJobRoles, enabled: open });
  const [who, setWho] = useState<'EMPLOYEE' | 'CLIENT'>(initialWho);
  const [workType, setWorkType] = useState<WorkType>('OFFICE');
  const [deviceMode, setDeviceMode] = useState<DeviceMode | null>(null);
  const needsDevice = workType !== 'FIELD';
  const [roleId, setRoleId] = useState('');
  const [note, setNote] = useState('');
  const [schedule, setSchedule] = useState<WorkSchedule>(FULL_TIME);
  const [salaryText, setSalaryText] = useState('');
  const [rateText, setRateText] = useState('');
  const paid = workType !== 'FREELANCER';
  const salary = parseSalary(salaryText);
  const rate = parseKmRate(rateText);
  // A field worker's salary needs a rate (0 if none), as on the Salary card.
  const rateNeeded = workType === 'FIELD' && salary.ok && salary.rupees !== null;
  const [showError, setShowError] = useState(false);
  // gcTime 0: the plain code is not kept in the mutation cache after this modal closes.
  const invite = useMutation({ mutationFn: createInvite, gcTime: 0 });
  const clientInvite = useMutation({ mutationFn: createClientInvite, gcTime: 0 });
  const created = invite.data ?? clientInvite.data;
  const pending = invite.isPending || clientInvite.isPending;

  function close() {
    // The code is being created: closing now would leave a live code nobody saw.
    if (pending) return;
    invite.reset();
    clientInvite.reset();
    setWho(initialWho);
    setWorkType('OFFICE');
    setDeviceMode(null);
    setRoleId('');
    setNote('');
    setSchedule(FULL_TIME);
    setSalaryText('');
    setRateText('');
    setShowError(false);
    void queryClient.invalidateQueries({ queryKey: ['codes'] });
    onClose();
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (who === 'CLIENT') {
      clientInvite.mutate(note.trim() ? { note: note.trim() } : {});
      return;
    }
    if ((needsDevice && !deviceMode) || (paid && !salary.ok) || (rateNeeded && !rate.ok)) {
      setShowError(true);
      return;
    }
    invite.mutate({
      workType,
      ...(needsDevice && deviceMode ? { deviceMode } : {}),
      ...(paid ? { schedule } : {}),
      ...(paid && salary.ok && salary.rupees !== null ? { monthlySalary: salary.rupees } : {}),
      ...(rateNeeded && rate.ok ? { kmRatePaise: rate.paise } : {}),
      ...(roleId ? { presetJobRoleId: roleId } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  }

  return (
    <Modal
      open={open}
      title={who === 'CLIENT' ? 'Add new client' : 'Add new team member'}
      onClose={close}
    >
      {created ? (
        <CodePanel created={created} onRevoke={() => revokeCode(created.id)} onDone={close} />
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-gray-800">Who are you adding?</legend>
            {(
              [
                [
                  'EMPLOYEE',
                  'Team member',
                  'Works for Leaders Key: hours, tasks and the rules below.',
                ],
                [
                  'CLIENT',
                  'Client',
                  'A customer: sends you project requests, sees their status and % done, and chats only with you. Not tracked.',
                ],
              ] as const
            ).map(([value, label, help]) => (
              <label
                key={value}
                className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 ${who === value ? 'border-blue-600 bg-blue-50' : 'border-gray-300'}`}
              >
                <input
                  type="radio"
                  name="who"
                  className="mt-1 h-5 w-5"
                  checked={who === value}
                  onChange={() => setWho(value)}
                />
                <span>
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="block text-xs text-gray-600">{help}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {who === 'EMPLOYEE' && (
            <>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-gray-800">Work type</legend>
                {WORK_TYPES.map((type) => (
                  <label
                    key={type}
                    className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 ${workType === type ? 'border-blue-600 bg-blue-50' : 'border-gray-300'}`}
                  >
                    <input
                      type="radio"
                      name="workType"
                      className="mt-1 h-5 w-5"
                      checked={workType === type}
                      onChange={() => setWorkType(type)}
                    />
                    <span>
                      <span className="block text-sm font-medium">{WORK_TYPE_LABEL[type]}</span>
                      <span className="block text-xs text-gray-600">{WORK_TYPE_HELP[type]}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {needsDevice && (
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-gray-800">
                    Device type (required)
                  </legend>
                  {(Object.keys(DEVICE_MODE_LABEL) as DeviceMode[]).map((mode) => (
                    <label
                      key={mode}
                      className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 ${deviceMode === mode ? 'border-blue-600 bg-blue-50' : 'border-gray-300'}`}
                    >
                      <input
                        type="radio"
                        name="deviceMode"
                        className="mt-1 h-5 w-5"
                        checked={deviceMode === mode}
                        onChange={() => setDeviceMode(mode)}
                      />
                      <span>
                        <span className="block text-sm font-medium">{DEVICE_MODE_LABEL[mode]}</span>
                        <span className="block text-xs text-gray-600">{DEVICE_HELP[mode]}</span>
                      </span>
                    </label>
                  ))}
                  {showError && !deviceMode && (
                    <p className="text-sm text-red-700">Choose the device type.</p>
                  )}
                  {workType === 'FREELANCER' && (
                    <p className="text-xs text-gray-600">
                      For a freelancer nothing is blocked on either device type.
                    </p>
                  )}
                </fieldset>
              )}
              {paid && (
                <ScheduleFields name="inviteSchedule" value={schedule} onChange={setSchedule} />
              )}
              {paid && (
                <Field
                  label="Monthly salary (₹, optional)"
                  inputMode="numeric"
                  placeholder="e.g. 25,000"
                  value={salaryText}
                  onChange={(e) => setSalaryText(e.target.value)}
                  error={showError && !salary.ok ? 'Whole rupees, up to ₹1,00,00,000' : undefined}
                  hint="Only you see this. Empty: set it later on their page (no slip until then)."
                />
              )}
              {rateNeeded && (
                <Field
                  label="Travelling allowance per km (₹)"
                  inputMode="decimal"
                  placeholder="e.g. 3.50"
                  value={rateText}
                  onChange={(e) => setRateText(e.target.value)}
                  error={
                    showError && !rate.ok
                      ? rateText.trim() === ''
                        ? 'Enter the rate per km (0 if none)'
                        : 'Use a number like 3.50 (at most ₹1,000)'
                      : undefined
                  }
                  hint="Paid on top of the salary for straight-line km (as on Field visits)."
                />
              )}
              <SelectField
                label="Job role (optional)"
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                hint="If you choose one, the team member cannot change it."
              >
                <option value="">Team member chooses</option>
                {roles.data?.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.label}
                  </option>
                ))}
              </SelectField>
            </>
          )}
          <Field
            label="Note (optional)"
            maxLength={120}
            placeholder={who === 'CLIENT' ? 'e.g. Anita, Acme Pvt Ltd' : 'e.g. Rahul, video editor'}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            hint="Only you see this, in the Invites list."
          />
          <ErrorBox error={invite.error ?? clientInvite.error} />
          <Button type="submit" className="w-full" loading={pending}>
            Generate code
          </Button>
        </form>
      )}
    </Modal>
  );
}
