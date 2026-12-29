import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@renderer': path.resolve(__dirname, 'src/renderer'),
      '@main': path.resolve(__dirname, 'src/main'),
    },
  },
  test: {
    // GitHub's Windows machines are several times slower than a normal computer.
    testTimeout: 30_000,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
