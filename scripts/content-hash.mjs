/**
 * WR-01.A4 CR-A3-03: content hash of everything that determines test results (tracked AND untracked inputs), so a final
 * acceptance run can prove it ran on exactly the committed tree. `git status` alone is not enough.
 *
 *   node scripts/content-hash.mjs [--engine <lumreels dir>] [--out <file.json>] [--inventory <file>]
 *
 * --inventory writes the exact per-file lines that are hashed (`<sha256>  <path>`, sorted as walked). The sha256 of those
 * lines joined by a newline (the file without its final newline) is totalSha256, so anyone can re-derive the total.
 *
 * Included: packages/ apps/ tests/ scripts/ and the root build/test configs.
 * Excluded (generated or not an input): node_modules, dist, .tmp, test-results, playwright-report, *.tsbuildinfo, docs/.
 * Output: one digest per top-level dir plus a total. With --engine, the LumReels engine pin is recorded
 * (git HEAD + porcelain hash + package.json version) without reading or writing anything else there.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const DIRS = ['packages', 'apps', 'tests', 'scripts'];
const ROOT_FILES = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.json', 'tsconfig.base.json', 'vitest.config.ts', 'eslint.config.js', '.gitignore', '.gitattributes'];
const SKIP_DIR = new Set(['node_modules', 'dist', '.tmp', 'test-results', 'playwright-report', '.vite', 'coverage']);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) throw new Error(`symlink in source tree: ${path.relative(ROOT, p)}`);
    if (e.isDirectory()) {
      if (!SKIP_DIR.has(e.name)) walk(p, out);
    } else if (e.isFile() && !e.name.endsWith('.tsbuildinfo')) out.push(p);
  }
}
const groups = {};
const lines = [];
for (const d of DIRS) {
  const files = [];
  if (fs.existsSync(d)) walk(path.join(ROOT, d), files);
  const entries = files.map((f) => `${sha(fs.readFileSync(f))}  ${path.relative(ROOT, f).split(path.sep).join('/')}`);
  groups[d] = { files: entries.length, sha256: sha(entries.join('\n')) };
  lines.push(...entries);
}
const rootEntries = ROOT_FILES.filter((f) => fs.existsSync(f)).map((f) => `${sha(fs.readFileSync(f))}  ${f}`);
groups['(root configs)'] = { files: rootEntries.length, sha256: sha(rootEntries.join('\n')) };
lines.push(...rootEntries);
const result = { generatedAt: new Date().toISOString(), totalFiles: lines.length, totalSha256: sha(lines.join('\n')), groups };
const ei = process.argv.indexOf('--engine');
if (ei > 0) {
  const dir = process.argv[ei + 1];
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
  result.engine = {
    name: 'lumreels',
    head: git('rev-parse', 'HEAD'),
    porcelainSha256: sha(git('status', '--porcelain')),
    version: JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version,
    node: process.version,
  };
}
const ii = process.argv.indexOf('--inventory');
if (ii > 0) fs.writeFileSync(process.argv[ii + 1], lines.join('\n') + '\n');
const oi = process.argv.indexOf('--out');
if (oi > 0) fs.writeFileSync(process.argv[oi + 1], JSON.stringify(result, null, 2) + '\n');
process.stdout.write(JSON.stringify({ totalFiles: result.totalFiles, totalSha256: result.totalSha256, engine: result.engine?.head?.slice(0, 12) ?? null }) + '\n');
