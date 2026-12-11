/**
 * WR-01.A7 S14: build the review package (docs + full source and tests, no media, no secrets, no databases).
 *
 *   node scripts/a7/package-review.mjs [--check]
 *
 * 1. Collects docs/wr-01/a7/**, the director skill, and EXACTLY the hashed source tree (F08): scripts/content-hash.mjs
 *    writes evidence/SOURCE_INVENTORY.sha256 (one line per file that determines test results) and the run stops when its
 *    total differs from evidence/content-hash-final.json (the tree the final regression ran on). Every inventory file is in
 *    the ZIP except binary media (listed with the reason in evidence/SOURCE_RECONCILIATION.txt; their hashes stay in the
 *    inventory). Never: node_modules, dist, .tmp, test-results, *.db, *.key, .env*.
 * 2. Scans every collected file with the repo's secret rules (scripts/secret-scan.mjs) plus private-path and e-mail rules.
 *    Any hit stops the build (exit 1) and prints the file, line and rule only: never the matched text.
 * 3. Writes docs/wr-01/a7/SHA256SUMS (the docs folder) and .tmp/A7_REVIEW_PACKAGE.zip with MANIFEST.sha256 (every file in
 *    the ZIP). --check runs steps 1-2 only.
 * Read-only outside docs/wr-01/a7/SHA256SUMS and .tmp/. No network.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const CHECK = process.argv.includes('--check');
const SKIP_DIR = new Set(['node_modules', 'dist', '.tmp', 'test-results', 'playwright-report', '.vite', 'coverage', '.wr-data']);
const SKIP_FILE = /(?:\.(?:mp4|mov|wav|mp3|m4a|png|jpe?g|webp|gif|db|db-wal|db-shm|key|zip|tsbuildinfo)$|^\.env)/i;
const RULES = [
  ['PRIVATE_KEY_BLOCK', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS_ACCESS_KEY', /\bAKIA[0-9A-Z]{16}\b/],
  ['GOOGLE_API_KEY', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['GOOGLE_OAUTH_SECRET', /\bGOCSPX-[A-Za-z0-9_-]{10,}/],
  ['GOOGLE_ACCESS_TOKEN', /\bya29\.[A-Za-z0-9_-]{20,}/],
  ['GOOGLE_REFRESH_TOKEN', /\b1\/\/0[A-Za-z0-9_-]{20,}/],
  ['GITHUB_TOKEN', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ['ANTHROPIC_KEY', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OPENAI_KEY', /\bsk-(proj-)?[A-Za-z0-9]{32,}\b/],
  ['SLACK_TOKEN', /\bxox[abpr]-[A-Za-z0-9-]{10,}/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  // closeout review: JSON keys ("password": "...") and access/refresh/id/client-secret names too
  ['GENERIC_SECRET_ASSIGN', /\b(api[_-]?key|client[_-]?secret|secret|password|passwd|(?:access|refresh|id|bearer)[_-]?token|token)["']?\s*[:=]\s*['"][^'"\s]{16,}['"]/i],
  ['WINDOWS_USER_PATH', /\b[A-Za-z]:[\\/]{1,2}Users[\\/]{1,2}(?!<|Public\b|Default\b|runneradmin\b|USER\b|user\b|me\b|%)[A-Za-z0-9._-]+/],
  ['POSIX_HOME_PATH', /\/(?:home|Users)\/(?!<|runner\b|user\b|me\b|USER\b)[a-z][a-z0-9._-]{1,30}\//],
  ['EMAIL', /\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|test)|users\.noreply\.github\.com|anthropic\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/],
];
// reviewed 2026-12-09: deliberate fakes that prove URL-userinfo refusal and log redaction (no real user, address or secret)
const KNOWN_FAKES = new Set([
  'packages/publishing/test/a5-r1.test.ts EMAIL', // https://u:p@... userinfo URL is refused
  'tests/integration/research.test.ts EMAIL', // https://user:pw@... userinfo URL is refused
  'tests/integration/security.test.ts WINDOWS_USER_PATH', // a fake "alice" user path in a redaction fixture
  'scripts/native-boundary/cpc/launcher-fixture.ps1 GOOGLE_OAUTH_SECRET', // GOCSPX- fake in the stderr redaction fixture
  // reviewed 2026-12-09 (closeout): redaction / never-persist fixtures; every value is a labelled fake (FIXTURE, SENTINEL,
  // DUMMY, FAKE, an alphabet run, or the public jwt.io sample token)
  'packages/publishing/test/a5-harness.ts GOOGLE_ACCESS_TOKEN', 'packages/publishing/test/a5-harness.ts GENERIC_SECRET_ASSIGN',
  'packages/publishing/test/a5-r1.test.ts GOOGLE_ACCESS_TOKEN', 'packages/publishing/test/a5-r1.test.ts GENERIC_SECRET_ASSIGN',
  'packages/publishing/test/cpc-security.test.ts GENERIC_SECRET_ASSIGN',
  'packages/publishing/test/youtube-analytics.test.ts GOOGLE_OAUTH_SECRET', 'packages/publishing/test/youtube-analytics.test.ts GOOGLE_ACCESS_TOKEN', 'packages/publishing/test/youtube-analytics.test.ts GENERIC_SECRET_ASSIGN',
  'packages/publishing/test/youtube-oauth.test.ts GOOGLE_OAUTH_SECRET', 'packages/publishing/test/youtube-oauth.test.ts GOOGLE_ACCESS_TOKEN', 'packages/publishing/test/youtube-oauth.test.ts GENERIC_SECRET_ASSIGN',
  'tests/integration/a7-creative-profile.test.ts ANTHROPIC_KEY', 'tests/integration/contracts-migrations.test.ts ANTHROPIC_KEY',
  'tests/integration/redact.test.ts GOOGLE_ACCESS_TOKEN', 'tests/integration/redact.test.ts GOOGLE_REFRESH_TOKEN', 'tests/integration/redact.test.ts GOOGLE_OAUTH_SECRET', 'tests/integration/redact.test.ts GENERIC_SECRET_ASSIGN',
  'tests/integration/research-r1.test.ts GOOGLE_API_KEY', 'tests/integration/security.test.ts GOOGLE_ACCESS_TOKEN', 'tests/integration/security.test.ts JWT',
]);

function walk(rel, out) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return;
  const st = fs.lstatSync(abs);
  if (st.isSymbolicLink()) return;
  if (st.isDirectory()) {
    for (const n of fs.readdirSync(abs).sort()) if (!SKIP_DIR.has(n)) walk(path.posix.join(rel, n), out);
  } else if (st.isFile() && !SKIP_FILE.test(path.basename(rel)) && rel !== 'docs/wr-01/a7/SHA256SUMS') out.push(rel);
}
// F08: the source part is the hashed tree itself, reconciled against the final regression's content hash
const INV = 'docs/wr-01/a7/evidence/SOURCE_INVENTORY.sha256';
const REC = 'docs/wr-01/a7/evidence/SOURCE_RECONCILIATION.txt';
const FINAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/wr-01/a7/evidence/content-hash-final.json'), 'utf8'));
const hashNow = JSON.parse(execFileSync(process.execPath, ['scripts/content-hash.mjs', '--inventory', INV], { cwd: ROOT, encoding: 'utf8' }));
if (hashNow.totalSha256 !== FINAL.totalSha256) {
  console.log(`source tree changed since the final regression: now ${hashNow.totalSha256}, content-hash-final.json ${FINAL.totalSha256}. Re-run the regression and content-hash first.`);
  if (!CHECK) process.exit(1);
}
const inventory = fs.readFileSync(path.join(ROOT, INV), 'utf8').replace(/\n$/, '').split('\n').map((l) => ({ sha: l.slice(0, 64), file: l.slice(66) }));
const excluded = inventory.filter((x) => SKIP_FILE.test(path.basename(x.file)));
/** the real reason a file is not packaged */
const whyExcluded = (f) => /\.(?:mp4|mov|wav|mp3|m4a|png|jpe?g|webp|gif)$/i.test(f) ? 'binary media' : /\.(?:db|db-wal|db-shm)$/i.test(f) ? 'database' : /\.key$/i.test(f) ? 'key file' : /^\.env/i.test(path.basename(f)) ? 'env file (may hold secrets)' : /\.zip$/i.test(f) ? 'archive' : 'build artefact';
const gitHead = (() => { try { return execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return 'NO_GIT'; } })();
const headSubject = (() => { try { return execFileSync('git', ['-C', ROOT, 'log', '-1', '--format=%h %s'], { encoding: 'utf8' }).trim(); } catch { return 'no git'; } })();
const dirty = (() => { try { return execFileSync('git', ['-C', ROOT, 'status', '--porcelain', '--', 'packages', 'apps', 'tests', 'scripts'], { encoding: 'utf8' }).split('\n').filter(Boolean).length; } catch { return null; } })();
const docsExcluded = [];
const walkAll = (rel) => {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return;
  const st = fs.lstatSync(abs);
  if (st.isSymbolicLink()) docsExcluded.push(`${rel} (symbolic link)`);
  else if (st.isDirectory()) for (const n of fs.readdirSync(abs).sort()) walkAll(path.posix.join(rel, n));
  else if (SKIP_FILE.test(path.basename(rel))) docsExcluded.push(rel);
};
walkAll('docs/wr-01/a7');
walkAll('.claude/skills/wr-professional-video-director');
fs.writeFileSync(path.join(ROOT, REC), [
  'WR-01.A7 source reconciliation (written by scripts/a7/package-review.mjs)',
  `tested source tree: ${inventory.length} files, totalSha256 ${FINAL.totalSha256} (evidence/content-hash-final.json = this inventory, re-derived at packaging)`,
  `git HEAD of the checkout: ${gitHead}; ${dirty ?? '?'} path(s) under packages/apps/tests/scripts differ from HEAD (uncommitted A7 work).`,
  'The tests, the e2e run and every mutant ran on the WORKING TREE identified by totalSha256. HEAD is the last local commit',
  `(${headSubject}); the paths above that differ from it are uncommitted work on top. Nothing was pushed.`,
  `in the ZIP: ${inventory.length - excluded.length} of ${inventory.length} inventory files (byte-identical; check each against MANIFEST.sha256).`,
  `not in the ZIP: ${excluded.length} inventory file(s); their sha256 is in SOURCE_INVENTORY.sha256:`,
  ...excluded.map((x) => `  ${x.sha}  ${x.file}  (${whyExcluded(x.file)}, not packaged)`),
  ...docsExcluded.map((f) => `  docs/skill file not packaged: ${f}  (${whyExcluded(f)})`),
  'In the ZIP but not in the inventory (not test inputs): docs/wr-01/a7/** and .claude/skills/wr-professional-video-director/**.',
  '',
].join('\n'));
const files = [];
walk('docs/wr-01/a7', files);
walk('.claude/skills/wr-professional-video-director', files);
for (const x of inventory) if (!SKIP_FILE.test(path.basename(x.file))) files.push(x.file);

const hits = [];
const fixtureHits = [];
for (const f of files) {
  const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
  text.split('\n').forEach((line, i) => {
    // closeout review: no blanket test-folder exemption; only a reviewed (file, rule) pair is a known fake
    for (const [name, re] of RULES) if (re.test(line)) (KNOWN_FAKES.has(`${f} ${name}`) ? fixtureHits : hits).push(`${f}:${i + 1} ${name}`);
  });
}
console.log(`files: ${files.length}`);
console.log(`secret-scan: ${hits.length} blocking hit(s), ${fixtureHits.length} reviewed known-fake hit(s)`);
for (const h of hits) console.log(`  HIT ${h}`);
if (hits.length) process.exit(1);
if (CHECK) process.exit(0);

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, f))).digest('hex');
const docs = files.filter((f) => f.startsWith('docs/wr-01/a7/'));
fs.writeFileSync(path.join(ROOT, 'docs/wr-01/a7/SHA256SUMS'), docs.map((f) => `${sha(f)} *${f.slice('docs/wr-01/a7/'.length)}`).join('\n') + '\n');
const all = [...files, 'docs/wr-01/a7/SHA256SUMS'];
const stage = path.join(ROOT, '.tmp', 'a7-review-stage');
fs.rmSync(stage, { recursive: true, force: true });
for (const f of all) {
  fs.mkdirSync(path.dirname(path.join(stage, f)), { recursive: true });
  fs.copyFileSync(path.join(ROOT, f), path.join(stage, f));
}
// closeout review: the staged bytes must still be the hashed tree (nothing changed between hashing and copying)
const invSha = new Map(inventory.map((x) => [x.file, x.sha]));
const stagedSha = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(stage, f))).digest('hex');
const drift = all.filter((f) => invSha.has(f) && invSha.get(f) !== stagedSha(f));
if (drift.length) {
  console.log(`staged copy differs from SOURCE_INVENTORY.sha256 for ${drift.length} file(s): ${drift.slice(0, 5).join(', ')}`);
  process.exit(1);
}
fs.writeFileSync(path.join(stage, 'MANIFEST.sha256'), all.map((f) => `${sha(f)} *${f}`).join('\n') + '\n');
const zip = path.join(ROOT, '.tmp', 'A7_REVIEW_PACKAGE.zip');
fs.rmSync(zip, { force: true });
execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Compress-Archive -Path '${stage}\\*' -DestinationPath '${zip}' -CompressionLevel Optimal`], { stdio: 'inherit' });
console.log(`zip: ${path.relative(ROOT, zip)} ${fs.statSync(zip).size} bytes sha256 ${crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex')}`);
console.log(`manifest: ${all.length} files`);
