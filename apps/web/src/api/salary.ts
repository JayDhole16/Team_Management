import {
  EmployeeSalarySchema,
  MySalaryEntrySchema,
  PayMonthActionResultSchema,
  PayMonthSchema,
  PaySettingsSchema,
  PaySlipSchema,
  PaySlipSummarySchema,
  type EmployeeSalary,
  type MySalaryEntry,
  type PayLineBody,
  type PayMonth,
  type PayMonthActionResult,
  type PaySettings,
  type PaySlip,
  type PaySlipSummary,
} from '@lk/shared';
import { z } from 'zod';
import { apiDelete, apiGet, apiGetBlob, apiPost, apiPut } from './client';

// Phase 17: salary slips and freelancer statements. Owner only, except /me (own published slips).

const OkSchema = z.object({ ok: z.literal(true) });
const enc = encodeURIComponent;

export const fetchPaySettings = (): Promise<PaySettings> =>
  apiGet('/salary/settings', PaySettingsSchema);

export const savePaySettings = (kmRatePaise: number): Promise<PaySettings> =>
  apiPut('/salary/settings', PaySettingsSchema, { kmRatePaise });

export const fetchEmployeeSalary = (userId: string): Promise<EmployeeSalary> =>
  apiGet(`/employees/${enc(userId)}/salary`, EmployeeSalarySchema);

export const saveEmployeeSalary = (
  userId: string,
  monthlySalary: number | null,
): Promise<EmployeeSalary> =>
  apiPut(`/employees/${enc(userId)}/salary`, EmployeeSalarySchema, { monthlySalary });

export const fetchEmployeeSlips = (userId: string): Promise<PaySlipSummary[]> =>
  apiGet(`/employees/${enc(userId)}/salary-slips`, z.array(PaySlipSummarySchema));

export const fetchPayMonth = (month: string): Promise<PayMonth> =>
  apiGet(`/salary/months/${enc(month)}`, PayMonthSchema);

export type PayMonthAction = 'drafts' | 'recalculate' | 'publish';

export const runPayMonthAction = (
  month: string,
  action: PayMonthAction,
): Promise<PayMonthActionResult> =>
  apiPost(`/salary/months/${enc(month)}/${action}`, PayMonthActionResultSchema);

export const fetchSlip = (id: string): Promise<PaySlip> =>
  apiGet(`/salary/slips/${enc(id)}`, PaySlipSchema);

export type SlipAction = 'recalculate' | 'publish' | 'unlock';

export const runSlipAction = (id: string, action: SlipAction): Promise<PaySlip> =>
  apiPost(`/salary/slips/${enc(id)}/${action}`, PaySlipSchema);

export const deleteSlip = (id: string) => apiDelete(`/salary/slips/${enc(id)}`, OkSchema);

export const addPayLine = (id: string, body: PayLineBody): Promise<PaySlip> =>
  apiPost(`/salary/slips/${enc(id)}/lines`, PaySlipSchema, body);

export const removePayLine = (id: string, lineId: string): Promise<PaySlip> =>
  apiDelete(`/salary/slips/${enc(id)}/lines/${enc(lineId)}`, PaySlipSchema);

export const fetchSlipPdf = (id: string): Promise<Blob> =>
  apiGetBlob(`/salary/slips/${enc(id)}/pdf`);

export const fetchMySalary = (): Promise<MySalaryEntry[]> =>
  apiGet('/me/salary-slips', z.array(MySalaryEntrySchema));

export const fetchMySlip = (id: string): Promise<PaySlip> =>
  apiGet(`/me/salary-slips/${enc(id)}`, PaySlipSchema);

export const fetchMySlipPdf = (id: string): Promise<Blob> =>
  apiGetBlob(`/me/salary-slips/${enc(id)}/pdf`);
