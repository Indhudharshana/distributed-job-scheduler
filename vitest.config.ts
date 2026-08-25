import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/job_scheduler_test?schema=public',
      JWT_SECRET: 'test-secret-must-be-at-least-32-characters-long-key',
      LOG_LEVEL: 'silent',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'dist/', 'apps/web/'],
    },
  },
  resolve: {
    alias: {
      '@scheduler/shared': path.resolve(__dirname, './packages/shared/src/index.ts'),
      '@scheduler/database': path.resolve(__dirname, './packages/database/src/index.ts'),
    },
  },
});
