import type { FastifyBaseLogger } from 'fastify';
import type { LlmClient, WarmUpResult } from '../llm/types';

export const LLM_WARM_INTERVAL_MS = 120_000;

/**
 * Keeps the AI model loaded: at start-up and every 2 minutes it checks that Ollama has the model
 * in memory and loads it when not (after an Ollama restart, or a keep_alive that ran out). Without
 * it the first "Generate tasks" after a quiet spell waited for a cold load (up to 100 s on the dev
 * laptop) and hit the timeout. Logs only when something changes, never prompts.
 */
export function startLlmWarmJob(llm: LlmClient, log: FastifyBaseLogger): () => void {
  const warmUp = llm.warmUp?.bind(llm);
  if (!warmUp) return () => {};
  let running = false;
  let last: WarmUpResult['status'] | null = null;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const result = await warmUp();
      if (result.status === 'loaded') {
        log.info({ model: llm.model, ms: result.ms }, 'AI model loaded');
      } else if (result.status !== last && result.status !== 'ready') {
        log.warn({ model: llm.model, status: result.status }, 'AI model could not be loaded');
      }
      last = result.status;
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), LLM_WARM_INTERVAL_MS);
  timer.unref();
  void tick();
  return () => clearInterval(timer);
}
