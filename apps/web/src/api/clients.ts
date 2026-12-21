import {
  ClientRequestLimitSchema,
  ClientRequestSchema,
  ClientSchema,
  OwnerRequestSchema,
  PendingRequestsCountSchema,
  type AcceptRequestBody,
  type Client,
  type ClientRequest,
  type ClientRequestLimit,
  type DeclineRequestBody,
  type OwnerRequest,
  type ProjectRequestBody,
  type ProjectRequestStatus,
} from '@lk/shared';
import { z } from 'zod';
import { apiGet, apiPost } from './client';
import { toQuery } from './query';

// Phase 19: clients and project requests. Owner keys start with 'clients' / 'project-requests',
// the client's own with 'client-requests' (the socket events refresh them by prefix).
export const CLIENTS_KEY = ['clients'] as const;
export const PROJECT_REQUESTS_KEY = ['project-requests'] as const;
export const CLIENT_REQUESTS_KEY = ['client-requests'] as const;

export const listClients = (): Promise<Client[]> => apiGet('/clients', z.array(ClientSchema));

export const deactivateClient = (id: string): Promise<Client> =>
  apiPost(`/clients/${encodeURIComponent(id)}/deactivate`, ClientSchema, {});

export const reactivateClient = (id: string): Promise<Client> =>
  apiPost(`/clients/${encodeURIComponent(id)}/reactivate`, ClientSchema, {});

/** Irreversible: wipes a removed client's details, requests and chats (they asked for it). */
export const eraseClient = (id: string): Promise<Client> =>
  apiPost(`/clients/${encodeURIComponent(id)}/erase`, ClientSchema, { confirm: true });

export const listProjectRequests = (status?: ProjectRequestStatus): Promise<OwnerRequest[]> =>
  apiGet(`/project-requests${toQuery({ status })}`, z.array(OwnerRequestSchema));

export const fetchPendingRequestCount = (): Promise<{ count: number }> =>
  apiGet('/project-requests/pending-count', PendingRequestsCountSchema);

/** The owner writes the project name and summary the team sees; the client's text stays private. */
export const acceptProjectRequest = (id: string, body: AcceptRequestBody): Promise<OwnerRequest> =>
  apiPost(`/project-requests/${encodeURIComponent(id)}/accept`, OwnerRequestSchema, body);

export const declineProjectRequest = (
  id: string,
  body: DeclineRequestBody,
): Promise<OwnerRequest> =>
  apiPost(`/project-requests/${encodeURIComponent(id)}/decline`, OwnerRequestSchema, body);

/** The client's own requests. */
export const listMyRequests = (): Promise<ClientRequest[]> =>
  apiGet('/client/requests', z.array(ClientRequestSchema));

/** How many of them wait for an answer, and how many may. */
export const fetchRequestLimit = (): Promise<ClientRequestLimit> =>
  apiGet('/client/requests/limit', ClientRequestLimitSchema);

export const sendProjectRequest = (body: ProjectRequestBody): Promise<ClientRequest> =>
  apiPost('/client/requests', ClientRequestSchema, body);
