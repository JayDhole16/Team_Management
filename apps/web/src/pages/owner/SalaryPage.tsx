import type { PayMonthActionResult } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { serverNow } from '../../api/clock';
import {
  fetchPayMonth,
  fetchPaySettings,
  runPayMonthAction,
  savePaySettings,
  type PayMonthAction,
} from '../../api/salary';
import { MonthPicker } from '../../components/HoursViews';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Modal,
  Notice,
  PageHeader,
  Spinner,
} from '../../components/ui';
import { WORK_TYPE_LABEL } from '../../lib/labels';
import {
  kmRateText,
  newDraftCount,
  parseKmRate,
  payMonthNote,
  SKIP_REASON_TEXT,
  SLIP_KIND_LABEL,
  slipStatus,
} from '../../lib/salary';
import { formatRupees } from '../../lib/tasks';
import { formatMonth, istMonth, shiftMonth } from '../../lib/time';

export const SALARY_KEY = ['salary'] as const;

function actionResultText(r: PayMonthActionResult): string {
  const parts = [
    r.created > 0 ? `${r.created} made` : null,
    r.recalculated > 0 ? `${r.recalculated} recalculated` : null,
    r.published > 0 ? `${r.published} published` : null,
  ].filter(Boolean);
  return parts.length > 0 ? `Done: ${parts.join(', ')}.` : 'Nothing to change.';
}

/**
 * Phase 17, owner only: salary slips and freelancer statements of a month. Drafts appear on the
 * 10th of the next month (only the owner sees them) and are published to employees on the 12th.
 */
export function SalaryPage() {
  const thisMonth = istMonth(serverNow());
  const [month, setMonth] = useState(() => shiftMonth(thisMonth, -1));
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: [...SALARY_KEY, 'month', month],
    queryFn: () => fetchPayMonth(month),
  });
  const [result, setResult] = useState<PayMonthActionResult | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const action = useMutation({
    mutationFn: (a: PayMonthAction) => runPayMonthAction(month, a),
    onSuccess: (r) => setResult(r),
    onSettled: async () => {
      setConfirmPublish(false);
      await queryClient.invalidateQueries({ queryKey: SALARY_KEY });
    },
  });
  const m = overview.data;
  const drafts = m ? newDraftCount(m.slips) : 0;

  return (
    <div className="space-y-4">
      <PageHeader title="Salary" />
      <p className="text-sm text-gray-700 md:max-w-2xl">
        Pay = monthly salary for the working days (Mon-Sat without holidays), paid leave in full,
        and the other days by the share of 8 hours a day worked (never more than the salary). Field
        workers also get km × rate. Freelancers get a statement of their completed tasks. Only you
        see salaries.
      </p>
      <KmRateCard />
      <MonthPicker
        month={month}
        maxMonth={thisMonth}
        onChange={(next) => {
          setResult(null);
          setMonth(next);
        }}
      />
      {overview.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={overview.error} />
      {m && (
        <>
          <Card className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">{formatMonth(m.month)}</h2>
              <p className="text-sm">
                Total of all slips:{' '}
                <span className="font-semibold tabular-nums" data-testid="salary-month-total">
                  {formatRupees(m.total)}
                </span>
              </p>
            </div>
            <p className="text-sm text-gray-700" data-testid="salary-month-note">
              {payMonthNote(m)}
            </p>
            {m.ended && (
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Button
                  loading={action.isPending && action.variables === 'drafts'}
                  disabled={action.isPending}
                  onClick={() => action.mutate('drafts')}
                >
                  Make draft slips
                </Button>
                <Button
                  variant="secondary"
                  loading={action.isPending && action.variables === 'recalculate'}
                  disabled={action.isPending}
                  onClick={() => action.mutate('recalculate')}
                >
                  Recalculate all drafts
                </Button>
                {drafts > 0 && (
                  <Button
                    variant="secondary"
                    disabled={action.isPending}
                    onClick={() => setConfirmPublish(true)}
                  >
                    Publish {drafts} {drafts === 1 ? 'draft' : 'drafts'} now
                  </Button>
                )}
              </div>
            )}
            <ErrorBox error={action.error} />
            {result && <Notice tone="green">{actionResultText(result)}</Notice>}
            {result && result.skipped.length > 0 && (
              <Notice tone="amber">
                <p className="font-medium">Left out:</p>
                <ul className="list-disc pl-5" data-testid="salary-skipped">
                  {result.skipped.map((s) => (
                    <li key={s.userId}>
                      {s.name}: {SKIP_REASON_TEXT[s.reason]}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
          </Card>

          {m.noSalary.length > 0 && (
            <Card className="space-y-2">
              <h2 className="font-semibold">No salary entered</h2>
              <p className="text-sm text-gray-700">
                These people get no slip until you enter their monthly salary on their page (then
                press Recalculate all drafts).
              </p>
              <ul className="space-y-1" data-testid="no-salary-list">
                {m.noSalary.map((p) => (
                  <li key={p.userId}>
                    <Link
                      to={`/owner/employees/${p.userId}`}
                      className="inline-flex min-h-11 items-center text-sm text-blue-800 underline"
                    >
                      {p.name} ({WORK_TYPE_LABEL[p.workType]})
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {m.slips.length === 0 ? (
            <EmptyState title="No slips for this month yet" />
          ) : (
            <ul className="space-y-2" data-testid="salary-slip-list">
              {m.slips.map((s) => {
                const status = slipStatus(s);
                return (
                  <li key={s.id}>
                    <Link
                      to={`/owner/salary/slips/${s.id}`}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm hover:bg-gray-50"
                    >
                      <span className="min-w-0">
                        <span className="block font-medium break-words">{s.name}</span>
                        <span className="block text-sm text-gray-600">
                          {SLIP_KIND_LABEL[s.kind]} · {WORK_TYPE_LABEL[s.workType]}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="font-semibold tabular-nums">{formatRupees(s.total)}</span>
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      <Modal
        open={confirmPublish}
        title="Publish the drafts?"
        onClose={() => setConfirmPublish(false)}
      >
        <p className="text-sm text-gray-700">
          Employees then see their slip and can download the PDF. Published slips are locked; to
          correct one later, open it and press Unlock.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
          <Button loading={action.isPending} onClick={() => action.mutate('publish')}>
            Publish
          </Button>
          <Button variant="secondary" onClick={() => setConfirmPublish(false)}>
            Cancel
          </Button>
        </div>
      </Modal>
    </div>
  );
}

/** The company's travelling allowance for field workers, per straight-line km. */
function KmRateCard() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: [...SALARY_KEY, 'settings'], queryFn: fetchPaySettings });
  const [text, setText] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (paise: number) => savePaySettings(paise),
    onSuccess: async () => {
      setText(null);
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: SALARY_KEY });
    },
  });
  const value = text ?? (settings.data ? kmRateText(settings.data.kmRatePaise) : '');
  const parsed = parseKmRate(value);
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    if (parsed.ok) save.mutate(parsed.paise);
  }
  return (
    <Card className="space-y-2">
      <h2 className="font-semibold">Travelling allowance</h2>
      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field
          label="Rate per km (₹)"
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            setSaved(false);
            setText(e.target.value);
          }}
          error={value !== '' && !parsed.ok ? 'Use a number like 3.50 (at most ₹1,000)' : undefined}
          className="sm:w-48"
        />
        <Button type="submit" loading={save.isPending} disabled={!parsed.ok || text === null}>
          Save rate
        </Button>
      </form>
      <p className="text-sm text-gray-600">
        Field workers get straight-line km (as on Field visits) × this rate. A changed rate is used
        when a draft is made or recalculated.
      </p>
      <ErrorBox error={settings.error ?? save.error} />
      {saved && (
        <p className="text-sm text-green-700" role="status">
          Saved.
        </p>
      )}
    </Card>
  );
}
