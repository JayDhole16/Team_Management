/**
 * The agent's own pages and how to recognise them (IPC sender checks, camera permission).
 * Pure, so it has unit tests; window.ts feeds it the real base URL.
 */
export type AgentPage = 'index' | 'check' | 'notice';

/** `base` is the Vite dev server ("http://localhost:5180/") or the renderer folder (file:). */
export function pageUrl(base: string, page: AgentPage): string {
  return new URL(`${page}.html`, base.endsWith('/') ? base : `${base}/`).toString();
}

/** True when `url` shows exactly this page of ours (not another file, origin or page). */
export function isPage(url: string | undefined, base: string, page: AgentPage): boolean {
  if (!url) return false;
  let u: URL;
  let own: URL;
  try {
    u = new URL(url);
    own = new URL(pageUrl(base, page));
  } catch {
    return false;
  }
  if (own.protocol === 'file:') return u.protocol === 'file:' && u.pathname === own.pathname;
  // The dev server serves index.html at "/" too.
  const path = u.pathname === '/' ? '/index.html' : u.pathname;
  return u.origin === own.origin && path === own.pathname;
}
