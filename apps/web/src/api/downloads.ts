import { DownloadsResponseSchema, type DownloadsResponse } from '@lk/shared';
import { apiGet } from './client';

/** Public: the desktop agent installers on this server (Phase 11). */
export function fetchDownloads(): Promise<DownloadsResponse> {
  return apiGet('/downloads', DownloadsResponseSchema, { auth: false });
}
