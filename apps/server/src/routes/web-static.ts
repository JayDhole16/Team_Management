import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

/**
 * Production only (WEB_DIST_DIR set): serves the built web app from the same origin as the API,
 * so the browser, Socket.IO and the service worker need no CORS (ARCHITECTURE section 11).
 *
 * A small handler instead of a static-file plugin: every route here must declare `config.auth`
 * (plugins/auth.ts), and only GET of files inside the folder is needed.
 * - `/api/*` and `/socket.io*` that reach this route are unknown API paths: JSON 404 as before.
 * - Paths are resolved inside the folder only; anything else is 404.
 * - `/assets/*` (hashed by Vite) are cached for a year; everything else is revalidated with
 *   Last-Modified, so a deploy is picked up at once.
 * - A path without a file extension that is not a file is a page of the app: `index.html`.
 */

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.bin': 'application/octet-stream',
};

const API_NOT_FOUND = { error: { code: 'NOT_FOUND', message: 'Route not found' } };

function pathOf(url: string): string | null {
  const raw = url.split('?')[0] ?? '/';
  try {
    const decoded = decodeURIComponent(raw);
    return decoded.includes('\0') ? null : decoded;
  } catch {
    return null;
  }
}

export function registerWebStaticRoutes(app: FastifyInstance, dir: string) {
  const root = resolve(dir);
  const indexFile = join(root, 'index.html');

  async function sendFile(
    request: FastifyRequest,
    reply: FastifyReply,
    file: string,
    size: number,
    modified: Date,
    immutable: boolean,
  ) {
    const type = CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
    reply.type(type);
    if (immutable) {
      reply.header('cache-control', 'public, max-age=31536000, immutable');
    } else {
      reply.header('cache-control', 'no-cache');
      const lastModified = new Date(Math.floor(modified.getTime() / 1000) * 1000);
      reply.header('last-modified', lastModified.toUTCString());
      const since = request.headers['if-modified-since'];
      if (since !== undefined && Date.parse(since) >= lastModified.getTime()) {
        return reply.code(304).send();
      }
    }
    return reply.header('content-length', size).send(createReadStream(file));
  }

  app.get('/*', { config: { auth: 'public' } }, async (request, reply) => {
    const path = pathOf(request.url);
    if (path === null) return reply.code(404).send(API_NOT_FOUND);
    if (path === '/api' || path.startsWith('/api/') || path.startsWith('/socket.io')) {
      return reply.code(404).send(API_NOT_FOUND);
    }

    const candidate = resolve(root, `.${path}`);
    if (candidate === root || candidate.startsWith(root + sep)) {
      const info = await stat(candidate).catch(() => null);
      if (info?.isFile()) {
        const immutable = candidate.startsWith(join(root, 'assets') + sep);
        return sendFile(request, reply, candidate, info.size, info.mtime, immutable);
      }
    } else {
      return reply.code(404).send(API_NOT_FOUND);
    }

    // A missing file (has an extension) is a 404, a page of the app gets index.html.
    const lastSegment = path.split('/').pop() ?? '';
    if (lastSegment.includes('.')) return reply.code(404).send(API_NOT_FOUND);
    const index = await stat(indexFile).catch(() => null);
    if (!index?.isFile()) return reply.code(404).send(API_NOT_FOUND);
    return sendFile(request, reply, indexFile, index.size, index.mtime, false);
  });
}
