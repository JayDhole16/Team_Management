import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiErrorSchema, apiSuccess, DownloadsResponseSchema, type DownloadFile } from '@lk/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { createDataAccess } from '../repositories';
import { testEnv, testPrisma } from '../test/helpers';

const EXE = 'Leaders-Key-Agent-1.0.0-win-x64.exe';
const ZIP = 'Leaders-Key-Agent-1.0.0-mac-arm64.zip';
const exeBytes = Buffer.from('fake windows installer bytes');
const zipBytes = Buffer.from('fake mac zip bytes');

function entry(name: string, bytes: Buffer, extra: Partial<DownloadFile>): DownloadFile {
  return {
    name,
    version: '1.0.0',
    platform: 'windows',
    arch: 'x64',
    kind: 'exe',
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    builtAt: '2026-12-11T10:00:00.000Z',
    ...extra,
  };
}

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'lk-downloads-'));
  writeFileSync(join(dir, EXE), exeBytes);
  writeFileSync(join(dir, ZIP), zipBytes);
  writeFileSync(join(dir, 'secret.txt'), 'not listed');
  writeManifest([
    entry(EXE, exeBytes, {}),
    entry(ZIP, zipBytes, { platform: 'mac', arch: 'arm64', kind: 'zip' }),
  ]);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function writeManifest(files: unknown) {
  writeFileSync(join(dir, 'downloads.json'), JSON.stringify({ files }));
}

let app: ReturnType<typeof buildApp> | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function makeApp(env: Record<string, string>) {
  app = buildApp({
    healthRepo: { pingDb: async () => undefined },
    data: createDataAccess(testPrisma()),
    env: testEnv(env),
  });
  return app;
}

describe('GET /api/v1/downloads (public)', () => {
  it('lists the manifest without a login', async () => {
    const res = await makeApp({
      DOWNLOADS_DIR: dir,
      APP_BASE_URL: 'https://work.example.com',
    }).inject({ method: 'GET', url: '/api/v1/downloads' });
    expect(res.statusCode).toBe(200);
    const body = apiSuccess(DownloadsResponseSchema).parse(res.json());
    expect(body.data.files.map((f) => f.name)).toEqual([EXE, ZIP]);
    expect(body.data.installScripts).toBe(true);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('is empty when no folder is configured or the manifest is missing or invalid', async () => {
    let res = await makeApp({}).inject({ method: 'GET', url: '/api/v1/downloads' });
    expect(res.json()).toEqual({ data: { files: [], installScripts: false } });
    await app?.close();

    const empty = mkdtempSync(join(tmpdir(), 'lk-downloads-empty-'));
    res = await makeApp({ DOWNLOADS_DIR: empty }).inject({
      method: 'GET',
      url: '/api/v1/downloads',
    });
    expect(res.json<{ data: { files: unknown[] } }>().data.files).toEqual([]);
    await app?.close();

    writeFileSync(join(empty, 'downloads.json'), JSON.stringify({ files: [{ name: '../x' }] }));
    res = await makeApp({ DOWNLOADS_DIR: empty }).inject({
      method: 'GET',
      url: '/api/v1/downloads',
    });
    expect(res.json<{ data: { files: unknown[] } }>().data.files).toEqual([]);
    rmSync(empty, { recursive: true, force: true });
  });
});

describe('GET /downloads/files/:name', () => {
  it('streams a listed installer as an attachment', async () => {
    const res = await makeApp({ DOWNLOADS_DIR: dir }).inject({
      method: 'GET',
      url: `/downloads/files/${EXE}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(exeBytes)).toBe(true);
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${EXE}"`);
    expect(res.headers['content-type']).toBe('application/octet-stream');
  });

  it('gives the checksum line for the install scripts', async () => {
    const res = await makeApp({ DOWNLOADS_DIR: dir }).inject({
      method: 'GET',
      url: `/downloads/files/${ZIP}.sha256`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe(`${createHash('sha256').update(zipBytes).digest('hex')}  ${ZIP}\n`);
  });

  it('serves nothing that is not listed, and no path outside the folder', async () => {
    const a = makeApp({ DOWNLOADS_DIR: dir });
    for (const url of [
      '/downloads/files/secret.txt',
      '/downloads/files/downloads.json',
      '/downloads/files/..%2F..%2Fetc%2Fpasswd',
      '/downloads/files/Leaders-Key-Agent-9.9.9-win-x64.exe',
      '/downloads/files/secret.txt.sha256',
    ]) {
      const res = await a.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(ApiErrorSchema.parse(res.json()).error.code).toBe('NOT_FOUND');
    }
  });

  it('answers 404 when a listed file is missing or has another size', async () => {
    writeManifest([entry(EXE, Buffer.from('a different, longer file'), {})]);
    try {
      const res = await makeApp({ DOWNLOADS_DIR: dir }).inject({
        method: 'GET',
        url: `/downloads/files/${EXE}`,
      });
      expect(res.statusCode).toBe(404);
    } finally {
      writeManifest([
        entry(EXE, exeBytes, {}),
        entry(ZIP, zipBytes, { platform: 'mac', arch: 'arm64', kind: 'zip' }),
      ]);
    }
  });
});

describe('install scripts', () => {
  it('fill in the public address', async () => {
    const a = makeApp({ APP_BASE_URL: 'https://work.example.com/' });
    const mac = await a.inject({ method: 'GET', url: '/install-mac.sh' });
    expect(mac.statusCode).toBe(200);
    expect(mac.body).toContain('SERVER="https://work.example.com"');
    expect(mac.body).not.toContain('__LK_SERVER_URL__');
    expect(mac.body).not.toContain('\r');
    expect(mac.body.startsWith('#!/bin/bash\n')).toBe(true);
    expect(mac.headers['cache-control']).toBe('no-store');

    const win = await a.inject({ method: 'GET', url: '/install-win.ps1' });
    expect(win.statusCode).toBe(200);
    expect(win.body).toContain("$Server = 'https://work.example.com'");
    expect(win.body).not.toContain('__LK_SERVER_URL__');
  });

  it('are 404 until the server knows its public address', async () => {
    const res = await makeApp({}).inject({ method: 'GET', url: '/install-mac.sh' });
    expect(res.statusCode).toBe(404);
  });
});
