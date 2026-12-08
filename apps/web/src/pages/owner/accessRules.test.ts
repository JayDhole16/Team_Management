import type { AllowlistEntry, BlockedAttemptGroup } from '@lk/shared';
import { describe, expect, it } from 'vitest';
import {
  allowDraft,
  allowHint,
  appDraft,
  attemptBadge,
  attemptName,
  deviceSummaryText,
  entriesOf,
  ownEffectiveNote,
  ownSummaryText,
  siteDraft,
  winAppDraft,
} from './accessRules';

const AT = '2026-12-08T10:00:00.000Z';
const ID = '11111111-1111-4111-8111-111111111111';

const entry = (over: Partial<AllowlistEntry>): AllowlistEntry => ({
  id: ID,
  kind: 'APP',
  value: 'com.example.app',
  label: 'Example',
  publisher: null,
  enabled: true,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

const group = (over: Partial<BlockedAttemptGroup>): BlockedAttemptGroup => ({
  kind: 'DOMAIN',
  value: 'youtube.com',
  label: null,
  publisher: null,
  blocked: false,
  count: 3,
  employees: [{ id: ID, name: 'Neha' }],
  firstAt: AT,
  lastAt: AT,
  allowed: false,
  ...over,
});

describe('entriesOf', () => {
  it('keeps one kind, sorted by name without case', () => {
    const list = [
      entry({ label: 'zoom' }),
      entry({ kind: 'DOMAIN', label: 'github.com' }),
      entry({ label: 'Canva' }),
      entry({ label: 'chrome' }),
    ];
    expect(entriesOf(list, 'APP').map((e) => e.label)).toEqual(['Canva', 'chrome', 'zoom']);
    expect(entriesOf(list, 'DOMAIN').map((e) => e.label)).toEqual(['github.com']);
  });
});

describe('deviceSummaryText', () => {
  it('says when no company MacBook agent is signed in', () => {
    expect(
      deviceSummaryText({ total: 0, enforcing: 0, logOnly: 0, paused: 0, notSetUp: 0, unknown: 0 }),
    ).toBe('No company MacBook agent is signed in yet.');
  });

  it('lists only the non-zero groups', () => {
    expect(
      deviceSummaryText({ total: 3, enforcing: 1, logOnly: 0, paused: 0, notSetUp: 1, unknown: 1 }),
    ).toBe(
      '3 company MacBooks: 1 blocking, 1 not set up or used on another computer, 1 not reported yet.',
    );
    expect(
      deviceSummaryText({ total: 2, enforcing: 0, logOnly: 1, paused: 1, notSetUp: 0, unknown: 0 }),
    ).toBe('2 company MacBooks: 1 log only, 1 not in a work session (nothing blocked).');
  });
});

describe('blocked attempts', () => {
  it('badges: blocked, would be blocked, allowed now', () => {
    expect(attemptBadge(group({ blocked: true }))).toEqual({ label: 'Blocked', tone: 'red' });
    expect(attemptBadge(group({ blocked: false }))).toEqual({
      label: 'Would be blocked',
      tone: 'amber',
    });
    expect(attemptBadge(group({ blocked: true, allowed: true })).label).toBe('Allowed now');
  });

  it('shows the app name when the Mac gave one', () => {
    expect(attemptName(group({ kind: 'APP', value: 'com.spotify.client', label: 'Spotify' }))).toBe(
      'Spotify',
    );
    expect(attemptName(group({}))).toBe('youtube.com');
  });

  it('Allow adds the app with its name, or the website as itself', () => {
    expect(
      allowDraft(group({ kind: 'APP', value: 'com.spotify.client', label: 'Spotify' })),
    ).toEqual({ kind: 'APP', value: 'com.spotify.client', label: 'Spotify' });
    expect(allowDraft(group({ kind: 'APP', value: 'com.x.y', label: null }))).toEqual({
      kind: 'APP',
      value: 'com.x.y',
      label: 'com.x.y',
    });
    expect(allowDraft(group({}))).toEqual({
      kind: 'DOMAIN',
      value: 'youtube.com',
      label: 'youtube.com',
    });
  });

  it('Allow keeps long names within the 80-character label limit', () => {
    const draft = allowDraft(group({ kind: 'APP', value: 'com.x.y', label: 'A'.repeat(200) }));
    expect(draft.label).toHaveLength(80);
  });

  it('no Allow for an app without an app id or outside Applications, with the reason', () => {
    expect(allowHint(group({}))).toBeNull();
    expect(
      allowHint(group({ kind: 'APP', value: 'com.spotify.client', label: 'Spotify' })),
    ).toBeNull();
    expect(allowHint(group({ kind: 'APP', value: 'name:My-Game', label: 'My Game' }))).toContain(
      'no app id',
    );
    const outside = group({
      kind: 'APP',
      value: 'com.google.Chrome',
      label: 'Chrome (outside Applications)',
      allowed: true,
    });
    expect(allowHint(outside)).toContain('outside the Applications folder');
    // Its id is on the list, but this copy is still blocked: never "Allowed now".
    expect(attemptBadge(outside).label).toBe('Would be blocked');
  });
});

describe('add forms', () => {
  it('an app needs a name and a valid app id', () => {
    expect(appDraft('', 'com.microsoft.VSCode')).toMatchObject({ ok: false, field: 'label' });
    expect(appDraft('VS Code', 'Visual Studio Code')).toMatchObject({ ok: false, field: 'value' });
    expect(appDraft(' VS Code ', ' com.microsoft.VSCode ')).toEqual({
      ok: true,
      body: { kind: 'APP', value: 'com.microsoft.VSCode', label: 'VS Code' },
    });
  });

  it('a website is cleaned up to its name', () => {
    expect(siteDraft('https://GitHub.com/org/repo?x=1')).toEqual({
      ok: true,
      body: { kind: 'DOMAIN', value: 'github.com', label: 'github.com' },
    });
    expect(siteDraft('*.vercel.app')).toMatchObject({ ok: true, body: { value: 'vercel.app' } });
  });

  it('refuses things that are not a website name', () => {
    for (const bad of ['', 'localhost', '192.168.1.10', 'not a site', 'http://[::1]/']) {
      expect(siteDraft(bad)).toMatchObject({ ok: false, field: 'value' });
    }
  });
});

describe('own laptops (Phase 10b)', () => {
  it('says what actually applies when the main switch is lower', () => {
    expect(ownEffectiveNote('ENFORCE', 'ENFORCE')).toBeNull();
    expect(ownEffectiveNote('ENFORCE', 'LEARN')).toBeNull();
    expect(ownEffectiveNote('OFF', 'OFF')).toBeNull();
    expect(ownEffectiveNote('OFF', 'ENFORCE')).toBe(
      'Restricted mode is Off above, so nothing runs on own laptops.',
    );
    expect(ownEffectiveNote('LEARN', 'ENFORCE')).toBe(
      'Restricted mode is on Learn above, so own laptops only log.',
    );
  });

  it('sums up own laptops', () => {
    const none = { total: 0, enforcing: 0, logOnly: 0, paused: 0, off: 0, unknown: 0 };
    expect(ownSummaryText(none)).toBe('No own laptop has reported yet.');
    expect(ownSummaryText({ ...none, total: 3, enforcing: 1, paused: 1, off: 1 })).toBe(
      '3 own laptops: 1 blocking, 1 not in a work session (nothing changed), 1 off (switch Off, or consent not accepted yet).',
    );
  });

  it('checks the add-a-Windows-app form', () => {
    expect(winAppDraft('VS Code', 'C:\\Program Files\\Microsoft VS Code\\Code.exe', '')).toEqual({
      ok: true,
      body: { kind: 'WIN_APP', value: 'code.exe', label: 'VS Code' },
    });
    expect(winAppDraft('VS Code', 'Code.exe', '  Microsoft   Corporation ')).toEqual({
      ok: true,
      body: {
        kind: 'WIN_APP',
        value: 'code.exe',
        label: 'VS Code',
        publisher: 'Microsoft Corporation',
      },
    });
    expect(winAppDraft('', 'Code.exe', '')).toMatchObject({ ok: false, field: 'label' });
    expect(winAppDraft('Code', 'Code', '')).toMatchObject({ ok: false, field: 'value' });
    expect(winAppDraft('Code', 'Code.exe', 'x'.repeat(201))).toMatchObject({
      ok: false,
      field: 'publisher',
    });
  });

  it('allows a blocked Windows program with the publisher that signed it', () => {
    const g = group({
      kind: 'WIN_APP',
      value: 'spotify.exe',
      label: 'Spotify',
      publisher: 'Spotify AB',
    });
    expect(allowDraft(g)).toEqual({
      kind: 'WIN_APP',
      value: 'spotify.exe',
      label: 'Spotify',
      publisher: 'Spotify AB',
    });
    expect(allowDraft({ ...g, publisher: null })).toEqual({
      kind: 'WIN_APP',
      value: 'spotify.exe',
      label: 'Spotify',
    });
    expect(allowHint(g)).toBeNull();
    expect(allowHint({ ...g, value: 'not a program' })).toBe(
      'This program name cannot be put on the list.',
    );
  });
});
