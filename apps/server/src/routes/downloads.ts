import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ServiceContext } from '../services/context';
import {
  downloadChecksum,
  installScript,
  listDownloads,
  openDownload,
} from '../services/downloads.service';

const pub = { config: { auth: 'public' as const } };
const NameParams = z.object({ name: z.string().max(200) });

/**
 * Public: the agent installers and the one-line install scripts (Phase 11). Public because the
 * install scripts download with plain curl / Invoke-WebRequest; the agent still needs a sign-in.
 */
export function registerDownloadRoutes(app: FastifyInstance, ctx: ServiceContext) {
  const onProblem = (message: string) => app.log.warn({ downloads: message }, 'agent downloads');

  app.get('/api/v1/downloads', pub, async (_request, reply) => {
    reply.header('cache-control', 'no-store');
    return { data: await listDownloads(ctx.env, onProblem) };
  });

  app.get('/downloads/files/:name', pub, async (request, reply) => {
    const { name } = NameParams.parse(request.params);
    if (name.endsWith('.sha256')) {
      const line = await downloadChecksum(ctx.env, name.slice(0, -'.sha256'.length), onProblem);
      return reply.type('text/plain; charset=utf-8').header('cache-control', 'no-store').send(line);
    }
    const { file, stream } = await openDownload(ctx.env, name, onProblem);
    return reply
      .type('application/octet-stream')
      .header('content-length', file.size)
      .header('content-disposition', `attachment; filename="${file.name}"`)
      .header('cache-control', 'public, max-age=300')
      .send(stream);
  });

  app.get('/install-mac.sh', pub, async (_request, reply) => {
    return reply
      .type('text/x-shellscript; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(installScript(ctx.env, 'mac'));
  });

  app.get('/install-win.ps1', pub, async (_request, reply) => {
    return reply
      .type('text/plain; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(installScript(ctx.env, 'windows'));
  });
}
