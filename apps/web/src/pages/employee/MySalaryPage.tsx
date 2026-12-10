import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fetchMySalary, fetchMySlip, fetchMySlipPdf } from '../../api/salary';
import { DownloadPdfButton, SlipBreakdown, SlipTitle } from '../../components/SalaryViews';
import { Badge, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../../components/ui';
import { SLIP_KIND_LABEL } from '../../lib/salary';
import { formatRupees } from '../../lib/tasks';
import { formatMonth } from '../../lib/time';

export const MY_SALARY_KEY = 'my-salary';

/**
 * Phase 17: the employee's own published salary slips (or a freelancer's statements). A month's
 * slip appears on the 12th of the next month; one the owner is correcting shows no amounts.
 */
export function MySalaryPage() {
  const list = useQuery({ queryKey: [MY_SALARY_KEY], queryFn: fetchMySalary });
  const [openId, setOpenId] = useState<string | null>(null);
  // A slip the owner unlocked to correct is no longer readable: never keep its old amounts open.
  const open = list.data?.find((e) => e.id === openId && !e.correcting);
  const selected = open?.id ?? list.data?.find((e) => !e.correcting)?.id ?? null;
  const slip = useQuery({
    queryKey: [MY_SALARY_KEY, 'slip', selected],
    queryFn: () => fetchMySlip(selected ?? ''),
    enabled: selected !== null,
  });

  return (
    <div className="space-y-4">
      <PageHeader title="My salary" />
      <p className="text-sm text-gray-700">
        Your slip for a month appears on the 12th of the next month. Only you and the owner can see
        it.
      </p>
      {list.isPending && <Spinner label="Loading…" />}
      <ErrorBox error={list.error} />
      {list.data &&
        (list.data.length === 0 ? (
          <EmptyState title="No salary slips yet" />
        ) : (
          <ul className="space-y-2" data-testid="my-salary-list">
            {list.data.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  disabled={e.correcting}
                  aria-pressed={e.id === selected}
                  onClick={() => setOpenId(e.id)}
                  className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border bg-white p-4 text-left shadow-sm ${e.id === selected ? 'border-blue-600' : 'border-gray-200'} disabled:cursor-default`}
                >
                  <span>
                    <span className="block font-medium">{formatMonth(e.month)}</span>
                    <span className="block text-sm text-gray-600">{SLIP_KIND_LABEL[e.kind]}</span>
                  </span>
                  {e.correcting ? (
                    <Badge tone="amber">Being corrected</Badge>
                  ) : (
                    <span className="font-semibold tabular-nums">{formatRupees(e.total ?? 0)}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        ))}
      {selected !== null && <ErrorBox error={slip.error} />}
      {slip.data && slip.data.id === selected && !slip.isError && (
        <Card className="space-y-3">
          <SlipTitle slip={slip.data} />
          <SlipBreakdown slip={slip.data} />
          <DownloadPdfButton slip={slip.data} fetchPdf={fetchMySlipPdf} />
        </Card>
      )}
    </div>
  );
}
