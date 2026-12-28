import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: { '@novus/shared': fileURLToPath(new URL('./shared/src/index.ts', import.meta.url)) }
  },
  test: {
    include: [
      'shared/test/**/*.test.ts',
      'apps/server/test/**/*.test.ts',
      'apps/client/test/**/*.test.ts',
      'apps/admin/test/**/*.test.ts'
    ],
    environment: 'node'
  }
});
