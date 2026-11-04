import path from 'node:path';

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'apps/mobile/src') } },
  define: { __DEV__: 'false' },
});
