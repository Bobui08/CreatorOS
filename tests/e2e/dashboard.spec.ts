/**
 * A1-T17 — WR Studio dashboard E2E against the REAL backend.
 *
 * Each project (desktop, mobile) gets its own fresh temp data dir and its own server child process started with the
 * owner CLI (`wr start`), on a free 127.0.0.1 port. Nothing is mocked: every click goes through the HTTP API into
 * AppService/SQLite and the embedded worker. Everything is SIMULATED / fixture-only (live publishing disabled).
 *
 * Setup allowed via CLI by the contract: the FIRST channel is seeded with `wr channel create-sample` (as owner) so
 * that the UI-created channel is a genuinely new SECOND channel. Everything else is done through the dashboard.
 */
import path from 'node:path';
import { test, expect, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { EVIDENCE_DIR, alive, cli, freePort, newDataDir, startServer, stopServer, type RunningServer } from './server.ts';

const CH2 = 'e2e-second';
const CH2_NAME = 'E2E Second Channel';
const PLAN = 'e2e-plan-1';

interface Shared {
  dataDir: string;
  port: number;
  server: RunningServer | null;
  ctx: BrowserContext;
  page: Page;
  errors: string[];
  runId: string;
  run2Id: string;
}
let S: Shared;

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function newContext(browser: Browser, info: TestInfo): Promise<BrowserContext> {
  const u = info.project.use;
  return browser.newContext({ viewport: u.viewport, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor, colorScheme: u.colorScheme });
}

function watchConsole(page: Page, errors: string[]) {
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()} @ ${m.location().url}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
}

async function shot(page: Page, info: TestInfo, name: string, opts: { mask?: string[] } = {}) {
  const file = path.join(EVIDENCE_DIR, 'screenshots', `${info.project.name}-${name}.png`);
  // Transient toasts (4 s) are position:fixed and would float over unrelated content in a full-page capture.
  await expect(page.getByTestId('toast')).toBeHidden({ timeout: 6_000 });
  await page.screenshot({ path: file, fullPage: true, animations: 'disabled', mask: (opts.mask ?? []).map((s) => page.locator(s)) });
}

/** No horizontal page scroll (checked on every view; required at mobile width, also asserted on desktop). */
async function expectNoHorizontalScroll(page: Page) {
  const [sw, cw] = (await page.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')) as [number, number];
  expect(sw, `horizontal scroll: scrollWidth ${sw} > clientWidth ${cw}`).toBeLessThanOrEqual(cw + 1);
}

async function go(page: Page, view: string) {
  await page.getByTestId(`nav-${view}`).click();
  await expect(page.getByTestId(`nav-${view}`)).toHaveAttribute('aria-current', 'page');
}

async function login(page: Page, s: RunningServer) {
  await page.goto(s.url + '/');
  await expect(page.getByRole('heading', { name: 'Owner sign-in' })).toBeVisible();
  await page.getByTestId('login-token').fill(s.loginToken);
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('host-status')).toBeVisible();
}

async function confirmDialog(page: Page) {
  const d = page.getByTestId('confirm-dialog');
  await expect(d).toBeVisible();
  await d.getByTestId('confirm-ok').click();
  await expect(d).toBeHidden();
}

async function setChannelPaused(page: Page, paused: boolean) {
  await go(page, 'channels');
  const btn = page.getByTestId(`channel-pause-${CH2}`);
  await expect(btn).toHaveText(paused ? 'Pause' : 'Unpause');
  await btn.click();
  if (paused) await confirmDialog(page);
  await expect(btn).toHaveText(paused ? 'Unpause' : 'Pause');
}

const jobRow = (page: Page, id: string) => page.getByTestId(`job-row-${id}`);
const jobState = (page: Page, id: string) => page.getByTestId(`job-state-${id}`);

test.describe.serial('WR Studio dashboard (real backend, SIMULATION)', () => {
  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(90_000);
    const dataDir = newDataDir(info.project.name);
    // Seed the FIRST channel as owner via the documented CLI (so the UI creates a genuinely new second one).
    const seed = cli(dataDir, ['channel', 'create-sample', '--json']);
    expect(seed.code, seed.err).toBe(0);
    const port = await freePort();
    const server = await startServer(dataDir, port);
    const ctx = await newContext(browser, info);
    const page = await ctx.newPage();
    const errors: string[] = [];
    watchConsole(page, errors);
    S = { dataDir, port, server, ctx, page, errors, runId: '', run2Id: '' };
  });

  test.afterEach(async () => {
    const errs = S.errors.splice(0);
    expect(errs, 'browser console errors / page errors').toEqual([]);
  });

  test.afterAll(async () => {
    await S?.ctx?.close().catch(() => {});
    await stopServer(S?.server ?? null);
    if (S?.server) expect(alive(S.server.pid), 'server process must be gone').toBe(false);
  });

  test('header shows workspace, channel, SIMULATION MODE and live publishing disabled', async ({}, info) => {
    const { page } = S;
    await login(page, S.server!);
    await expect(page.getByTestId('mode-badge')).toContainText('SIMULATION MODE');
    await expect(page.getByTestId('header-live-publishing')).toHaveText('LIVE PUBLISHING: DISABLED');
    await expect(page.getByTestId('header-workspace')).toContainText('ws-main');
    await expect(page.getByTestId('channel-select')).toBeEnabled();
    await expect(page.getByTestId('channel-select').locator('option:checked')).toHaveText('Work Rewired');
    await expect(page.getByTestId('host-activation')).toHaveText('ACTIVE');
    await expect(page.getByTestId('host-pause')).toHaveText('RUNNING');
    await expect(page.getByTestId('emergency-stop')).toBeVisible();
    await expect(page.getByTestId('view-overview')).toBeVisible();
    await expect(page.getByTestId('overview-channel-work-rewired')).toBeVisible();
    await expectNoHorizontalScroll(page);
    await shot(page, info, '01-overview');
  });

  test('creates a NEW (second) channel through the UI', async ({}, info) => {
    const { page } = S;
    await go(page, 'channels');
    await expect(page.getByTestId('channel-work-rewired')).toBeVisible();
    await page.getByTestId('toggle-create-channel').click();
    const form = page.getByTestId('create-channel');
    await form.getByTestId('ch-id').fill(CH2);
    await form.getByTestId('ch-name').fill(CH2_NAME);
    await form.getByLabel('Target geo').fill('US');
    await form.getByLabel('Niche').fill('E2E fixture niche (simulation only)');
    await form.getByLabel('Timezone').fill('America/New_York');
    await form.getByLabel('Display zones').fill('UTC');
    await form.getByLabel('Voice').fill('Plain, factual');
    await form.getByLabel('Pillars').fill('e2e-pillar, testing');
    await form.getByLabel('Rights policy').fill('Fixture assets only');
    await form.getByLabel('Disclosure policy').fill('Disclose simulation');
    for (const p of ['youtube', 'facebook'] as const) {
      await form.getByTestId(`acc-${p}-enabled`).check();
      await form.getByLabel(`${p} account id`).fill(`e2e-${p}`);
      await form.getByLabel(`${p} display name`).fill(`E2E ${p} (UNVERIFIED)`);
    }
    await expectNoHorizontalScroll(page);
    await shot(page, info, '02-channels-create-form');
    await form.getByTestId('create-channel-submit').click();
    await expect(page.getByTestId('toast')).toContainText(`Channel "${CH2_NAME}" created (2 UNVERIFIED account(s))`);
    await expect(page.getByTestId(`channel-${CH2}`)).toBeVisible();
    await expect(page.getByTestId(`account-e2e-youtube`)).toContainText('UNVERIFIED');
    // Header now has both channels; the new one is selected.
    await expect(page.getByTestId('channel-select').locator('option')).toHaveText(['Work Rewired', CH2_NAME]);
    await expect(page.getByTestId('channel-select')).toHaveValue(CH2);
    await expectNoHorizontalScroll(page);
    await shot(page, info, '03-channels');
  });

  test('proposes a FIXTURE plan in Calendar and approves it in Review (digest / version / scope)', async ({}, info) => {
    const { page } = S;
    await go(page, 'calendar');
    const start = new Date();
    start.setDate(start.getDate() + 2);
    await page.getByTestId('plan-id').fill(PLAN);
    await page.getByTestId('plan-start').fill(ymd(start));
    await page.getByTestId('plan-days').fill('2');
    await page.getByTestId('gen-fixture-plan').click();
    await expect(page.getByTestId('toast')).toContainText(`FIXTURE plan ${PLAN} v1 proposed (2 slots)`);
    await expect(page.getByTestId('calendar-slots').locator('tbody tr')).toHaveCount(2);
    await expect(page.getByTestId('calendar-slots').locator('tbody tr').first()).toContainText('DRAFT');
    await expectNoHorizontalScroll(page);
    await shot(page, info, '04-calendar');

    await go(page, 'review');
    const plan = page.getByTestId(`plan-${PLAN}`);
    await expect(plan).toBeVisible();
    await expect(plan).toContainText('v1');
    await expect(plan).toContainText('PROPOSED');
    await expect(plan.locator('.kv .mono.break').first()).toHaveText(/^[0-9a-f]{64}$/);
    await expect(page.getByTestId('start-run-section')).toContainText('No current approval');
    await expect(page.getByTestId('publish-gate')).toContainText('No publish job is held by the gate.');
    await page.getByTestId(`approve-${PLAN}-1`).click();
    const summary = page.getByTestId('approve-summary');
    await expect(summary).toContainText(`${PLAN} v1`);
    await expect(summary).toContainText('Digest:');
    await expect(summary).toContainText('SIMULATED');
    await expect(summary).toContainText(/platforms: (youtube, facebook|facebook, youtube)/);
    await expect(summary).toContainText('2 slot(s)');
    await shot(page, info, '05-review-approve-dialog');
    await confirmDialog(page);
    await expect(page.getByTestId('toast')).toContainText(`Approved ${PLAN} v1`);
    const auth = page.getByTestId('authorizations').locator('tbody tr');
    await expect(auth).toHaveCount(1);
    await expect(auth.first()).toContainText(`${PLAN} v1`);
    await expect(auth.first()).toContainText('APPROVED');
    await expect(auth.first().locator('[data-testid^="auth-scope-"]')).toHaveText(/^(youtube, facebook|facebook, youtube) · \$0/);
    await expect(plan).toContainText('Approved (simulated publish only).');
    await expect(page.getByTestId('run-target')).toHaveValue(`${PLAN}@1`);
    await expectNoHorizontalScroll(page);
    await shot(page, info, '06-review-approved');
  });

  test('starts a simulated run; Jobs filter, detail (attempts) and pause/resume/cancel controls', async ({}, info) => {
    const { page } = S;
    // Hold the channel so the run is deterministically still in flight when the server is restarted later.
    await setChannelPaused(page, true);
    await expect(page.getByTestId('channel-select').locator('option:checked')).toHaveText(`${CH2_NAME} (paused)`);
    await go(page, 'review');
    await page.getByTestId('start-run').click();
    const started = page.getByTestId('run-started');
    await expect(started).toContainText('8 jobs (incl. simulated publish)');
    S.runId = (await started.locator('.mono').first().innerText()).trim();
    expect(S.runId).toMatch(/^run/);
    await started.getByRole('button', { name: 'Watch jobs' }).click();
    await expect(page.getByTestId('view-jobs')).toBeVisible();

    const rows = page.locator('[data-testid^="job-row-"]');
    await expect(rows).toHaveCount(8);
    const research = `${S.runId}-research`;
    await expect(jobState(page, research)).toHaveText('QUEUED');
    // Channel is paused: the worker must not claim it (give it several 500 ms poll cycles).
    await page.waitForTimeout(3000);
    await expect(jobState(page, research)).toHaveText('QUEUED');

    // Filter.
    await page.getByTestId('job-state-filter').selectOption('SUCCEEDED');
    await expect(page.getByTestId('jobs')).toContainText('No SUCCEEDED jobs.');
    await page.getByTestId('job-state-filter').selectOption('QUEUED');
    await expect(rows).toHaveCount(8);
    await page.getByTestId('job-state-filter').selectOption('');
    await expect(rows).toHaveCount(8);
    await expectNoHorizontalScroll(page);
    await shot(page, info, '07-jobs');

    // Detail drawer (keyboard-openable row) + controls.
    await jobRow(page, research).focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByTestId('job-drawer');
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('Attempts (0)');
    await expect(drawer.getByTestId('drawer-job-state')).toHaveText('QUEUED');
    await expect(drawer.getByTestId('job-action-pause')).toBeVisible();
    await expect(drawer.getByTestId('job-action-cancel')).toBeVisible();
    await drawer.getByTestId('job-action-pause').click();
    await expect(drawer.getByTestId('drawer-job-state')).toHaveText('PAUSED');
    await expect(page.getByTestId('toast')).toContainText('pause → PAUSED');
    await drawer.getByTestId('job-action-resume').click();
    await expect(drawer.getByTestId('drawer-job-state')).toHaveText('QUEUED');
    await expect(drawer).toContainText('resumed by owner');
    // Cancel control opens a confirmation; dismiss it here (a real cancel is exercised on a held job later).
    await drawer.getByTestId('job-action-cancel').click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('Cancelled jobs cannot be resumed.');
    await page.getByTestId('confirm-cancel').click();
    await expect(drawer.getByTestId('drawer-job-state')).toHaveText('QUEUED');
    await expectNoHorizontalScroll(page);
    await shot(page, info, '08-job-detail');
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  });

  test('server STOP + restart on the same data dir: state persists and the run resumes', async ({}, info) => {
    test.setTimeout(150_000);
    const { page } = S;
    // Leave the app first so polling against a dead server does not produce (expected) network console errors.
    await page.goto('about:blank');
    const old = S.server!;
    await stopServer(old);
    expect(alive(old.pid), 'old server process stopped').toBe(false);
    const st = cli(S.dataDir, ['status', '--json']);
    expect(JSON.parse(st.out).running).toBe(false);
    S.server = null;

    S.server = await startServer(S.dataDir, S.port);
    expect(S.server.pid).not.toBe(old.pid);
    expect(S.server.loginToken).not.toBe(old.loginToken);
    // Sessions are per server start: the old cookie is no longer valid, sign in again with the new token.
    await login(page, S.server);
    await expect(page.getByTestId('channel-select').locator('option')).toHaveText(['Work Rewired', `${CH2_NAME} (paused)`]);
    await expect(page.getByTestId('channel-select')).toHaveValue(CH2); // remembered selection

    await go(page, 'review');
    const auth = page.getByTestId('authorizations').locator('tbody tr');
    await expect(auth).toHaveCount(1);
    await expect(auth.first()).toContainText('APPROVED');
    await expect(page.getByTestId(`plan-${PLAN}`)).toContainText('Approved (simulated publish only).');

    await go(page, 'jobs');
    await expect(page.locator('[data-testid^="job-row-"]')).toHaveCount(8);
    await expect(jobState(page, `${S.runId}-research`)).toHaveText('QUEUED');
    await expectNoHorizontalScroll(page);
    await shot(page, info, '09-jobs-after-restart');

    // Unpause: the restarted server's worker picks the persisted run up (SIMULATED). The default fixture scenario
    // injects faults: facebook gets a transient error (RETRYABLE, then retried automatically) and youtube an ambiguous
    // create, which must be held as RECONCILE_REQUIRED until the owner reconciles it (never blindly re-posted).
    await setChannelPaused(page, false);
    await go(page, 'jobs');
    const yt = `${S.runId}-publish-youtube`;
    const fb = `${S.runId}-publish-facebook`;
    await expect(jobState(page, yt)).toHaveText('RECONCILE_REQUIRED', { timeout: 90_000 });
    await expect(jobState(page, fb)).toHaveText('SUCCEEDED', { timeout: 60_000 });
    await expect(page.getByTestId('held-jobs')).toContainText('need attention');
    for (const k of ['research', 'script', 'render', 'qa', 'metadata']) await expect(jobState(page, `${S.runId}-${k}`)).toHaveText('SUCCEEDED');
    await expect(jobState(page, `${S.runId}-analytics`)).toHaveText('QUEUED'); // waits on the held destination

    // Detail with attempts + retry reason (facebook: transient failure then success, both by the NEW server's worker).
    await jobRow(page, fb).click();
    const drawer = page.getByTestId('job-drawer');
    await expect(drawer).toContainText('Attempts (2)');
    const attempts = drawer.locator('table').first().locator('tbody tr');
    await expect(attempts).toHaveCount(2);
    await expect(attempts.first()).toContainText(`srv-${S.server.pid}`);
    await expect(drawer.getByTestId('drawer-job-state')).toHaveText('SUCCEEDED');
    await expect(drawer).toContainText('No owner actions for state SUCCEEDED.');
    await shot(page, info, '10-job-retry-detail');
    await drawer.getByTestId('job-drawer-close').click();
    await expect(drawer).toBeHidden();
    // Research: fixture agent fallback (claude quota -> next provider) shows in agent attempts.
    await jobRow(page, `${S.runId}-research`).click();
    await expect(drawer).toContainText(/Agent attempts \([2-9]\)/);
    await expect(drawer).toContainText('QUOTA_EXHAUSTED');
    await drawer.getByTestId('job-drawer-close').click();
    await expect(drawer).toBeHidden();

    // Held youtube destination: reconcile (read-only, SIMULATED platform) releases it, then analytics completes.
    await jobRow(page, yt).click();
    await expect(drawer.getByTestId('drawer-held-reason')).toContainText('RECONCILE_REQUIRED');
    await shot(page, info, '11-job-reconcile-held');
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    const ytIntent = page.getByTestId('intents').locator('tbody tr', { hasText: 'youtube' });
    await ytIntent.locator('[data-testid^="reconcile-"]').click();
    await expect(jobState(page, yt)).toHaveText('SUCCEEDED', { timeout: 30_000 });
    await expect(jobState(page, `${S.runId}-analytics`)).toHaveText('SUCCEEDED', { timeout: 60_000 });
    await expect(page.getByTestId('intents').locator('tbody tr')).toHaveCount(2);
    await expect(page.getByTestId('held-jobs')).toBeHidden();
    await expectNoHorizontalScroll(page);
    await shot(page, info, '12-jobs-run-completed');
  });

  test('gate reasons: a revoked approval holds publish jobs; held job can be cancelled', async ({}, info) => {
    test.setTimeout(150_000);
    const { page } = S;
    await setChannelPaused(page, true);
    await go(page, 'review');
    // Second slot of the same approved plan.
    const slotOptions = page.getByTestId('run-slot').locator('option');
    await expect(slotOptions).toHaveCount(3);
    const slot2 = await slotOptions.nth(2).getAttribute('value');
    await page.getByTestId('run-slot').selectOption(slot2!);
    await page.getByTestId('start-run').click();
    const started = page.getByTestId('run-started');
    await expect(started).toContainText(slot2!);
    S.run2Id = (await started.locator('.mono').first().innerText()).trim();
    expect(S.run2Id).not.toBe(S.runId);

    // Revoke the approval before the run reaches publishing.
    await page.locator('[data-testid^="revoke-"]').click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('will be refused from now on');
    await confirmDialog(page);
    await expect(page.getByTestId('authorizations').locator('tbody tr').first()).toContainText('REVOKED');
    await expect(page.getByTestId('start-run-section')).toContainText('No current approval');

    await setChannelPaused(page, false);
    await go(page, 'jobs');
    const pubYt = `${S.run2Id}-publish-youtube`;
    await expect(jobState(page, pubYt)).toHaveText('BLOCKED', { timeout: 90_000 });
    await expect(page.getByTestId('held-jobs')).toContainText('need attention');
    await expect(jobRow(page, pubYt)).toContainText('AUTHORIZATION_REVOKED');

    await go(page, 'review');
    const gate = page.getByTestId('publish-gate');
    await expect(gate.locator('tbody tr')).toHaveCount(2, { timeout: 30_000 });
    await expect(gate.getByTestId(`gate-reason-${pubYt}`)).toContainText('GATE:');
    await expect(gate.getByTestId(`gate-reason-${pubYt}`)).toContainText('AUTHORIZATION_REVOKED');
    await expectNoHorizontalScroll(page);
    await shot(page, info, '13-review-gate-reasons');

    await go(page, 'jobs');
    await jobRow(page, pubYt).click();
    const drawer = page.getByTestId('job-drawer');
    await expect(drawer.getByTestId('drawer-held-reason')).toContainText('AUTHORIZATION_REVOKED');
    await expect(drawer.getByTestId('job-action-retry')).toBeVisible();
    await expect(drawer.locator('table').first()).toContainText('BLOCKED'); // attempt outcome/detail recorded
    await shot(page, info, '14-job-gate-held-detail');
    await drawer.getByTestId('job-action-cancel').click();
    await confirmDialog(page);
    await expect(drawer.getByTestId('drawer-job-state')).toHaveText('CANCELLED');
    await expect(drawer).toContainText('cancelled by owner');
    await page.keyboard.press('Escape');
    await expect(jobState(page, pubYt)).toHaveText('CANCELLED');
    // Filter by held state shows only the remaining blocked publish job.
    await page.getByTestId('job-state-filter').selectOption('BLOCKED');
    await expect(page.locator('[data-testid^="job-row-"]')).toHaveCount(1);
    await expect(jobRow(page, `${S.run2Id}-publish-facebook`)).toBeVisible();
    await page.getByTestId('job-state-filter').selectOption('');
  });

  test('Agent Health renders with live adapters disabled', async ({}, info) => {
    const { page } = S;
    await go(page, 'agents');
    await expect(page.getByTestId('live-adapters')).toContainText('DISABLED');
    for (const p of ['claude', 'antigravity', 'codex']) await expect(page.getByTestId(`provider-${p}`)).toBeVisible();
    // The fixture scenario's claude quota failure opened its circuit (cool-down); the fallback providers stay closed.
    await expect(page.getByTestId('circuit-claude')).toHaveText('OPEN');
    await expect(page.getByTestId('provider-claude')).toContainText('QUOTA_EXHAUSTED');
    await expect(page.getByTestId('circuit-antigravity')).toHaveText('CLOSED');
    await expect(page.getByTestId('discover-clis')).toBeEnabled();
    await expectNoHorizontalScroll(page);
    await shot(page, info, '15-agent-health');
  });

  test('Settings/Operations: kill switch visible and works, disabled future actions show a reason', async ({}, info) => {
    const { page } = S;
    await go(page, 'settings');
    await expect(page.getByTestId('settings')).toContainText('SIMULATION');
    await expect(page.getByTestId('settings')).toContainText('manual only');
    const ops = page.getByTestId('operations');
    await expect(ops.getByTestId('ops-estop-state')).toHaveText('off');
    await expect(ops.getByTestId('ops-emergency-stop')).toBeVisible();
    await expect(ops.getByTestId('ops-emergency-stop')).toBeEnabled();
    for (const id of ['live-publishing', 'live-agents', 'connect-account', 'budget', 'autostart']) {
      const btn = ops.getByTestId(`future-${id}`);
      await expect(btn).toBeDisabled();
      await expect(btn).toHaveAttribute('aria-describedby', `future-${id}-reason`);
      await expect(ops.getByTestId(`future-${id}-reason`)).not.toBeEmpty();
    }
    await expect(page.getByTestId('audit')).toContainText('plan.approve');
    await expect(page.getByTestId('audit')).toContainText('run.start');
    await expectNoHorizontalScroll(page);
    await shot(page, info, '16-settings', { mask: ['[data-testid="settings"] .kv > span:nth-child(12)'] });

    // Engage the kill switch from Operations, see it everywhere, then clear it.
    await ops.getByTestId('ops-emergency-stop').click();
    await expect(page.getByTestId('confirm-reason')).toHaveValue('owner emergency stop');
    await page.getByTestId('confirm-reason').fill('e2e kill-switch check');
    await confirmDialog(page);
    await expect(page.getByTestId('host-estop')).toBeVisible();
    await expect(page.getByTestId('estop-banner')).toBeVisible();
    await expect(ops.getByTestId('ops-estop-state')).toHaveText('EMERGENCY_STOP');
    await expect(page.getByTestId('emergency-stop')).toHaveText('Clear E-stop');
    await expectNoHorizontalScroll(page);
    await shot(page, info, '17-settings-estop-on', { mask: ['[data-testid="settings"] .kv > span:nth-child(12)'] });
    await ops.getByTestId('ops-emergency-stop').click();
    await confirmDialog(page);
    await expect(page.getByTestId('host-estop')).toBeHidden();
    await expect(ops.getByTestId('ops-estop-state')).toHaveText('off');
    await expect(page.getByTestId('audit')).toContainText('system.emergency_stop');
  });

  test('Overview reflects persisted jobs for both channels', async ({}, info) => {
    const { page } = S;
    await go(page, 'overview');
    const row = page.getByTestId(`overview-channel-${CH2}`);
    await expect(row).toContainText('SUCCEEDED');
    await expect(row).toContainText('CANCELLED');
    await expect(page.getByTestId('overview-channel-work-rewired')).toContainText('no jobs');
    await expect(page.getByTestId('overview-remote')).toContainText('SIMULATED');
    await expectNoHorizontalScroll(page);
    await shot(page, info, '18-overview-final');
  });
});
