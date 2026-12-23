import { PAY_LINE_MAX, type PayLineKind, type PaySlip } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  addPayLine,
  deleteSlip,
  fetchSlip,
  fetchSlipPdf,
  removePayLine,
  runSlipAction,
  type SlipAction,
} from '../../api/salary';
import { DownloadPdfButton, SlipBreakdown, SlipTitle } from '../../components/SalaryViews';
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
import { WORK_TYPE_LABEL } from '../../lib/labels';
import { formatRupees, parsePrice } from '../../lib/tasks';
import { formatDateTime } from '../../lib/time';
import { SALARY_KEY } from './SalaryPage';

type Confirm = 'publish' | 'unlock' | 'delete' | null;

const CONFIRM_TEXT: Record<
  Exclude<Confirm, null>,
  { title: string; body: string; button: string }
> = {
  publish: {
    title: 'Publish this slip?',
    body: 'The team member then sees it and can download the PDF. It is locked after that.',
    button: 'Publish',
  },
  unlock: {
    title: 'Unlock this slip to correct it?',
    body: 'Until you publish it again, the team member sees "being corrected" instead of the amounts and the PDF.',
    button: 'Unlock',
  },
  delete: {
    title: 'Delete this draft?',
    body: 'Its bonus and deduction lines are deleted too. "Recalculate all drafts" makes a new one while the person has a salary.',
    button: 'Delete draft',
  },
};

/** Phase 17, owner: one salary slip or freelancer statement. */
export function SalarySlipPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const key = [...SALARY_KEY, 'slip', id];
  const slip = useQuery({ queryKey: key, queryFn: () => fetchSlip(id) });
  const [confirm, setConfirm] = useState<Confirm>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: SALARY_KEY });
  const action = useMutation({
    mutationFn: (a: SlipAction) => runSlipAction(id, a),
    onSuccess: (s) => queryClient.setQueryData(key, s),
    onSettled: async () => {
      setConfirm(null);
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteSlip(id),
    onSuccess: async () => {
      setConfirm(null);
      await refresh();
      await navigate('/owner/salary');
    },
  });

  const s = slip.data;
  const draft = s?.status === 'DRAFT';
  return (
    <div className="space-y-4">
      <PageHeader title={s ? s.name : 'Salary slip'} />
      <Link
        to="/owner/salary"
        className="inline-flex min-h-11 items-center text-sm text-blue-800 underline"
      >
        ‹ Back to Salary
      </Link>
      {slip.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={slip.error} />
      {s && (
        <>
          <Card className="space-y-3">
            <SlipTitle slip={s} />
            <p className="text-sm text-gray-600">
              {WORK_TYPE_LABEL[s.workType]}
              {s.jobRole ? ` · ${s.jobRole}` : ''} · calculated {formatDateTime(s.calculatedAt)}
              {s.publishedAt && s.status === 'PUBLISHED'
                ? ` · published ${formatDateTime(s.publishedAt)}`
                : ''}
            </p>
            {s.reopenedAt && draft && (
              <Notice tone="amber">
                Unlocked to correct it. The team member sees "being corrected" until you publish it
                again.
              </Notice>
            )}
            <SlipBreakdown slip={s} />
          </Card>

          {draft && <AddLine slip={s} onSaved={(next) => queryClient.setQueryData(key, next)} />}

          <Card className="space-y-3">
            <h2 className="font-semibold">Actions</h2>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {draft ? (
                <>
                  <Button onClick={() => setConfirm('publish')} disabled={action.isPending}>
                    Publish now
                  </Button>
                  <Button
                    variant="secondary"
                    loading={action.isPending && action.variables === 'recalculate'}
                    disabled={action.isPending}
                    onClick={() => action.mutate('recalculate')}
                  >
                    Recalculate
                  </Button>
                  {!s.reopenedAt && (
                    <Button variant="danger" onClick={() => setConfirm('delete')}>
                      Delete draft
                    </Button>
                  )}
                </>
              ) : (
                <Button variant="secondary" onClick={() => setConfirm('unlock')}>
                  Unlock to correct
                </Button>
              )}
            </div>
            <p className="text-sm text-gray-600">
              {draft
                ? 'Recalculate reads the hours, leave, holidays, salary and km again; your lines stay.'
                : 'Published slips are locked.'}
            </p>
            <ErrorBox error={action.error} />
            <DownloadPdfButton slip={s} fetchPdf={fetchSlipPdf} />
          </Card>
        </>
      )}
      <Modal
        open={confirm !== null}
        title={confirm ? CONFIRM_TEXT[confirm].title : ''}
        onClose={() => setConfirm(null)}
      >
        {confirm && (
          <>
            <p className="text-sm text-gray-700">{CONFIRM_TEXT[confirm].body}</p>
            <ErrorBox error={confirm === 'delete' ? remove.error : action.error} />
            <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
              <Button
                variant={confirm === 'delete' ? 'danger' : 'primary'}
                loading={action.isPending || remove.isPending}
                onClick={() => (confirm === 'delete' ? remove.mutate() : action.mutate(confirm))}
              >
                {CONFIRM_TEXT[confirm].button}
              </Button>
              <Button variant="secondary" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

/** A bonus or deduction line, and removing lines (drafts only). */
function AddLine({ slip, onSaved }: { slip: PaySlip; onSaved: (slip: PaySlip) => void }) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<PayLineKind>('BONUS');
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const parsed = parsePrice(amount);
  const amountOk =
    parsed.ok && parsed.price !== null && parsed.price >= 1 && parsed.price <= PAY_LINE_MAX;
  const add = useMutation({
    mutationFn: () =>
      addPayLine(slip.id, {
        kind,
        label: label.trim(),
        amount: parsed.ok && parsed.price !== null ? parsed.price : 0,
      }),
    onSuccess: async (next) => {
      onSaved(next);
      setLabel('');
      setAmount('');
      await queryClient.invalidateQueries({ queryKey: SALARY_KEY });
    },
  });
  const remove = useMutation({
    mutationFn: (lineId: string) => removePayLine(slip.id, lineId),
    onSuccess: async (next) => {
      onSaved(next);
      await queryClient.invalidateQueries({ queryKey: SALARY_KEY });
    },
  });
  const ready = label.trim().length > 0 && label.trim().length <= 80 && amountOk;
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (ready) add.mutate();
  }
  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">Bonus and deductions</h2>
      {slip.lines.length > 0 && (
        <ul className="divide-y divide-gray-200" data-testid="pay-lines">
          {slip.lines.map((line) => (
            <li key={line.id} className="flex items-center justify-between gap-2 py-1 text-sm">
              <span className="min-w-0 break-words">
                {line.kind === 'BONUS' ? 'Bonus' : 'Deduction'}: {line.label} ·{' '}
                {line.kind === 'BONUS' ? '' : '− '}
                {formatRupees(line.amount)}
              </span>
              <Button
                variant="ghost"
                loading={remove.isPending && remove.variables === line.id}
                disabled={remove.isPending}
                onClick={() => remove.mutate(line.id)}
                aria-label={`Remove ${line.label}`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <SelectField
          label="Type"
          value={kind}
          onChange={(e) => setKind(e.target.value === 'DEDUCTION' ? 'DEDUCTION' : 'BONUS')}
          className="sm:w-40"
        >
          <option value="BONUS">Bonus</option>
          <option value="DEDUCTION">Deduction</option>
        </SelectField>
        <Field
          label="What for"
          value={label}
          maxLength={80}
          onChange={(e) => setLabel(e.target.value)}
          className="sm:flex-1"
        />
        <Field
          label="Amount (₹)"
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={amount !== '' && !amountOk ? 'Whole rupees, at least ₹1' : undefined}
          className="sm:w-40"
        />
        <Button type="submit" loading={add.isPending} disabled={!ready}>
          Add line
        </Button>
      </form>
      <ErrorBox error={add.error ?? remove.error} />
    </Card>
  );
}
