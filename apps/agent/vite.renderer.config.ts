import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/**
 * The page's Content-Security-Policy (index.html) allows only our own files. The Vite dev server
 * needs inline scripts (React refresh) and its websocket, so only `vite serve` relaxes it.
 */
function devCsp(): Plugin {
  return {
    name: 'agent-dev-csp',
    apply: 'serve',
    transformIndexHtml: (html) =>
      html.replace(
        /content="default-src 'none';[^"]*"/,
        `content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:5180; img-src 'self' data:; media-src 'self' mediastream: blob:"`,
      ),
  };
}

export default defineConfig({
  root: 'src/renderer',
  // Relative paths: the packaged app loads index.html from disk (file://).
  base: './',
  plugins: [react(), tailwindcss(), devCsp()],
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    // The agent window, the restricted-mode notice and the camera check window (face models in public/models, copied by
    // `pnpm models`; the face library is about 1.5 MB).
    chunkSizeWarningLimit: 2500,
    rolldownOptions: {
      input: {
        index: fileURLToPath(new URL('./src/renderer/index.html', import.meta.url)),
        check: fileURLToPath(new URL('./src/renderer/check.html', import.meta.url)),
        notice: fileURLToPath(new URL('./src/renderer/notice.html', import.meta.url)),
      },
    },
  },
  server: { port: 5180, strictPort: true },
});
