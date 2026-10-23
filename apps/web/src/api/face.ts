import type { FaceTemplateUploadBody } from '@lk/shared';
import { z } from 'zod';
import { apiPost } from './client';

/** Re-scan with an owner-issued FACE_RESCAN code: replaces the template and the photo. */
export const uploadFaceRescan = (body: FaceTemplateUploadBody) =>
  apiPost('/me/face-template', z.object({ ok: z.literal(true) }), body);
