import { defineConfig } from 'vitest/config';

// Unit tests only (pure logic with fakes); the Electron e2e test lives in e2e/.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
