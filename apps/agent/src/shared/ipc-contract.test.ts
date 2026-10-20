import { describe, expect, it } from 'vitest';
import { AcceptConsentInputSchema, IPC, LoginInputSchema, NoInputSchema } from './ipc-contract';

describe('IPC contract', () => {
  it('channel names are unique and namespaced', () => {
    const names = Object.values(IPC);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^agent:[a-z-]+$/);
  });

  it('login input: trimmed email, extra fields refused', () => {
    expect(LoginInputSchema.parse({ email: ' a@b.co ', password: 'pw' })).toEqual({
      email: 'a@b.co',
      password: 'pw',
    });
    expect(LoginInputSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
    expect(
      LoginInputSchema.safeParse({ email: 'a@b.co', password: 'pw', serverUrl: 'x' }).success,
    ).toBe(false);
    expect(LoginInputSchema.safeParse({ email: 'a@b.co', password: 'p'.repeat(129) }).success).toBe(
      false,
    );
  });

  it('consent input and payload-free channels', () => {
    expect(AcceptConsentInputSchema.safeParse({ version: '2026-10-v2' }).success).toBe(true);
    expect(AcceptConsentInputSchema.safeParse({ version: '' }).success).toBe(false);
    expect(NoInputSchema.safeParse(undefined).success).toBe(true);
    expect(NoInputSchema.safeParse({ any: 1 }).success).toBe(false);
  });
});
