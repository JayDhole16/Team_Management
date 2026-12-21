import { z } from 'zod';
import { EmailSchema, IdSchema, PersonNameSchema, PhoneSchema, safeText } from './common';
import { PasswordSchema } from './password';
import { ProjectSummarySchema, ProjectTitleSchema } from './tasks';

// Phase 19: clients (decided with the user 2026-12-16). A client registers with an owner-issued
// code, sends project requests and chats only with the owner. A client sees the status of their
// requests and, once accepted, the project's progress as a percentage: never task titles or the
// names of the people working on it. A client account can never become an employee.

/** Owner: a code for a new client. Strict: none of an employee invite's terms. */
export const ClientInviteBodySchema = z.object({ note: safeText(1, 200).optional() }).strict();
export type ClientInviteBody = z.infer<typeof ClientInviteBodySchema>;

export const CompanyNameSchema = safeText(1, 120);

/** Strict: a client cannot send a role, job role, device or anything owner-only. */
export const ClientRegisterBodySchema = z
  .object({
    token: z.string().min(1).max(200),
    name: PersonNameSchema,
    companyName: CompanyNameSchema.optional(),
    email: EmailSchema,
    password: PasswordSchema,
    phone: PhoneSchema.optional(),
    termsAccepted: z.literal(true),
    termsVersion: z.string().min(1).max(40),
  })
  .strict();
export type ClientRegisterBody = z.infer<typeof ClientRegisterBodySchema>;

export const ClientRegisterResponseSchema = z.object({ userId: IdSchema });
export type ClientRegisterResponse = z.infer<typeof ClientRegisterResponseSchema>;

/** The client terms (their own text: a client is never tracked). [LEGAL] client approval pending. */
/** v2 (2026-12-16): how long data is kept and erasure on request. */
export const CLIENT_TERMS_VERSION = 'client-2026-12-v2';
/** Every version ever accepted (an account that accepted v1 keeps using chat). */
export const CLIENT_TERMS_HISTORY = ['client-2026-12-v1', CLIENT_TERMS_VERSION] as const;
export const CLIENT_TERMS_TEXT = [
  'Leaders Key client account',
  '',
  'With this account you can send project requests to Leaders Key, follow their status and ' +
    'progress, and chat with the owner of Leaders Key.',
  '',
  'What we store: your name, email, phone and company (if you give them), your project ' +
    'requests and your chat messages, on the Leaders Key server. Only the owner of Leaders Key ' +
    'reads them. Your messages and requests are never used by the AI.',
  '',
  'Nothing on your computer or phone is tracked: no camera, location or activity.',
  '',
  'How long we keep it: your requests and chat messages are kept until the owner of Leaders ' +
    'Key deletes them, or until you ask for your data to be erased.',
  '',
  'Closing your account and erasing your data: ask the owner. The owner closes the account, ' +
    'and on your request erases your name, email, phone, company, password, requests and chat ' +
    'messages. Erasing cannot be undone. Projects Leaders Key made from your accepted requests ' +
    'stay with Leaders Key, without your details.',
].join('\n');

export const ClientTermsSchema = z.object({ version: z.string(), text: z.string() });
export type ClientTerms = z.infer<typeof ClientTermsSchema>;

/** Owner: a client in the Clients list. */
export const ClientSchema = z.object({
  id: IdSchema,
  name: z.string(),
  companyName: z.string().nullable(),
  email: z.string(),
  phone: z.string().nullable(),
  status: z.enum(['ACTIVE', 'DEACTIVATED']),
  /** Set once the owner erased the account's personal data (2026-12-16); it cannot come back. */
  erasedAt: z.iso.datetime().nullable(),
  joinedAt: z.iso.date(),
  pendingRequests: z.number().int().min(0),
  requests: z.number().int().min(0),
});
export type Client = z.infer<typeof ClientSchema>;

/** Owner: erase a removed client's personal data (cannot be undone, so the body must say so). */
export const EraseClientBodySchema = z.object({ confirm: z.literal(true) }).strict();
export type EraseClientBody = z.infer<typeof EraseClientBodySchema>;
/** What an erased client is shown as in the owner's lists. */
export const ERASED_CLIENT_NAME = 'Erased client';

export const PROJECT_REQUEST_TITLE_MAX = 120;
export const PROJECT_REQUEST_DESCRIPTION_MAX = 4000;
/**
 * At most this many requests waiting for the owner per client, unless the server's
 * CLIENT_PENDING_REQUESTS_MAX says otherwise. Answered requests do not count.
 */
export const PROJECT_REQUESTS_PENDING_MAX = 10;

/** GET /client/requests/limit: how many of the client's requests wait, and how many may. */
export const ClientRequestLimitSchema = z.object({
  waiting: z.number().int().min(0),
  max: z.number().int().min(1),
});
export type ClientRequestLimit = z.infer<typeof ClientRequestLimitSchema>;

/** What a client reads at the limit (the New request page and the server's refusal). */
export function requestLimitText(max: number): string {
  return max === 1
    ? 'You have 1 request waiting for an answer from Leaders Key. You can send a new one when it is answered.'
    : `You have ${max} requests waiting for an answer from Leaders Key. You can send a new one when one of them is answered.`;
}

/**
 * Like safeText, but the minimum counts characters as PostgreSQL does (code points), so two emoji
 * are two characters and the database CHECK can never refuse what passed here. The maximum counts
 * UTF-16 units, which is never fewer than code points.
 */
const requestText = (min: number, max: number) =>
  safeText(1, max).refine((v) => [...v].length >= min, `At least ${min} characters`);

export const ProjectRequestBodySchema = z
  .object({
    title: requestText(3, PROJECT_REQUEST_TITLE_MAX),
    description: requestText(10, PROJECT_REQUEST_DESCRIPTION_MAX),
  })
  .strict();
export type ProjectRequestBody = z.infer<typeof ProjectRequestBodySchema>;

export const ProjectRequestStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'DECLINED']);
export type ProjectRequestStatus = z.infer<typeof ProjectRequestStatusSchema>;

/**
 * Accept: the owner writes what the team sees (project name and summary). The client's own text
 * stays in the request, which only the owner reads (the client terms promise that).
 */
export const AcceptRequestBodySchema = z
  .object({ title: ProjectTitleSchema, summary: ProjectSummarySchema })
  .strict();
export type AcceptRequestBody = z.infer<typeof AcceptRequestBodySchema>;

export const DeclineRequestBodySchema = z.object({ reason: safeText(1, 500).optional() }).strict();
export type DeclineRequestBody = z.infer<typeof DeclineRequestBodySchema>;

/** Where an accepted request's project stands, as the client sees it. */
export const ClientProjectStageSchema = z.enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED']);
export type ClientProjectStage = z.infer<typeof ClientProjectStageSchema>;

export const ClientProgressSchema = z.object({
  stage: ClientProjectStageSchema,
  /** Completed tasks out of all the project's tasks, 0-100 (0 while there are none). */
  percent: z.number().int().min(0).max(100),
});
export type ClientProgress = z.infer<typeof ClientProgressSchema>;

/** The client's own request: no task titles, no employee names. */
export const ClientRequestSchema = z.object({
  id: IdSchema,
  title: z.string(),
  description: z.string(),
  status: ProjectRequestStatusSchema,
  declineReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
  progress: ClientProgressSchema.nullable(),
});
export type ClientRequest = z.infer<typeof ClientRequestSchema>;

/** Owner: a request with who sent it. */
export const OwnerRequestSchema = z.object({
  id: IdSchema,
  title: z.string(),
  description: z.string(),
  status: ProjectRequestStatusSchema,
  declineReason: z.string().nullable(),
  createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
  client: z.object({ id: IdSchema, name: z.string(), companyName: z.string().nullable() }),
  projectId: IdSchema.nullable(),
});
export type OwnerRequest = z.infer<typeof OwnerRequestSchema>;

export const OwnerRequestsQuerySchema = z
  .object({ status: ProjectRequestStatusSchema.optional(), clientId: IdSchema.optional() })
  .strict();
export type OwnerRequestsQuery = z.infer<typeof OwnerRequestsQuerySchema>;

export const PendingRequestsCountSchema = z.object({ count: z.number().int().min(0) });

/** Socket events (ids only, never the text). */
export const RequestNewEventSchema = z.object({ requestId: IdSchema, at: z.iso.datetime() });
export const RequestChangedEventSchema = z.object({
  requestId: IdSchema,
  status: ProjectRequestStatusSchema,
  at: z.iso.datetime(),
});

/** "Waiting for reply", "Accepted", "Declined"; an accepted one shows its stage instead. */
export function clientRequestStatusText(r: Pick<ClientRequest, 'status' | 'progress'>): string {
  if (r.status === 'PENDING') return 'Waiting for reply';
  if (r.status === 'DECLINED') return 'Declined';
  switch (r.progress?.stage) {
    case 'COMPLETED':
      return 'Completed';
    case 'IN_PROGRESS':
      return 'In progress';
    default:
      return 'Accepted, not started yet';
  }
}

/** Pure: the client's view of a project from its tasks' statuses. */
export function clientProgress(statuses: readonly string[]): ClientProgress {
  const total = statuses.length;
  const done = statuses.filter((s) => s === 'COMPLETED').length;
  const percent = total === 0 ? 0 : Math.floor((done / total) * 100);
  const stage =
    total > 0 && done === total
      ? 'COMPLETED'
      : statuses.some((s) => s !== 'PENDING')
        ? 'IN_PROGRESS'
        : 'NOT_STARTED';
  return { stage, percent };
}
