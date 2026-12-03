import path from 'node:path';
import { defineConfig } from '@playwright/test';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
// Untracked by default (A2-F01). Phase evidence: set WR_E2E_EVIDENCE_DIR=docs/wr-01/<phase>/evidence/... explicitly.
const EVIDENCE = process.env.WR_E2E_EVIDENCE_DIR ? path.resolve(process.env.WR_E2E_EVIDENCE_DIR) : path.join(ROOT, '.tmp', 'e2e');

/**
 * A1-T17 dashboard E2E against the REAL local backend (server child process via `wr start` on a temp data dir).
 * Browser: the installed Microsoft Edge (channel msedge) — no browser downloads.
 * Bounded and honest: 1 worker, 0 retries, explicit timeouts.
 */
export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: /.*\.spec\.ts$/,
  outputDir: path.join(ROOT, '.tmp', 'e2e-results'),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 120_000,
  globalTimeout: 20 * 60_000,
  expect: { timeout: 15_000 },
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  reporter: [
    ['list'],
    ['json', { outputFile: path.join(EVIDENCE, 'results.json') }],
    ['html', { outputFolder: path.join(EVIDENCE, 'html-report'), open: 'never' }],
  ],
  use: {
    channel: 'msedge',
    headless: true,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    colorScheme: 'dark',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
  ],
});
