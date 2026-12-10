import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it } from 'vitest';
import type { ServiceContext } from '../services/context';
import { startSalaryJob } from './salary';

describe('salary job', () => {
  it('a failed run logs the error name and code only, never the query values (amounts)', async () => {
    const warnings: unknown[] = [];
    const log = { warn: (obj: unknown) => warnings.push(obj), info: () => undefined };
    // A Prisma error whose message echoes the query's arguments, including an amount.
    const ctx = {
      clock: () => {
        throw Object.assign(new Error('Invalid value: { totalRupees: 43210 }'), {
          name: 'PrismaClientKnownRequestError',
          code: 'P2020',
        });
      },
    } as unknown as ServiceContext;
    const stop = startSalaryJob(ctx, log as unknown as FastifyBaseLogger);
    await new Promise((resolve) => setTimeout(resolve, 20));
    stop();
    expect(warnings).toEqual([{ errName: 'PrismaClientKnownRequestError', code: 'P2020' }]);
    expect(JSON.stringify(warnings)).not.toContain('43210');
  });
});
