import type { WorkType } from '@lk/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { fetchEmployeeSalary, fetchEmployeeSlips, saveEmployeeSalary } from '../api/salary';
import { parseSalary, SLIP_KIND_LABEL, slipStatus } from '../lib/salary';
import { formatRupees } from '../lib/tasks';
import { formatMonth } from '../lib/time';
import { Badge, Button, Card, ErrorBox, Field } from './ui';

/**
 * Phase 17, owner only: an employee's monthly salary (Office and Field workers; freelancers are
 * paid per task) and their slips or statements. Sub-admins never see this card.
 */
export function SalaryCard({ userId, workType }: { userId: string; workType: WorkType }) {
  const queryClient = useQueryClient();
  const freelancer = workType === 'FREELANCER';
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
  const [saved, setSaved] = useState(false);
  const current = salary.data?.monthlySalary ?? null;
  const value = text ?? (current === null ? '' : String(current));
  const parsed = parseSalary(value);
  const save = useMutation({
    mutationFn: (monthly: number | null) => saveEmployeeSalary(userId, monthly),
    onSuccess: async () => {
      setText(null);
      setSaved(true);
      await queryClient.invalidateQueries({ queryKey: ['salary'] });
    },
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    if (parsed.ok) save.mutate(parsed.rupees);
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
          <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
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
            <Button type="submit" loading={save.isPending} disabled={!parsed.ok || text === null}>
              Save salary
            </Button>
          </form>
          <p className="text-sm text-gray-600">
            Only you see this. A changed salary is used when a draft slip is made or recalculated.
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
