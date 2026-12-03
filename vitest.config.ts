import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    environment: 'node',
    pool: 'forks',
    maxWorkers: 3,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    reporters: ['default', 'json'],
    // CR-A2-05: per-run JSON report (no clobbering between concurrent runs); WR_VITEST_JSON pins a path explicitly.
    outputFile: { json: process.env.WR_VITEST_JSON ?? `.tmp/runs/vitest-${new Date().toISOString().replace(/[-:.]/g, '')}-${process.pid}.json` },
  },
});
