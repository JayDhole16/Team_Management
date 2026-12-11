import { z } from 'zod';
import { SemverSchema } from './agent';

/**
 * Agent installers on the server's /downloads page (Phase 11). `scripts/collect-installers.mjs`
 * writes `downloads.json` next to the files; the server validates it with these schemas and serves
 * only the names listed there.
 */
export const DownloadPlatformSchema = z.enum(['mac', 'windows']);
export type DownloadPlatform = z.infer<typeof DownloadPlatformSchema>;

export const DownloadArchSchema = z.enum(['arm64', 'x64']);
export type DownloadArch = z.infer<typeof DownloadArchSchema>;

export const DownloadKindSchema = z.enum(['dmg', 'zip', 'exe']);
export type DownloadKind = z.infer<typeof DownloadKindSchema>;

/**
 * electron-builder's `artifactName` (apps/agent/electron-builder.yml). Strict, so a name can
 * never point outside the downloads folder.
 */
export const INSTALLER_FILE_NAME =
  /^Leaders-Key-Agent-\d+\.\d+\.\d+-(mac|win)-(arm64|x64)\.(dmg|zip|exe)$/;

export const DownloadFileSchema = z.strictObject({
  name: z.string().regex(INSTALLER_FILE_NAME),
  version: SemverSchema,
  platform: DownloadPlatformSchema,
  arch: DownloadArchSchema,
  kind: DownloadKindSchema,
  size: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  builtAt: z.iso.datetime(),
});
export type DownloadFile = z.infer<typeof DownloadFileSchema>;

export const DownloadsManifestSchema = z.strictObject({
  files: z.array(DownloadFileSchema).max(20),
});
export type DownloadsManifest = z.infer<typeof DownloadsManifestSchema>;

/** GET /api/v1/downloads (public). */
export const DownloadsResponseSchema = z.object({
  files: z.array(DownloadFileSchema),
  /** The one-line install commands work only when the server knows its public address. */
  installScripts: z.boolean(),
});
export type DownloadsResponse = z.infer<typeof DownloadsResponseSchema>;
