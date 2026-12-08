import { describe, expect, it } from 'vitest';
import { isPage, pageUrl } from './pages';

const dev = 'http://localhost:5180/';
const file = 'file:///C:/Program%20Files/Agent/resources/app.asar/dist/renderer/';

describe('agent pages', () => {
  it('builds page addresses for dev and packaged runs', () => {
    expect(pageUrl(dev, 'check')).toBe('http://localhost:5180/check.html');
    expect(pageUrl(file.slice(0, -1), 'index')).toBe(`${file}index.html`);
  });

  it('tells the main page and the check page apart (dev server)', () => {
    expect(isPage('http://localhost:5180/', dev, 'index')).toBe(true);
    expect(isPage('http://localhost:5180/index.html', dev, 'index')).toBe(true);
    expect(isPage('http://localhost:5180/check.html', dev, 'index')).toBe(false);
    expect(isPage('http://localhost:5180/check.html', dev, 'check')).toBe(true);
    expect(isPage('http://localhost:5181/check.html', dev, 'check')).toBe(false);
    expect(isPage('http://localhost:5180/notice.html', dev, 'notice')).toBe(true);
    expect(isPage('http://localhost:5180/notice.html', dev, 'index')).toBe(false);
  });

  it('packaged: only our own files', () => {
    expect(isPage(`${file}check.html`, file, 'check')).toBe(true);
    expect(isPage(`${file}index.html`, file, 'check')).toBe(false);
    expect(isPage('file:///C:/Users/x/Downloads/check.html', file, 'check')).toBe(false);
    expect(isPage('https://evil.example/check.html', file, 'check')).toBe(false);
    expect(isPage(undefined, file, 'check')).toBe(false);
    expect(isPage('not a url', file, 'check')).toBe(false);
  });
});
