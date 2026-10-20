// `pnpm --filter agent package` refuses to build without a server address, so a test build never
// silently points at http://localhost:4000 (see vite.main.config.ts).
const url = process.env.AGENT_SERVER_URL;
if (!url) {
  console.error(
    'Set AGENT_SERVER_URL first, e.g. AGENT_SERVER_URL=https://work.example.com pnpm --filter agent package\n' +
      '(a Wi-Fi test build: AGENT_SERVER_URL=http://<laptop LAN IP>:4000 AGENT_ALLOW_HTTP=1)',
  );
  process.exit(1);
}
if (url.startsWith('http:') && process.env.AGENT_ALLOW_HTTP !== '1') {
  console.error('A packaged agent uses https only. For a Wi-Fi test build add AGENT_ALLOW_HTTP=1.');
  process.exit(1);
}
console.log(`Building the agent for ${new URL(url).origin}`);
