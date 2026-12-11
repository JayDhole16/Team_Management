import type { FastifyBaseLogger } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LlmClient, WarmUpResult } from '../llm/types';
import { LLM_WARM_INTERVAL_MS, startLlmWarmJob } from './llm-warm';

function fakeLog() {
  const lines: { level: string; obj: unknown; msg: string }[] = [];
  const log = {
    info: (obj: unknown, msg: string) => lines.push({ level: 'info', obj, msg }),
    warn: (obj: unknown, msg: string) => lines.push({ level: 'warn', obj, msg }),
  } as unknown as FastifyBaseLogger;
  return { log, lines };
}

function client(results: WarmUpResult[]): LlmClient & { calls: number } {
  const c = {
    model: 'qwen3.5:4b',
    calls: 0,
    chat: () => Promise.reject(new Error('not used')),
    health: () => Promise.reject(new Error('not used')),
    warmUp: async () => {
      c.calls += 1;
      return results.shift() ?? { status: 'ready' as const };
    },
  };
  return c;
}

describe('LLM warm-up job', () => {
  afterEach(() => vi.useRealTimers());

  it('loads at start, checks every 2 minutes, logs only changes', async () => {
    vi.useFakeTimers();
    const llm = client([
      { status: 'down' },
      { status: 'down' },
      { status: 'loaded', ms: 16_000 },
      { status: 'ready' },
    ]);
    const { log, lines } = fakeLog();
    const stop = startLlmWarmJob(llm, log);
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 3; i++) await vi.advanceTimersByTimeAsync(LLM_WARM_INTERVAL_MS);
    stop();
    await vi.advanceTimersByTimeAsync(LLM_WARM_INTERVAL_MS * 3);
    expect(llm.calls).toBe(4);
    expect(lines).toEqual([
      {
        level: 'warn',
        obj: { model: 'qwen3.5:4b', status: 'down' },
        msg: 'AI model could not be loaded',
      },
      { level: 'info', obj: { model: 'qwen3.5:4b', ms: 16_000 }, msg: 'AI model loaded' },
    ]);
  });

  it('does nothing for a client without warm-up (tests, eval)', () => {
    const { log, lines } = fakeLog();
    const stop = startLlmWarmJob(
      {
        model: 'mock',
        chat: () => Promise.reject(new Error('x')),
        health: () => Promise.reject(new Error('x')),
      },
      log,
    );
    stop();
    expect(lines).toEqual([]);
  });
});
