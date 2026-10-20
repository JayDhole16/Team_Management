import { builtinModules } from 'node:module';
import { defineConfig, type UserConfig } from 'vite';

/** Node builtins and Electron stay external; everything else (zod, @lk/shared) is bundled, so
 *  the packaged app needs no node_modules. */
const external = ['electron', ...builtinModules, ...builtinModules.map((m) => `node:${m}`)];

/** A CommonJS bundle for Electron's main or (sandboxed) preload process. */
export function nodeBundle(entry: string, outDir: string, define: UserConfig['define'] = {}) {
  return defineConfig({
    define,
    build: {
      ssr: entry,
      outDir,
      emptyOutDir: true,
      target: 'node22',
      sourcemap: true,
      minify: false,
      rolldownOptions: {
        external,
        output: { format: 'cjs', entryFileNames: 'index.cjs' },
      },
    },
    ssr: { noExternal: true },
  });
}
