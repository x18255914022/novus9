import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: { '@novus/shared': fileURLToPath(new URL('./shared/src/index.ts', import.meta.url)) }
  },
  test: {
    include: ['apps/server/test/**/*.pg.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000
  }
});
