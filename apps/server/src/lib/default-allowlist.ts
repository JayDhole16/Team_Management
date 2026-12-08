/**
 * Starting allowlist for company MacBooks (PRD Q4 and BUILD_PLAN Phase 10, plus Google search,
 * PowerPoint, Excel and WhatsApp for conversation and daily tasks, decided 2026-12-08). Seeded
 * once, when the restricted-mode settings row is created; the owner edits it on the Access rules
 * page (blocked items can be allowed with one tap). Every bundle id must be checked on a real Mac
 * (`osascript -e 'id of app "Visual Studio Code"'`). Antigravity is left out until its app id and
 * domains are confirmed (docs/MANUAL_TASKS.md).
 */
export const DEFAULT_ALLOWED_APPS: readonly { value: string; label: string }[] = [
  { value: 'com.microsoft.VSCode', label: 'Visual Studio Code' },
  { value: 'com.docker.docker', label: 'Docker Desktop' },
  { value: 'com.apple.Terminal', label: 'Terminal' },
  { value: 'com.google.Chrome', label: 'Google Chrome' },
  { value: 'com.microsoft.Excel', label: 'Microsoft Excel' },
  { value: 'com.microsoft.Powerpoint', label: 'Microsoft PowerPoint' },
  { value: 'net.whatsapp.WhatsApp', label: 'WhatsApp' },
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
  // Google search only: www.google.com, not google.com, which would open every Google service
  // (Drive, Translate, YouTube sign-in ...). The same host also serves Images and Maps.
  { value: 'www.google.com', label: 'Google search' },
  { value: 'www.google.co.in', label: 'Google search (India)' },
  { value: 'gstatic.com', label: 'Google search (images and styles)' },
  // Excel and PowerPoint: the apps, their sign-in and the web versions.
  { value: 'office.com', label: 'Microsoft Office' },
  { value: 'microsoft365.com', label: 'Microsoft 365' },
  { value: 'office.net', label: 'Microsoft Office (files and styles)' },
  { value: 'officeapps.live.com', label: 'Microsoft Office (web apps)' },
  { value: 'onedrive.live.com', label: 'Microsoft OneDrive' },
  { value: 'sharepoint.com', label: 'Microsoft OneDrive (work files)' },
  { value: 'microsoftonline.com', label: 'Microsoft sign-in' },
  { value: 'login.live.com', label: 'Microsoft sign-in (personal accounts)' },
  { value: 'msauth.net', label: 'Microsoft sign-in (page styles)' },
  { value: 'msftauth.net', label: 'Microsoft sign-in (page styles)' },
  // WhatsApp app and WhatsApp Web (web.whatsapp.com), with its media servers.
  { value: 'whatsapp.com', label: 'WhatsApp' },
  { value: 'whatsapp.net', label: 'WhatsApp (messages and media)' },
  { value: 'ocsp.apple.com', label: 'Apple certificate checks' },
  { value: 'ocsp2.apple.com', label: 'Apple certificate checks' },
  { value: 'crl.apple.com', label: 'Apple certificate checks' },
  { value: 'valid.apple.com', label: 'Apple certificate checks' },
];

/**
 * Starting Windows programs for employees' own laptops (Phase 10b), the Windows versions of the
 * Mac apps above. Added once per install by the seed. The publisher (who signed the program) was
 * read on a real Windows 11 laptop for the ones that have it (2026-12-08). Store apps such as
 * WhatsApp carry no signature on the program file, and the rest could not be checked there, so
 * they have none: any program with that file name passes until the owner adds the publisher
 * (docs/MANUAL_TASKS.md, Phase 10b). Antigravity is left out, as on the Mac list.
 */
export const DEFAULT_ALLOWED_WINDOWS_APPS: readonly {
  value: string;
  label: string;
  publisher: string | null;
}[] = [
  { value: 'code.exe', label: 'Visual Studio Code', publisher: 'Microsoft Corporation' },
  { value: 'docker desktop.exe', label: 'Docker Desktop', publisher: 'Docker Inc' },
  { value: 'windowsterminal.exe', label: 'Windows Terminal', publisher: 'Microsoft Corporation' },
  { value: 'chrome.exe', label: 'Google Chrome', publisher: 'Google LLC' },
  { value: 'excel.exe', label: 'Microsoft Excel', publisher: 'Microsoft Corporation' },
  { value: 'powerpnt.exe', label: 'Microsoft PowerPoint', publisher: 'Microsoft Corporation' },
  { value: 'whatsapp.root.exe', label: 'WhatsApp', publisher: null },
  { value: 'mongodbcompass.exe', label: 'MongoDB Compass', publisher: null },
  { value: 'canva.exe', label: 'Canva', publisher: null },
  { value: 'githubdesktop.exe', label: 'GitHub Desktop', publisher: null },
  { value: 'chatgpt.exe', label: 'ChatGPT', publisher: null },
  { value: 'claude.exe', label: 'Claude', publisher: null },
];
