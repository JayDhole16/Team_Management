import { describe, expect, it } from 'vitest';
import { AgentApiError, createAgentApi } from './api-client';

interface Seen {
  url: string;
  init: RequestInit;
}

function fakeFetch(respond: (url: string) => Response | Error) {
  const seen: Seen[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    seen.push({ url, init });
    const r = respond(url);
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof globalThis.fetch;
  return { fetch, seen };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const session = {
  id: '33333333-3333-4333-8333-333333333333',
  startedAt: '2026-10-20T04:00:00.000Z',
  endedAt: null,
  endReason: null,
  lastHeartbeatAt: null,
  countedFrom: null,
};

function client(respond: (url: string) => Response | Error, token: string | null = 'lkd_abc') {
  const f = fakeFetch(respond);
  return {
    seen: f.seen,
    api: createAgentApi({
      baseUrl: 'https://work.example.com',
      agentVersion: '0.8.0',
      token: () => token,
      fetch: f.fetch,
    }),
  };
}

async function errorOf(p: Promise<unknown>): Promise<AgentApiError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof AgentApiError) return err;
    throw err;
  }
  throw new Error('expected an error');
}

describe('agent API client', () => {
  it('sends the device token and the agent version, and unwraps { data }', async () => {
    const { api, seen } = client(() => json(200, { data: session }));
    expect(await api.startSession()).toEqual(session);
    expect(seen[0]?.url).toBe('https://work.example.com/api/v1/sessions/start');
    const headers = seen[0]?.init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer lkd_abc');
    expect(headers['x-lk-agent-version']).toBe('0.8.0');
    // Never follow a redirect elsewhere with the token.
    expect(seen[0]?.init.redirect).toBe('error');
  });

  it('sign-in sends no token, and a wrong password is a refused request (not "signed out")', async () => {
    const { api, seen } = client(() =>
      json(401, {
        error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' },
      }),
    );
    const err = await errorOf(
      api.login({
        email: 'a@b.co',
        password: 'x',
        consentVersion: 'v',
        device: {
          installId: '7d0c1f8e-3f0a-4b2c-9a51-0c6f2b8d4e11',
          os: 'macos',
          osVersion: '15',
          hostname: 'h',
          agentVersion: '0.8.0',
        },
      }),
    );
    expect(err).toMatchObject({ kind: 'rejected', message: 'Email or password is incorrect.' });
    expect((seen[0]?.init.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it('no answer, a 5xx, 408 or 429 is "offline" (try again later)', async () => {
    const answers: (() => Response | Error)[] = [
      () => new TypeError('fetch failed'),
      () => json(503, {}),
      () => new Response('<html>Bad gateway</html>', { status: 502 }),
      // A temporary server problem (database restarting, overload): retry, keep the queue.
      () => json(500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } }),
      () => json(429, { error: { code: 'RATE_LIMITED', message: 'Too many' } }),
      () => json(408, {}),
    ];
    for (const respond of answers) {
      expect((await errorOf(client(respond).api.config())).kind).toBe('offline');
    }
  });

  it('401 is "unauthorized", 426 "outdated", other errors carry the server message', async () => {
    const unauthorized = client(() =>
      json(401, { error: { code: 'UNAUTHORIZED', message: 'Please log in.' } }),
    );
    expect((await errorOf(unauthorized.api.config())).kind).toBe('unauthorized');
    const outdated = client(() =>
      json(426, { error: { code: 'AGENT_OUTDATED', message: 'Install version 1.0.0' } }),
    );
    expect(await errorOf(outdated.api.config())).toMatchObject({
      kind: 'outdated',
      message: 'Install version 1.0.0',
    });
    const bad = client(() => json(400, { error: { code: 'VALIDATION_ERROR', message: 'bad' } }));
    expect(await errorOf(bad.api.heartbeat([]))).toMatchObject({
      kind: 'rejected',
      code: 'VALIDATION_ERROR',
    });
  });

  it('refuses an answer that does not match the schema', async () => {
    const { api } = client(() => json(200, { data: { id: 'not-a-session' } }));
    expect((await errorOf(api.startSession())).kind).toBe('rejected');
  });
});
