import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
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
        `content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://localhost:5180; img-src 'self' data:"`,
      ),
  };
}

export default defineConfig({
  root: 'src/renderer',
  // Relative paths: the packaged app loads index.html from disk (file://).
  base: './',
  plugins: [react(), tailwindcss(), devCsp()],
  build: { outDir: '../../dist/renderer', emptyOutDir: true },
  server: { port: 5180, strictPort: true },
});
