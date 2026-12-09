/**
 * WR-01.A5 — Publishing (A5) dashboard view E2E against the REAL backend (server child process, temp data dir). FIXTURE
 * only: owner CLI sets a policy, proposes a manifest, records a FIXTURE playback and one FIXTURE release approval; the UI
 * shows flags (LIVE NO / HOLD), capability evidence, the approval with its exact master SHA, and the owner revokes it with
 * the keyboard. Nothing uploads, schedules or publishes; no network beyond 127.0.0.1.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, expect, type BrowserContext, type Page, type TestInfo } from '@playwright/test';
import { EVIDENCE_DIR, ROOT, alive, cli, freePort, newDataDir, startServer, stopServer, type RunningServer } from './server.ts';

const CH = 'work-rewired';
interface Shared { dataDir: string; server: RunningServer | null; ctx: BrowserContext; page: Page; errors: string[]; approvalId: string; sha: string }
let S: Shared;
const ymd = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

function cliJson(dataDir: string, args: string[]) {
  const r = cli(dataDir, [...args, '--json']);
  expect(r.code, `${args.join(' ')}: ${r.err}`).toBe(0);
  const v = JSON.parse(r.out.trim().split('\n').pop()!);
  return v.data ?? v;
}
/** policy.json + manifest.json built by the repo's own A5 metadata engine (FIXTURE master; no MP4 needed for this view). */
function writeFixtures(dir: string, sched: string) {
  const code = `
    import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
    import { buildManifest } from '@wr/publishing'; import { digest } from '@wr/contracts';
    const [d, sched] = [process.argv[1], process.argv[2]];
    const policy = { workspaceId: 'ws-main', channelId: '${CH}', locale: 'en-US', timezone: 'America/New_York', youtube: { categoryId: '28', defaultTags: ['local ai'] }, facebook: { pageId: '100000000000001' }, tiktok: { defaultHashtags: ['#localai'] }, allowedUrlHosts: [], affiliateDisclosureText: 'As an affiliate I may earn from qualifying purchases.', syntheticDisclosureText: 'This video contains AI-generated media.', paidPromotionDisclosureText: 'Includes paid promotion.' };
    const master = { contentId: 'c-e2e-a5', revision: 1, sha256: createHash('sha256').update('e2e-a5').digest('hex'), bytes: 6, durationSec: 40, width: 1080, height: 1920, label: 'FIXTURE' };
    const b = buildManifest(master, policy, { kind: 'FIXTURE', title: 'Summarize a PDF offline', hook: 'Summarize a PDF offline', beats: ['One step.'], cta: 'Follow.', claims: [{ text: 'Runs offline', sourceIds: ['s1'] }], affiliate: null, paidPromotion: false, syntheticMedia: true, madeForKids: false }, { youtube: { scheduleUtc: sched } });
    if (b.problems.length) throw new Error(b.problems.join(','));
    fs.writeFileSync(path.join(d, 'policy.json'), JSON.stringify(policy));
    fs.writeFileSync(path.join(d, 'manifest.json'), JSON.stringify(b.manifest));
    fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ manifestDigest: digest(b.manifest), metaDigest: b.manifest.destinations[0].metaDigest, sha: master.sha256, bytes: master.bytes, disclosure: b.manifest.disclosure }));
  `;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code, dir, sched], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`fixture writer failed: ${r.stderr}`);
}
async function shot(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: path.join(EVIDENCE_DIR, 'screenshots', `${info.project.name}-publishing-${name}.png`), fullPage: true, animations: 'disabled' });
}

test.describe.serial('Publishing A5 view (real backend, FIXTURE, no live publishing)', () => {
  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(120_000);
    const dataDir = newDataDir(`publishing-${info.project.name}`);
    const files = newDataDir(`publishing-files-${info.project.name}`);
    const start = ymd(6);
    const sched = `${start}T23:00:00Z`;
    writeFixtures(files, sched);
    cliJson(dataDir, ['channel', 'create-sample']);
    cliJson(dataDir, ['plan', 'propose', CH, 'p1', '--fixture', '--start', start, '--days', '2']);
    const auth = cliJson(dataDir, ['plan', 'approve', CH, 'p1', '1']);
    cliJson(dataDir, ['publish', 'policy', CH, 'set', '--file', path.join(files, 'policy.json')]);
    cliJson(dataDir, ['publish', 'manifest', CH, '--file', path.join(files, 'manifest.json')]);
    const meta = JSON.parse(fs.readFileSync(path.join(files, 'meta.json'), 'utf8'));
    const pb = cliJson(dataDir, ['publish', 'playback', CH, meta.sha, '--statement', 'FIXTURE playback record for the E2E master (test only)']);
    const pbDigest = spawnSync(process.execPath, ['--input-type=module', '-e', `import { digest } from '@wr/contracts'; console.log(digest(JSON.parse(process.argv[1])))`, JSON.stringify(pb)], { cwd: ROOT, encoding: 'utf8', windowsHide: true }).stdout.trim();
    fs.writeFileSync(path.join(files, 'scope.json'), JSON.stringify({
      workspaceId: 'ws-main', channelId: CH, contentId: 'c-e2e-a5', contentRevision: 1, destination: 'youtube', accountId: 'wr-yt', destinationExternalId: 'UCfixtureWorkRewired00001', masterSha256: meta.sha, masterBytes: meta.bytes,
      metadataDigest: meta.metaDigest, manifestDigest: meta.manifestDigest, rightsDigest: 'd'.repeat(64), disclosure: meta.disclosure, scheduleUtc: sched, timezone: 'America/New_York', planAuthorizationId: auth.id, humanPlaybackDigest: pbDigest, approvalScope: 'SINGLE_POST', mode: 'FIXTURE',
    }));
    const appr = cliJson(dataDir, ['publish', 'approve', CH, '--file', path.join(files, 'scope.json'), '--ttl-hours', '24']);
    const server = await startServer(dataDir, await freePort());
    const u = info.project.use;
    const ctx = await browser.newContext({ viewport: u.viewport, isMobile: u.isMobile, hasTouch: u.hasTouch, deviceScaleFactor: u.deviceScaleFactor, colorScheme: u.colorScheme });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(`console.error: ${m.text()}`));
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    S = { dataDir, server, ctx, page, errors, approvalId: appr.id, sha: meta.sha };
  });
  test.afterEach(async () => {
    expect(S.errors.splice(0), 'browser console errors').toEqual([]);
  });
  test.afterAll(async () => {
    await S?.ctx?.close().catch(() => {});
    await stopServer(S?.server ?? null);
    if (S?.server) expect(alive(S.server.pid)).toBe(false);
  });

  test('PUB1 flags, capability evidence and the approval with its exact SHA; keyboard revoke', async ({}, info) => {
    const { page } = S;
    await page.goto(S.server!.url + '/');
    await page.getByTestId('login-token').fill(S.server!.loginToken);
    await page.getByTestId('login-submit').click();
    await page.getByTestId('nav-publishing').click();
    const flags = page.getByTestId('publishing-flags');
    await expect(flags).toContainText('FIXTURE ONLY');
    await expect(flags).toContainText('Live publishing ready: NO');
    await expect(flags).toContainText('HOLD');
    await expect(flags).toContainText('MANUAL_REQUIRED');
    await expect(page.getByTestId('cap-youtube')).toBeVisible();
    // A7-21 / S11: grant panel is read-only and never claims a connection without the publisher's status file
    await expect(page.getByTestId('yt-connections')).toContainText(/NOT_CONFIGURED|NOT_REPORTED/);
    await page.getByTestId('channel-select').selectOption(CH);
    const row = page.getByTestId(`approval-${S.approvalId}`);
    await expect(row).toContainText(S.sha);
    await expect(row).toContainText('FIXTURE');
    await shot(page, info, 'approval');
    const btn = page.getByTestId(`revoke-${S.approvalId}`);
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(row).toContainText('REVOKED');
    await expect(btn).toHaveCount(0);
    await expect(page.getByTestId('toast')).toBeHidden({ timeout: 8_000 });
    const [sw, cw] = (await page.evaluate('[document.documentElement.scrollWidth, document.documentElement.clientWidth]')) as [number, number];
    const wide = sw > cw + 1 ? await page.evaluate(`[...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > ${cw} + 1 && !e.closest('.nav, .table-wrap')).slice(0, 10).map((e) => e.tagName + '.' + e.className + '[' + (e.getAttribute('data-testid') || '') + ']' + Math.round(e.getBoundingClientRect().right))`) : [];
    expect(sw, `horizontal scroll: ${JSON.stringify(wide)}`).toBeLessThanOrEqual(cw + 1);
    await shot(page, info, 'revoked');
  });
});
