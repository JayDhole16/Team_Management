import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiErrorSchema } from '@lk/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { createDataAccess } from '../repositories';
import { testEnv, testPrisma } from '../test/helpers';

let parent: string;
let dist: string;
beforeAll(() => {
  parent = mkdtempSync(join(tmpdir(), 'lk-web-'));
  dist = join(parent, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Leaders Key</title>');
  writeFileSync(join(dist, 'assets', 'index-abc123.js'), 'console.log(1)');
  writeFileSync(join(dist, 'sw.js'), 'self.addEventListener("push", () => {})');
  writeFileSync(join(dist, 'manifest.webmanifest'), '{}');
  // Outside the served folder: must never be reachable.
  writeFileSync(join(parent, 'secret.txt'), 'top secret');
});
afterAll(() => rmSync(parent, { recursive: true, force: true }));

let app: ReturnType<typeof buildApp> | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

function makeApp(env: Record<string, string> = { WEB_DIST_DIR: dist }) {
  app = buildApp({
    healthRepo: { pingDb: async () => undefined },
    data: createDataAccess(testPrisma()),
    env: testEnv(env),
  });
  return app;
}

describe('built web app (WEB_DIST_DIR)', () => {
  it('serves index.html at / and for app pages, revalidated on every load', async () => {
    const a = makeApp();
    for (const url of ['/', '/login', '/owner/employees/abc?tab=hours', '/downloads']) {
      const res = await a.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(res.body).toContain('<title>Leaders Key</title>');
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.headers['x-frame-options']).toBe('DENY');
    }
  });

  it('caches hashed assets for a year and the rest with Last-Modified', async () => {
    const a = makeApp();
    const asset = await a.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const sw = await a.inject({ method: 'GET', url: '/sw.js' });
    expect(sw.headers['cache-control']).toBe('no-cache');
    const lastModified = sw.headers['last-modified'];
    expect(typeof lastModified).toBe('string');
    const again = await a.inject({
      method: 'GET',
      url: '/sw.js',
      headers: { 'if-modified-since': String(lastModified) },
    });
    expect(again.statusCode).toBe(304);

    const manifest = await a.inject({ method: 'GET', url: '/manifest.webmanifest' });
    expect(manifest.headers['content-type']).toBe('application/manifest+json; charset=utf-8');
  });

  it('keeps JSON 404s for unknown API paths and missing files', async () => {
    const a = makeApp();
    for (const url of ['/api/v1/nope', '/api', '/socket.io/x', '/assets/missing.js', '/x.png']) {
      const res = await a.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(ApiErrorSchema.parse(res.json()).error.code).toBe('NOT_FOUND');
    }
  });

  it('never serves a file outside the folder', async () => {
    const a = makeApp();
    for (const url of [
      '/../secret.txt',
      '/%2e%2e/secret.txt',
      '/assets/..%2f..%2fsecret.txt',
      '/%2e%2e%5csecret.txt',
      '/bad%00.js',
      '/%E0%A4%A',
    ]) {
      const res = await a.inject({ method: 'GET', url });
      expect(res.body, url).not.toContain('top secret');
      // Fastify itself answers a malformed URL with 400.
      expect([200, 400, 404], url).toContain(res.statusCode);
    }
  });

  it('is off without WEB_DIST_DIR (development uses Vite)', async () => {
    const res = await makeApp({}).inject({ method: 'GET', url: '/login' });
    expect(res.statusCode).toBe(404);
  });

  it('leaves the API routes alone', async () => {
    const res = await makeApp().inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
  });
});
