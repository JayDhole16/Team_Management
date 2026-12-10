import { describe, expect, it } from 'vitest';
import {
  AcceptConsentInputSchema,
  CameraCheckResultSchema,
  IPC,
  LoginInputSchema,
  NoInputSchema,
  RequestExtraBreakInputSchema,
  SetWorkingOnInputSchema,
  StopSessionInputSchema,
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
    expect(AcceptConsentInputSchema.safeParse({ version: '2026-12-v4' }).success).toBe(true);
    expect(AcceptConsentInputSchema.safeParse({ version: '' }).success).toBe(false);
    expect(NoInputSchema.safeParse(undefined).success).toBe(true);
    expect(NoInputSchema.safeParse({ any: 1 }).success).toBe(false);
  });

  it('working on: one task id or null, nothing else', () => {
    const id = '44444444-4444-4444-8444-444444444444';
    expect(SetWorkingOnInputSchema.safeParse({ taskId: id }).success).toBe(true);
    expect(SetWorkingOnInputSchema.safeParse({ taskId: null }).success).toBe(true);
    expect(SetWorkingOnInputSchema.safeParse({ taskId: 'logo' }).success).toBe(false);
    expect(SetWorkingOnInputSchema.safeParse({ taskId: id, price: 1 }).success).toBe(false);
  });

  it('stop: a break choice or nothing; extra break: whole minutes from 5 to 60 (Phase 16)', () => {
    expect(StopSessionInputSchema.safeParse(undefined).success).toBe(true);
    expect(StopSessionInputSchema.safeParse({ breakKind: 'LUNCH' }).success).toBe(true);
    expect(StopSessionInputSchema.safeParse({ breakKind: 'EXTRA' }).success).toBe(true);
    expect(StopSessionInputSchema.safeParse({ breakKind: 'UNSPECIFIED' }).success).toBe(false);
    expect(StopSessionInputSchema.safeParse({ breakKind: 'TEA', minutes: 90 }).success).toBe(false);
    expect(RequestExtraBreakInputSchema.safeParse({ minutes: 20 }).success).toBe(true);
    expect(RequestExtraBreakInputSchema.safeParse({ minutes: 4 }).success).toBe(false);
    expect(RequestExtraBreakInputSchema.safeParse({ minutes: 61 }).success).toBe(false);
    expect(RequestExtraBreakInputSchema.safeParse({ minutes: 12.5 }).success).toBe(false);
    expect(RequestExtraBreakInputSchema.safeParse({ minutes: 20, id: 'x' }).success).toBe(false);
  });
});
