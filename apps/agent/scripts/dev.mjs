// `pnpm agent:dev`: the renderer on the Vite dev server (port 5180), main + preload rebuilt on
// change, and Electron restarted after each rebuild. The API must be running (`pnpm dev`).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { build, createServer } from 'vite';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const renderer = await createServer({ configFile: 'vite.renderer.config.ts' });
await renderer.listen();
const rendererUrl = 'http://localhost:5180/';

let child = null;
let restarting = false;
function startElectron() {
  // ELECTRON_RUN_AS_NODE (set in VS Code's terminal) would start Electron as plain Node.
  const env = { ...process.env, VITE_DEV_SERVER_URL: rendererUrl };
  delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(electronPath, ['.'], { stdio: 'inherit', env });
  child.on('exit', (code) => {
    if (restarting) return;
    // Quit from the tray ends the dev run.
    void renderer.close();
    process.exit(code ?? 0);
  });
}
function restartElectron() {
  if (!child) return startElectron();
  restarting = true;
  child.once('exit', () => {
    restarting = false;
    startElectron();
  });
  child.kill();
}

let pending = 2;
for (const configFile of ['vite.main.config.ts', 'vite.preload.config.ts']) {
  const watcher = await build({ configFile, build: { watch: {} }, logLevel: 'warn' });
  watcher.on('event', (event) => {
    if (event.code === 'ERROR') console.error(event.error);
    if (event.code !== 'END') return;
    if (pending > 0) {
      pending -= 1;
      if (pending === 0) startElectron();
    } else {
      console.log('[dev] main/preload rebuilt, restarting Electron');
      restartElectron();
    }
  });
}
