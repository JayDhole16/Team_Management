import { describe, expect, it } from 'vitest';
import {
  AcceptConsentInputSchema,
  CameraCheckResultSchema,
  IPC,
  LoginInputSchema,
  NoInputSchema,
} from './ipc-contract';

describe('IPC contract', () => {
  it('channel names are unique and namespaced', () => {
    const names = Object.values(IPC);
    expect(new Set(names).size).toBe(names.length);
    // agent: the main window; check: the camera check window; notice: the block notice window
    // (check: and notice: are accepted only from their own page).
    for (const name of names) expect(name).toMatch(/^(agent|check|notice):[a-z-]+$/);
  });

  it('camera check result: numbers only, nothing else rides along', () => {
    const ok = { cameraAvailable: true, facePresent: true, score: 0.4 };
    expect(CameraCheckResultSchema.safeParse(ok).success).toBe(true);
    expect(CameraCheckResultSchema.safeParse({ ...ok, score: null }).success).toBe(true);
    expect(
      CameraCheckResultSchema.safeParse({ ...ok, frame: 'data:image/jpeg;base64,' }).success,
    ).toBe(false);
    expect(CameraCheckResultSchema.safeParse({ ...ok, score: -1 }).success).toBe(false);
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
    expect(AcceptConsentInputSchema.safeParse({ version: '2026-12-v3' }).success).toBe(true);
    expect(AcceptConsentInputSchema.safeParse({ version: '' }).success).toBe(false);
    expect(NoInputSchema.safeParse(undefined).success).toBe(true);
    expect(NoInputSchema.safeParse({ any: 1 }).success).toBe(false);
  });
});
