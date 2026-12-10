import { describe, expect, it } from 'vitest';
import { appNotice, noticeMs, siteNotice, WORKDAY_NOTICE_MS, workdayNotice } from './notice-text';

describe('restricted mode notices', () => {
  it('an app gets a countdown to when it closes', () => {
    const n = appNotice('Spotify', 30, 1_000);
    expect(n).toEqual({
      title: 'Spotify will close',
      body: 'Spotify is not allowed during work sessions. Save your work now.',
      closesAt: 31_000,
    });
    expect(noticeMs(n, 1_000)).toBe(33_000);
  });

  it('an allowed app opened with its own proxy settings is told why it closes', () => {
    const n = appNotice('Google Chrome', 30, 0, 'own-proxy');
    expect(n.body).toContain('opened with its own proxy settings');
    expect(n.body).toContain('open it the normal way');
  });

  it('a website notice names the site and goes away by itself', () => {
    const n = siteNotice('youtube.com');
    expect(n.body).toContain('youtube.com is not allowed');
    expect(n.closesAt).toBeNull();
    expect(noticeMs(n, 0)).toBe(8_000);
  });
});

describe('working-day notices (Phase 16)', () => {
  it('stay longer than a website notice and have no countdown', () => {
    const n = workdayNotice({ title: 'Your break time is up', body: 'Please resume work.' });
    expect(n).toMatchObject({ title: 'Your break time is up', closesAt: null });
    expect(noticeMs(n, 0)).toBe(WORKDAY_NOTICE_MS);
    expect(noticeMs(siteNotice('x.com'), 0)).toBe(8_000);
  });
});
