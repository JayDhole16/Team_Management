/**
 * Starting allowlist for company MacBooks (PRD Q4 and BUILD_PLAN Phase 10). Seeded once, when
 * the restricted-mode settings row is created; the owner edits it on the Access rules page and
 * finalises it after a few days of learn mode. Every bundle id must be checked on a real Mac
 * (`osascript -e 'id of app "Visual Studio Code"'`). Antigravity is left out until its app id and
 * domains are confirmed (docs/MANUAL_TASKS.md).
 */
export const DEFAULT_ALLOWED_APPS: readonly { value: string; label: string }[] = [
  { value: 'com.microsoft.VSCode', label: 'Visual Studio Code' },
  { value: 'com.docker.docker', label: 'Docker Desktop' },
  { value: 'com.apple.Terminal', label: 'Terminal' },
  { value: 'com.google.Chrome', label: 'Google Chrome' },
  { value: 'com.microsoft.Excel', label: 'Microsoft Excel' },
  { value: 'com.mongodb.compass', label: 'MongoDB Compass' },
  { value: 'com.canva.CanvaDesktop', label: 'Canva' },
  { value: 'com.github.GitHubClient', label: 'GitHub Desktop' },
  { value: 'com.openai.chat', label: 'ChatGPT' },
  { value: 'com.anthropic.claudefordesktop', label: 'Claude' },
];

export const DEFAULT_ALLOWED_DOMAINS: readonly { value: string; label: string }[] = [
  { value: 'github.com', label: 'GitHub' },
  { value: 'githubusercontent.com', label: 'GitHub (files)' },
  { value: 'githubassets.com', label: 'GitHub (assets)' },
  { value: 'docker.com', label: 'Docker' },
  { value: 'docker.io', label: 'Docker Hub' },
  { value: 'render.com', label: 'Render' },
  { value: 'mongodb.com', label: 'MongoDB' },
  { value: 'vercel.com', label: 'Vercel' },
  { value: 'vercel.app', label: 'Vercel apps' },
  { value: 'hostinger.com', label: 'Hostinger' },
  { value: 'railway.com', label: 'Railway' },
  { value: 'railway.app', label: 'Railway apps' },
  { value: 'chatgpt.com', label: 'ChatGPT' },
  { value: 'openai.com', label: 'OpenAI' },
  { value: 'claude.ai', label: 'Claude' },
  { value: 'anthropic.com', label: 'Anthropic' },
  { value: 'groq.com', label: 'Groq' },
  { value: 'canva.com', label: 'Canva' },
  { value: 'office.com', label: 'Microsoft Office' },
  { value: 'microsoftonline.com', label: 'Microsoft sign-in' },
  { value: 'ocsp.apple.com', label: 'Apple certificate checks' },
  { value: 'ocsp2.apple.com', label: 'Apple certificate checks' },
  { value: 'crl.apple.com', label: 'Apple certificate checks' },
  { value: 'valid.apple.com', label: 'Apple certificate checks' },
];
