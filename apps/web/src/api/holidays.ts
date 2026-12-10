import {
  HolidayAddResultSchema,
  HolidaySchema,
  PaidLeaveAddResultSchema,
  PaidLeaveListSchema,
  type Holiday,
  type HolidayAddResult,
  type HolidayBody,
  type PaidLeaveAddResult,
  type PaidLeaveList,
  type PaidLeaveRangeBody,
} from '@lk/shared';
import { z } from 'zod';
import { apiDelete, apiGet, apiPatch, apiPost } from './client';
import { toQuery } from './query';

const OkSchema = z.object({ ok: z.literal(true) });

/** Owner, Phase 16: company holidays of a year (India calendar), oldest first. */
export const listHolidays = (year: number): Promise<Holiday[]> =>
  apiGet(`/holidays${toQuery({ year: String(year) })}`, z.array(HolidaySchema));

/** Paid leave already on that day is removed (decided 2026-12-11); the answer says for how many. */
export const addHoliday = (body: HolidayBody): Promise<HolidayAddResult> =>
  apiPost('/holidays', HolidayAddResultSchema, body);

export const renameHoliday = (id: string, name: string): Promise<Holiday> =>
  apiPatch(`/holidays/${encodeURIComponent(id)}`, HolidaySchema, { name });

export const removeHoliday = (id: string) =>
  apiDelete(`/holidays/${encodeURIComponent(id)}`, OkSchema);

/** Owner: one employee's paid-leave days of a year. */
export const listPaidLeave = (employeeId: string, year: number): Promise<PaidLeaveList> =>
  apiGet(
    `/employees/${encodeURIComponent(employeeId)}/paid-leave${toQuery({ year: String(year) })}`,
    PaidLeaveListSchema,
  );

/** Adds every working day of the range; Sundays, holidays and days already there are skipped. */
export const addPaidLeave = (
  employeeId: string,
  body: PaidLeaveRangeBody,
): Promise<PaidLeaveAddResult> =>
  apiPost(
    `/employees/${encodeURIComponent(employeeId)}/paid-leave`,
    PaidLeaveAddResultSchema,
    body,
  );

export const removePaidLeave = (employeeId: string, day: string) =>
  apiDelete(
    `/employees/${encodeURIComponent(employeeId)}/paid-leave/${encodeURIComponent(day)}`,
    OkSchema,
  );
