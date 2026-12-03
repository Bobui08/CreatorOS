/**
 * WR-01.A2.R1 S0: scan ALL tracked Git history (every blob reachable from any ref) for secrets and private paths before
 * any future push. Read-only; prints a REDACTED report (pattern class, commit, path, line number, masked excerpt only).
 *
 *   node scripts/secret-scan.mjs [--out <file.md>]
 *
 * Exit code 0 always (it is a report, not a gate); the counts are the result. No history rewrite is ever performed here.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 30 });
const RULES = [
  ['PRIVATE_KEY_BLOCK', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS_ACCESS_KEY', /\bAKIA[0-9A-Z]{16}\b/],
  ['GOOGLE_API_KEY', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['GITHUB_TOKEN', /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ['ANTHROPIC_KEY', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['OPENAI_KEY', /\bsk-(proj-)?[A-Za-z0-9]{32,}\b/],
  ['SLACK_TOKEN', /\bxox[abpr]-[A-Za-z0-9-]{10,}/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['GENERIC_SECRET_ASSIGN', /\b(api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*['"][^'"\s]{16,}['"]/i],
  ['WINDOWS_USER_PATH', /\b[A-Za-z]:[\\/]{1,2}Users[\\/]{1,2}(?!<|Public\b|Default\b|runneradmin\b|USER\b|user\b|me\b)[A-Za-z0-9._-]+/],
  ['POSIX_HOME_PATH', /\/(?:home|Users)\/(?!<|runner\b|user\b|me\b|USER\b)[a-z][a-z0-9._-]{1,30}\//],
  ['EMAIL', /\b[A-Za-z0-9._%+-]+@(?!example\.(?:com|org)|users\.noreply\.github\.com|anthropic\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/],
];
const mask = (s) => s.replace(/[A-Za-z0-9]/g, (c, i) => (i < 3 ? c : '*')).slice(0, 40);

const commits = git('rev-list', '--all').trim().split('\n').filter(Boolean);
const seenBlob = new Map(); // blob -> first (commit, path)
for (const c of commits.reverse()) {
  for (const line of git('ls-tree', '-r', c).trim().split('\n')) {
    const m = /^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(line);
    if (m && !seenBlob.has(m[1])) seenBlob.set(m[1], { commit: c.slice(0, 12), path: m[2] });
  }
}
const hits = [];
for (const [blob, where] of seenBlob) {
  if (/\.(png|jpe?g|gif|webp|ico|zip|mp4|wav|woff2?)$/i.test(where.path)) continue;
  const text = execFileSync('git', ['cat-file', '-p', blob], { maxBuffer: 1 << 28 }).toString('utf8');
  if (text.includes('\u0000')) continue;
  text.split(/\r?\n/).forEach((l, i) => {
    for (const [cls, re] of RULES) {
      const m = re.exec(l);
      if (m) hits.push({ cls, ...where, line: i + 1, excerpt: mask(m[0]) });
    }
  });
}
const byClass = Object.fromEntries(RULES.map(([c]) => [c, hits.filter((h) => h.cls === c).length]));
const out = [
  '# Tracked-history secret / private-path scan (redacted)',
  '',
  `- refs scanned: all (${commits.length} commits), unique text blobs: ${seenBlob.size}`,
  `- generated: ${new Date().toISOString()} by \`node scripts/secret-scan.mjs\` (read-only; no history rewrite)`,
  '- excerpts are masked (first 3 alphanumerics kept); no secret value is reproduced here.',
  '',
  '| class | hits |',
  '|---|---|',
  ...Object.entries(byClass).map(([c, n]) => `| ${c} | ${n} |`),
  '',
  '## Hits grouped by class and path',
  '',
  '| class | path | first commit | hits |',
  '|---|---|---|---|',
  ...[...hits.reduce((m, h) => m.set(`${h.cls}|${h.path}|${h.commit}`, (m.get(`${h.cls}|${h.path}|${h.commit}`) ?? 0) + 1), new Map())].map(([k, n]) => `| ${k.split('|').join(' | ')} | ${n} |`),
  '',
  '## First 200 hits (masked)',
  '',
  '| class | first commit | path | line | masked excerpt |',
  '|---|---|---|---|---|',
  ...hits.slice(0, 200).map((h) => `| ${h.cls} | ${h.commit} | ${h.path.replace(/\|/g, '/')} | ${h.line} | \`${h.excerpt}\` |`),
  hits.length > 200 ? `\n(${hits.length - 200} more hits omitted)` : '',
  '',
].join('\n');
const i = process.argv.indexOf('--out');
if (i > 0) fs.writeFileSync(process.argv[i + 1], out);
process.stdout.write(JSON.stringify({ commits: commits.length, blobs: seenBlob.size, byClass, total: hits.length }) + '\n');
