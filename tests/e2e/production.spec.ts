/**
 * WR-01.A4 — Production (A4) dashboard view E2E against the REAL backend (server child process via `wr start`, temp data
 * dir). FIXTURE only: a tiny mp4 made with ffmpeg here is the FakeEngine "render"; no LumReels, no network, no model,
 * nothing publishes. Setup (pilot channel, receipts, requests, stage execution) uses the owner CLI; the UI is used for
 * reading status/receipts/QA, playing the master through the safe media route, pause, cancel, retry and human review.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, expect, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { EVIDENCE_DIR, ROOT, alive, cli, freePort, newDataDir, startServer, stopServer, type RunningServer } from './server.ts';

const CH = 'a4-pilot';
interface Shared { dataDir: string; server: RunningServer | null; ctx: BrowserContext; page: Page; errors: string[] }
let S: Shared;

function ffmpegTinyMp4(file: string) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x1a1a1a:s=108x192:r=30:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', file], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  if (r.status !== 0 || !fs.existsSync(file)) throw new Error(`ffmpeg FIXTURE mp4 failed: ${r.error?.message ?? ''} ${r.stderr}`);
}
/** Channel/request/receipt JSON built by the repo's own fixtures (FIXTURE labels throughout). */
function writeFixtures(dir: string) {
  const fx = path.join(ROOT, 'tests', 'integration', 'production-fixtures.ts').split(path.sep).join('/');
  const code = `
    import fs from 'node:fs'; import path from 'node:path';
    import { WORK_REWIRED } from '@wr/testing';
    import { fxPilotRequest, fxReceipt } from 'file:///${fx.replace(/^\/+/, '')}';
    const d = process.argv[1];
    const w = (n, v) => fs.writeFileSync(path.join(d, n), JSON.stringify(v));
    w('channel.json', { channel: { ...WORK_REWIRED.channel, id: '${CH}', name: 'A4 pilot (FIXTURE)', handle: null }, brand: WORK_REWIRED.brand, accounts: [] });
    w('rc-music.json', fxReceipt('rc-music', 'MUSIC'));
    w('rc-voice.json', fxReceipt('rc-voice', 'VOICE'));
    w('r1.json', fxPilotRequest('e2e-r1'));
    w('r2.json', fxPilotRequest('e2e-r2'));
    const r3 = fxPilotRequest('e2e-r3'); delete r3.creative; w('r3.json', r3);
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, dir], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`fixture writer failed: ${r.stderr}`);
}
function cliJson(dataDir: string, args: string[]) {
  const r = cli(dataDir, [...args, '--json'], 120_000);
  expect(r.code, `${args.join(' ')}: ${r.out}\n${r.err}`).toBe(0);
  const v = JSON.parse(r.out.trim().split('\n').pop()!);
  return v.data ?? v;
}
async function shot(page: Page, info: TestInfo, name: string) {
  await expect(page.getByTestId('toast')).toBeHidden({ timeout: 6_000 });
  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'screenshots', `${info.project.name}-production-${name}.png`), fullPage: true, animations: 'disabled' });
}
async function noHScroll(page: Page) {
  const [sw, cw] = (await page.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')) as [number, number];
  const wide = sw > cw + 1 ? await page.evaluate(`[...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > ${cw} + 1 && !e.closest('.table-wrap, .nav')).slice(-4).map((e) => e.tagName + '.' + e.className + '[' + (e.getAttribute('data-testid') || '') + ']')`) : [];
  expect(sw, `horizontal scroll: ${sw} > ${cw} ${JSON.stringify(wide)}`).toBeLessThanOrEqual(cw + 1);
}
async function confirmDialog(page: Page, reason?: string) {
  const d = page.getByTestId('confirm-dialog');
  await expect(d).toBeVisible();
  if (reason !== undefined) await d.getByTestId('confirm-reason').fill(reason);
  await d.getByTestId('confirm-ok').click();
  await expect(d).toBeHidden();
}

test.describe.serial('Production (A4) view (real backend, FakeEngine FIXTURE, simulation only)', () => {
  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(180_000);
    const dataDir = newDataDir(`production-${info.project.name}`);
    const files = newDataDir(`production-files-${info.project.name}`);
    writeFixtures(files);
    const mp4 = path.join(files, 'fixture-master.mp4');
    ffmpegTinyMp4(mp4);
    const f = (n: string) => path.join(files, n);
    cliJson(dataDir, ['channel', 'create', '--file', f('channel.json')]);
    cliJson(dataDir, ['production', 'pilot', CH, 'on']);
    cliJson(dataDir, ['production', 'receipt', 'add', CH, '--file', f('rc-music.json')]);
    cliJson(dataDir, ['production', 'receipt', 'add', CH, '--file', f('rc-voice.json')]);
    // r1: full FIXTURE run (all nine stages accepted; release waits for human playback).
    cliJson(dataDir, ['production', 'request', CH, '--file', f('r1.json')]);
    const r1 = cliJson(dataDir, ['production', 'start', CH, 'e2e-r1', '--run', '--engine', 'fake', '--fixture-mp4', mp4]);
    expect(r1.status.release.state).toBe('HUMAN_PLAYBACK_PENDING');
    // r3: no creative bundle and no agent => SCRIPT waits for an agent (retryable from the UI).
    cliJson(dataDir, ['production', 'request', CH, '--file', f('r3.json')]);
    const r3 = cliJson(dataDir, ['production', 'start', CH, 'e2e-r3', '--run', '--engine', 'fake', '--fixture-mp4', mp4]);
    expect(r3.status.stages.find((x: { stage: string }) => x.stage === 'SCRIPT').job.state).toBe('WAITING_AGENT');
    // r2: queued only (the server has no production engine, so it stays QUEUED until cancelled from the UI).
    cliJson(dataDir, ['production', 'request', CH, '--file', f('r2.json')]);
    cliJson(dataDir, ['production', 'start', CH, 'e2e-r2']);
    const server = await startServer(dataDir, await freePort());
    const u = info.project.use;
    const ctx = await browser.newContext({ viewport: u.viewport, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor, colorScheme: u.colorScheme });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && !/status of 409|status of 400/.test(m.text()) && errors.push(`console.error: ${m.text()}`));
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('dialog', (d) => {
      errors.push(`unexpected browser dialog: ${d.message()}`);
      void d.dismiss();
    });
    S = { dataDir, server, ctx, page, errors };
  });
  test.afterEach(async () => {
    expect(S.errors.splice(0), 'browser console errors / dialogs').toEqual([]);
  });
  test.afterAll(async () => {
    await S?.ctx?.close().catch(() => {});
    await stopServer(S?.server ?? null);
    if (S?.server) expect(alive(S.server.pid)).toBe(false);
  });

  test('PR1 request list, stages, labels, authorization, receipts and QA; FIXTURE master plays through the safe media route', async ({}, info) => {
    const { page } = S;
    await page.goto(S.server!.url + '/');
    await page.getByTestId('login-token').fill(S.server!.loginToken);
    await page.getByTestId('login-submit').click();
    await page.getByTestId('channel-select').selectOption(CH);
    await page.getByTestId('nav-production').click();
    await expect(page.getByTestId('production-banner')).toContainText('SIMULATION / NO LIVE PUBLISHING');
    for (const id of ['e2e-r1', 'e2e-r2', 'e2e-r3']) await expect(page.getByTestId(`production-row-${id}`)).toBeVisible();
    await expect(page.getByTestId('production-engine-e2e-r1')).toHaveText('FIXTURE');
    await page.getByTestId('production-open-e2e-r1').click();
    const detail = page.getByTestId('production-detail');
    await expect(detail.getByTestId('production-detail-engine')).toHaveText('FIXTURE');
    await expect(detail.getByTestId('production-gate')).toContainText('ISOLATED PILOT');
    await expect(detail.getByTestId('production-gate')).toContainText('pilot channel');
    await expect(detail.locator('[data-testid^="production-stage-"]')).toHaveCount(9);
    await expect(detail.getByTestId('production-stage-REVIEW_READY')).toContainText('ACCEPTED');
    await expect(detail.getByTestId('production-release')).toContainText('HUMAN_PLAYBACK_PENDING');
    await expect(detail.getByTestId('production-qa')).toContainText('TECH_QA');
    await expect(detail.getByTestId('production-creative-gate')).toContainText(/Creative gate: .*not creative approval/);
    await expect(page.getByTestId('production-profile')).toContainText('Creative profile:');
    await expect(detail.getByTestId('production-master-label')).toHaveText('FIXTURE');
    await expect(detail.getByTestId('production-receipt-row')).toHaveCount(9);
    await expect(detail.getByTestId('production-receipts')).toContainText('rc-music');
    const video = detail.getByTestId('production-video');
    await expect(video).toBeVisible();
    const src = (await video.getAttribute('src'))!;
    expect(src).toMatch(/^\/api\/channels\/a4-pilot\/production\/artifacts\/[^/]+\/media$/);
    const head = (await page.evaluate(`fetch(${JSON.stringify(src)}, { headers: { range: 'bytes=0-15' } }).then((r) => [r.status, r.headers.get('content-type'), r.headers.get('x-content-sha256')])`)) as [number, string, string];
    expect(head[0]).toBe(206);
    expect(head[1]).toBe('video/mp4');
    expect(head[2]).toMatch(/^[0-9a-f]{64}$/);
    await page.waitForFunction(`(() => { const v = document.querySelector('[data-testid="production-video"]'); return !!v && v.readyState >= 1 && v.duration > 1; })()`, undefined, { timeout: 15_000 });
    // a path-like id is refused (lookup is by artifact id only, channel-scoped)
    const bad = (await page.evaluate(`fetch('/api/channels/a4-pilot/production/artifacts/..%2F..%2Fwr.db/media').then((r) => r.status)`)) as number;
    expect(bad).toBeGreaterThanOrEqual(400);
    await noHScroll(page);
    await shot(page, info, '01-r1');
  });

  test('PR2 human playback review PASS moves release state; it is not publish approval', async ({}, info) => {
    const { page } = S;
    const detail = page.getByTestId('production-detail');
    await detail.getByTestId('production-review-pass').click();
    await confirmDialog(page, 'FIXTURE playback watched end to end (e2e)');
    await expect(detail.getByTestId('production-release')).toContainText('RELEASE_READY');
    await expect(detail.getByTestId('production-qa')).toContainText('human playback PASS');
    await expect(page.getByTestId('production-banner')).toContainText('not publish approval');
    await shot(page, info, '02-reviewed');
  });

  test('PR3 retry a stage waiting for an agent; cancel a queued request; pause/resume the channel', async ({}, info) => {
    const { page } = S;
    await page.getByTestId('production-open-e2e-r3').click();
    const detail = page.getByTestId('production-detail');
    await expect(detail.getByTestId('production-stage-SCRIPT')).toContainText('WAITING_AGENT');
    await expect(detail.getByTestId('production-retry')).toBeEnabled();
    await detail.getByTestId('production-retry').click();
    await expect(page.getByTestId('toast')).toContainText('requeued');
    await expect(detail.getByTestId('production-stage-SCRIPT')).not.toContainText('WAITING_AGENT');

    await page.getByTestId('production-open-e2e-r2').click();
    await expect(detail.getByTestId('production-stage-PREPARE')).toContainText('QUEUED');
    await detail.getByTestId('production-cancel').click();
    await confirmDialog(page);
    await expect(detail.getByTestId('production-status')).toHaveText('CANCELLED');
    await expect(detail.getByTestId('production-stage-PREPARE')).toContainText('CANCELLED');
    await expect(detail.getByTestId('production-cancel')).toBeDisabled();

    await page.getByTestId('production-pause').click();
    await expect(page.getByTestId('production-paused')).toBeVisible();
    await expect(page.getByTestId('production-pause')).toHaveText('Resume channel');
    await noHScroll(page);
    await shot(page, info, '03-actions');
    await page.getByTestId('production-pause').click();
    await expect(page.getByTestId('production-paused')).toBeHidden();
  });
});
