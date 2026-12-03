/**
 * WR-01.A3 — Monthly planner E2E against the REAL backend (server child process via `wr start`, temp data dir,
 * embedded worker). FIXTURE data only, no network, AI strategy OFF. Research setup (profile, evidence import, candidate
 * proposals, export) uses the owner CLI; everything planner-related goes through the Calendar UI: pin snapshot,
 * propose a draft (unknown capacity), propose a READY version, review, diff, approve, revoke.
 */
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, expect, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { EVIDENCE_DIR, ROOT, alive, cli, freePort, newDataDir, startServer, stopServer, type RunningServer } from './server.ts';

const CH = 'work-rewired';
interface Shared { dataDir: string; server: RunningServer | null; ctx: BrowserContext; page: Page; errors: string[] }
let S: Shared;
const ymd = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

function writeFixtures(dir: string) {
  const code = `
    import fs from 'node:fs'; import path from 'node:path';
    import { FX_EVIDENCE_CSV, FX_PROFILE_A } from '@wr/testing';
    const d = process.argv[1];
    fs.writeFileSync(path.join(d, 'evidence.csv'), FX_EVIDENCE_CSV);
    fs.writeFileSync(path.join(d, 'profile.json'), JSON.stringify({ body: FX_PROFILE_A, dataClass: 'FIXTURE' }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, dir], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`fixture writer failed: ${r.stderr}`);
}
/** Candidate bodies built by @wr/testing itself, citing evidence ids that exist in this data dir. */
function writeCandidates(dir: string, evidenceIds: string[]) {
  const code = `
    import fs from 'node:fs'; import path from 'node:path';
    import { fxCandidate } from '@wr/testing';
    const [d, ids] = [process.argv[1], JSON.parse(process.argv[2])];
    for (const k of [1, 2, 3]) fs.writeFileSync(path.join(d, 'cand-' + k + '.json'), JSON.stringify({ candidateId: 'e2e-c' + k, body: { ...fxCandidate({ evidenceIds: ids }), format: 'short', title: 'FIXTURE: planner topic ' + k } }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, dir, JSON.stringify(evidenceIds)], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`candidate writer failed: ${r.stderr}`);
}
function cliJson(dataDir: string, args: string[]) {
  const r = cli(dataDir, [...args, '--json']);
  expect(r.code, `${args.join(' ')}: ${r.err}`).toBe(0);
  const v = JSON.parse(r.out.trim().split('\n').pop()!);
  return v.data ?? v;
}
async function shot(page: Page, info: TestInfo, name: string) {
  await expect(page.getByTestId('toast')).toBeHidden({ timeout: 6_000 });
  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'screenshots', `${info.project.name}-planner-${name}.png`), fullPage: true, animations: 'disabled' });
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

test.describe.serial('Monthly planner (real backend, FIXTURE, AI OFF, simulation only)', () => {
  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dataDir = newDataDir(`planner-${info.project.name}`);
    const files = newDataDir(`planner-files-${info.project.name}`);
    writeFixtures(files);
    cliJson(dataDir, ['channel', 'create-sample']);
    cliJson(dataDir, ['research', 'profile', 'set', CH, '--file', path.join(files, 'profile.json')]);
    const pv = cliJson(dataDir, ['research', 'import', 'preview', CH, '--schema', 'wr.evidence/1', '--source', 'manual', '--file', path.join(files, 'evidence.csv'), '--policy', 'VALID_ROWS_ONLY']);
    cliJson(dataDir, ['research', 'import', 'commit', CH, (pv.receipt ?? pv).importId, '--wait']);
    const ev = cliJson(dataDir, ['research', 'evidence', 'list', CH]).items as Array<{ evidenceId: string; kind: string; freshness: { status: string } }>;
    const fresh = ev.filter((e) => e.kind === 'pain-point' && e.freshness.status === 'FRESH').map((e) => e.evidenceId);
    expect(fresh.length).toBeGreaterThan(0);
    writeCandidates(files, fresh);
    for (const k of [1, 2, 3]) cliJson(dataDir, ['research', 'topics', 'propose', CH, '--file', path.join(files, `cand-${k}.json`)]);
    cliJson(dataDir, ['research', 'export', CH, '--wait']);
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

  test('P1 pin snapshot and propose a draft with unknown capacity: NOT_READY, reasons shown, approve disabled', async ({}, info) => {
    const { page } = S;
    await page.goto(S.server!.url + '/');
    await page.getByTestId('login-token').fill(S.server!.loginToken);
    await page.getByTestId('login-submit').click();
    await page.getByTestId('nav-calendar').click();
    await expect(page.getByTestId('monthly-planner')).toContainText('NO LIVE PUBLISHING');
    await page.getByTestId('planner-pin-latest').click();
    await expect(page.getByTestId('planner-snapshot')).toContainText('FIXTURE');
    await page.getByTestId('planner-plan-id').fill('e2e-month');
    await page.getByTestId('planner-start').fill(ymd(6));
    await page.getByTestId('planner-propose').click();
    await expect(page.getByTestId('planner-readiness')).toHaveText('NOT_READY');
    await expect(page.getByTestId('planner-reasons')).toContainText('CAPACITY_UNKNOWN');
    await expect(page.getByTestId('planner-month')).toContainText('BUFFER');
    // Month / week / day zoom over the same pinned plan.
    await page.getByTestId('planner-zoom-week').click();
    await expect(page.getByTestId('planner-month').locator('.planner-day')).toHaveCount(7);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('planner-range')).toContainText(' … ');
    await page.getByTestId('planner-zoom-day').click();
    await expect(page.getByTestId('planner-month').locator('.planner-day')).toHaveCount(1);
    await page.getByTestId('planner-zoom-month').click();
    await expect(page.getByTestId('planner-month').locator('.planner-day')).toHaveCount(30);
    await expect(page.getByTestId('planner-version-1')).toBeVisible();
    await expect(page.getByTestId('planner-approve-1')).toBeDisabled();
    await noHScroll(page);
    await shot(page, info, '01-draft');
  });

  test('P2 known capacity + rights cleared: READY v2; diff is material; owner approves (simulation); revoke', async ({}, info) => {
    const { page } = S;
    await page.getByTestId('planner-owner-min').fill('600');
    await page.getByTestId('planner-short-min').fill('90');
    await page.getByTestId('planner-rights').selectOption('yes');
    await page.getByTestId('planner-platform-tiktok').check();
    await page.getByTestId('planner-propose').click();
    await expect(page.getByTestId('planner-readiness')).toHaveText('READY');
    await expect(page.getByTestId('planner-renders')).toContainText('master renders');
    await expect(page.getByTestId('planner-version-2')).toBeVisible();
    await page.getByTestId('planner-version-2').getByRole('button', { name: /Diff vs v1/ }).click();
    await expect(page.getByTestId('planner-diff')).toContainText('Material change');
    await shot(page, info, '02-ready');
    await page.getByTestId('planner-approve-2').click();
    await confirmDialog(page);
    await expect(page.getByTestId('planner-version-2')).toContainText('APPROVED');
    await expect(page.getByTestId('planner-reject-2')).toBeDisabled();
    await page.getByTestId('planner-version-2').getByRole('button', { name: 'Revoke' }).click();
    await confirmDialog(page);
    await expect(page.getByTestId('planner-version-2')).toContainText('AUTHORIZATION_REVOKED');
    await noHScroll(page);
    await shot(page, info, '03-reviewed');
  });

  test('P3 reject the draft version with a reason; nothing published', async ({}, info) => {
    const { page } = S;
    await page.getByTestId('planner-reject-1').click();
    await confirmDialog(page, 'capacity unknown');
    await expect(page.getByTestId('planner-version-1')).toContainText('REJECTED: capacity unknown');
    const st = cliJson(S.dataDir, ['publish', 'intents', CH]);
    expect(Array.isArray(st) ? st.length : (st.items ?? []).length).toBe(0);
    await shot(page, info, '04-rejected');
  });
});
