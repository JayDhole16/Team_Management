import { salaryPdfFileName, type PaySlip } from '@lk/shared';
import { useMutation } from '@tanstack/react-query';
import { saveBlob } from '../lib/download';
import { breakdownRows, SLIP_KIND_LABEL, slipStatus } from '../lib/salary';
import { formatMonth } from '../lib/time';
import { Badge, Button, ErrorBox } from './ui';

/** Phase 17: a slip's rows (owner and employee), the same order as the PDF. */
export function SlipBreakdown({ slip }: { slip: PaySlip }) {
  return (
    <dl className="divide-y divide-gray-200" data-testid="slip-breakdown">
      {breakdownRows(slip).map((row, i) => (
        <div
          key={`${i}-${row.label}`}
          className={`flex items-start justify-between gap-4 py-2 text-sm ${row.strong ? 'font-semibold text-gray-900' : 'text-gray-800'}`}
        >
          <dt className="min-w-0 break-words">{row.label}</dt>
          <dd
            className="shrink-0 text-right tabular-nums"
            data-testid={row.strong ? 'slip-total' : undefined}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function SlipTitle({ slip }: { slip: PaySlip }) {
  const status = slipStatus(slip);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="font-semibold">
        {SLIP_KIND_LABEL[slip.kind]} · {formatMonth(slip.month)}
      </h2>
      <Badge tone={status.tone}>{status.label}</Badge>
    </div>
  );
}

/** Fetches the PDF with the signed-in token and saves it (desktop and phone). */
export function DownloadPdfButton({
  slip,
  fetchPdf,
}: {
  slip: PaySlip;
  fetchPdf: (id: string) => Promise<Blob>;
}) {
  const download = useMutation({
    mutationFn: async () => saveBlob(await fetchPdf(slip.id), salaryPdfFileName(slip)),
  });
  return (
    <div className="space-y-2">
      <Button variant="secondary" loading={download.isPending} onClick={() => download.mutate()}>
        Download PDF
      </Button>
      <ErrorBox error={download.error} />
    </div>
  );
}
