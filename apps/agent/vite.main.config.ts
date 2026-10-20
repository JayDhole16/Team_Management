import { readFileSync } from 'node:fs';
import { nodeBundle } from './vite.shared.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

// The server address is fixed at build time (ARCHITECTURE section 13, point 4):
//   AGENT_SERVER_URL=https://work.example.com pnpm --filter agent package
// A packaged build accepts plain http only when built with AGENT_ALLOW_HTTP=1 (a test build for
// the MacBook over Wi-Fi: http://<laptop LAN IP>:4000). In development the API runs on :4000 and
// the website on :5173.
const serverUrl = process.env.AGENT_SERVER_URL ?? 'http://localhost:4000';
const webUrl =
  process.env.AGENT_WEB_URL ??
  (serverUrl === 'http://localhost:4000' ? 'http://localhost:5173' : serverUrl);

export default nodeBundle('src/main/index.ts', 'dist/main', {
  __AGENT_SERVER_URL__: JSON.stringify(serverUrl),
  __AGENT_WEB_URL__: JSON.stringify(webUrl),
  __AGENT_VERSION__: JSON.stringify(pkg.version),
  __AGENT_ALLOW_HTTP__: JSON.stringify(process.env.AGENT_ALLOW_HTTP === '1'),
});
