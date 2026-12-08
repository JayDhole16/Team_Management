import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HELPER_ARGS,
  HELPER_BOOTSTRAP,
  HelperError,
  WinHelper,
  type HelperChild,
} from './win-helper';

/** A helper process driven by the test: it answers requests with `answer`. */
class FakeChild implements HelperChild {
  written: string[] = [];
  ended = false;
  killed = false;
  private lineListeners: ((line: string) => void)[] = [];
  private exitListeners: (() => void)[] = [];
  /** Requests seen (after the script line). */
  requests: { id: number; cmd: string; [k: string]: unknown }[] = [];
  answer: ((req: { id: number; cmd: string }) => unknown) | null = () => true;
  ready = true;

  write(line: string) {
    this.written.push(line);
    if (this.written.length === 1) {
      if (this.ready) queueMicrotask(() => this.emit('LK1 {"ready":true,"pid":42}'));
      return;
    }
    const req = JSON.parse(line) as { id: number; cmd: string };
    this.requests.push(req);
    if (!this.answer) return; // stuck
    const data = this.answer(req);
    queueMicrotask(() => {
      this.emit('some stray output');
      this.emit(
        data instanceof Error
          ? `LK1 ${JSON.stringify({ id: req.id, ok: false, error: data.message })}`
          : `LK1 ${JSON.stringify({ id: req.id, ok: true, data })}`,
      );
    });
  }
  end() {
    this.ended = true;
  }
  kill() {
    this.killed = true;
    this.exit();
  }
  onLine(l: (line: string) => void) {
    this.lineListeners.push(l);
  }
  onExit(l: () => void) {
    this.exitListeners.push(l);
  }
  emit(line: string) {
    for (const l of this.lineListeners) l(line);
  }
  exit() {
    for (const l of this.exitListeners) l();
  }
}

function setup(opts: { ready?: boolean } = {}) {
  const children: FakeChild[] = [];
  let now = 0;
  const helper = new WinHelper({
    spawn: () => {
      const c = new FakeChild();
      c.ready = opts.ready ?? true;
      children.push(c);
      return c;
    },
    script: 'Write-Output 1',
    startTimeoutMs: 1_000,
    idleMs: 5_000,
    retryAfterMs: 60_000,
    now: () => now,
  });
  return {
    helper,
    children,
    last: () => children[children.length - 1] as FakeChild,
    advance: (ms: number) => (now += ms),
  };
}

describe('WinHelper', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts PowerShell with a readable command and the script as the first line', async () => {
    expect(HELPER_ARGS.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-Command']);
    expect(HELPER_BOOTSTRAP).not.toContain('"');
    const t = setup();
    await expect(t.helper.request('ping')).resolves.toBe(true);
    const c = t.last();
    expect(Buffer.from(c.written[0] ?? '', 'base64').toString('utf8')).toBe('Write-Output 1');
    expect(c.requests).toEqual([{ id: 1, cmd: 'ping' }]);
  });

  it('sends one request at a time; stray output is ignored', async () => {
    const t = setup();
    const a = t.helper.request('apps');
    const b = t.helper.request('proxy-get');
    await expect(Promise.all([a, b])).resolves.toEqual([true, true]);
    expect(t.last().requests.map((r) => r.cmd)).toEqual(['apps', 'proxy-get']);
    expect(t.children).toHaveLength(1);
  });

  it('a failed request rejects without stopping the helper', async () => {
    const t = setup();
    await t.helper.request('ping');
    t.last().answer = () => new Error('C:\\secret\\path not found');
    const err = await t.helper.request('signers').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HelperError);
    // The helper's own message (it may name a path) is never passed on.
    expect((err as Error).message).toBe('request failed');
    expect(t.last().killed).toBe(false);
  });

  it('a helper that stops answering is replaced, and armed again first', async () => {
    const t = setup();
    await t.helper.arm(28100, { flags: 1 });
    const first = t.last();
    first.answer = null;
    const stuck = t.helper.request('apps', {}, 2_000);
    stuck.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(stuck).rejects.toThrow('timed out');
    expect(first.killed).toBe(true);
    await expect(t.helper.request('ping')).resolves.toBe(true);
    const second = t.last();
    expect(second).not.toBe(first);
    expect(second.requests.map((r) => r.cmd)).toEqual(['arm', 'ping']);
    expect(second.requests[0]).toMatchObject({ port: 28100, backup: { flags: 1 }, guard: null });
  });

  it('a helper that exits fails its requests; the next request starts a new one', async () => {
    const t = setup();
    await t.helper.request('ping');
    t.last().answer = null;
    const pending = t.helper.request('apps');
    pending.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(0);
    t.last().exit();
    await expect(pending).rejects.toThrow('exited');
    await t.helper.request('ping');
    expect(t.children).toHaveLength(2);
  });

  it('a helper that cannot start is not tried again for a minute', async () => {
    const t = setup({ ready: false });
    const first = t.helper.request('ping');
    first.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(first).rejects.toThrow('start timed out');
    await expect(t.helper.request('ping')).rejects.toThrow('unavailable');
    expect(t.children).toHaveLength(1);
    t.advance(60_000);
    const again = t.helper.request('ping');
    again.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(again).rejects.toThrow();
    expect(t.children).toHaveLength(2);
  });

  it('stops when unused, but never while armed', async () => {
    const t = setup();
    await t.helper.request('ping');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.last().ended).toBe(true);
    expect(t.helper.running).toBe(false);

    await t.helper.arm(28100, null);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.last().ended).toBe(false);
    await t.helper.disarm();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.last().ended).toBe(true);
  });

  it('close() ends stdin (an armed helper then restores) and never starts again', async () => {
    const t = setup();
    await t.helper.arm(28100, null);
    t.helper.close();
    expect(t.last().ended).toBe(true);
    expect(t.last().killed).toBe(false);
    await expect(t.helper.request('ping')).rejects.toThrow('closed');
  });
});
