import type { WorkType } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { fetchEmployeeSalary, fetchEmployeeSlips, saveEmployeeSalary } from '../api/salary';
import { kmRateText, parseKmRate, parseSalary, SLIP_KIND_LABEL, slipStatus } from '../lib/salary';
import { formatRupees } from '../lib/tasks';
import { formatMonth } from '../lib/time';
import { Badge, Button, Card, ErrorBox, Field } from './ui';

/**
 * Phase 17, owner only: an employee's monthly salary (Office and Field workers; freelancers are
 * paid per task) and their slips or statements. A field worker also has their own travelling
 * allowance per km, saved together with the salary. Sub-admins never see this card.
 */
export function SalaryCard({ userId, workType }: { userId: string; workType: WorkType }) {
  const queryClient = useQueryClient();
  const freelancer = workType === 'FREELANCER';
  const field = workType === 'FIELD';
  const salary = useQuery({
    queryKey: ['salary', 'employee', userId],
    queryFn: () => fetchEmployeeSalary(userId),
    enabled: !freelancer,
  });
  const slips = useQuery({
    queryKey: ['salary', 'employee-slips', userId],
    queryFn: () => fetchEmployeeSlips(userId),
  });
  const [text, setText] = useState<string | null>(null);
  const [rateText, setRateText] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const current = salary.data?.monthlySalary ?? null;
  const currentRate = salary.data?.kmRatePaise ?? null;
  const value = text ?? (current === null ? '' : String(current));
  const rateValue = rateText ?? (currentRate === null ? '' : kmRateText(currentRate));
  const parsed = parseSalary(value);
  const parsedRate = parseKmRate(rateValue);
  // A field worker's salary needs a rate (0 if none); without a salary the rate is not kept.
  const rateNeeded = field && parsed.ok && parsed.rupees !== null;
  const rateOk = !rateNeeded || parsedRate.ok;
  const changed = text !== null || rateText !== null;
  const save = useMutation({
    mutationFn: (terms: { monthlySalary: number | null; kmRatePaise: number | null }) =>
      saveEmployeeSalary(userId, terms),
    onSuccess: async () => {
      setText(null);
      setRateText(null);
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ['salary'] });
    },
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    if (!parsed.ok || !rateOk) return;
    save.mutate({
      monthlySalary: parsed.rupees,
      kmRatePaise: rateNeeded && parsedRate.ok ? parsedRate.paise : null,
    });
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">{freelancer ? 'Monthly statements' : 'Salary'}</h2>
      {freelancer ? (
        <p className="text-sm text-gray-700">
          Freelancers are paid per task: their statement lists the tasks completed in the month with
          your price.
        </p>
      ) : (
        <>
          <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <Field
              label="Monthly salary (₹)"
              inputMode="numeric"
              value={value}
              onChange={(e) => {
                setSaved(false);
                setText(e.target.value);
              }}
              error={parsed.ok ? undefined : 'Whole rupees, up to ₹1,00,00,000'}
              hint="Empty: no salary (no slip)."
              className="sm:w-56"
            />
            {field && (
              <Field
                label="Travelling allowance per km (₹)"
                inputMode="decimal"
                value={rateValue}
                onChange={(e) => {
                  setSaved(false);
                  setRateText(e.target.value);
                }}
                error={
                  rateOk
                    ? undefined
                    : rateValue.trim() === ''
                      ? 'Enter the rate per km (0 if none)'
                      : 'Use a number like 3.50 (at most ₹1,000)'
                }
                hint="Paid on top of the salary for straight-line km (as on Field visits)."
                className="sm:w-64"
              />
            )}
            <Button
              type="submit"
              className="sm:mt-6"
              loading={save.isPending}
              disabled={!parsed.ok || !rateOk || !changed}
            >
              Save salary
            </Button>
          </form>
          <p className="text-sm text-gray-600">
            Only you see this.{' '}
            {field
              ? 'Pay = salary by hours worked + km × this rate. Changes are used when a draft slip is made or recalculated.'
              : 'A changed salary is used when a draft slip is made or recalculated.'}
          </p>
          {saved && (
            <p className="text-sm text-green-700" role="status">
              Saved.
            </p>
          )}
        </>
      )}
      <ErrorBox error={salary.error ?? save.error ?? slips.error} />
      {slips.data &&
        (slips.data.length === 0 ? (
          <p className="text-sm text-gray-600">
            No slips yet. They are made on the 10th of each month.
          </p>
        ) : (
          <ul className="divide-y divide-gray-200" data-testid="employee-slips">
            {slips.data.map((s) => {
              const status = slipStatus(s);
              return (
                <li key={s.id}>
                  <Link
                    to={`/owner/salary/slips/${s.id}`}
                    className="flex min-h-11 items-center justify-between gap-2 py-1 text-sm"
                  >
                    <span>
                      {SLIP_KIND_LABEL[s.kind]} · {formatMonth(s.month)}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums">{formatRupees(s.total)}</span>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ))}
    </Card>
  );
}
