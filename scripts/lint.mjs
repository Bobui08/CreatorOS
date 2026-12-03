#!/usr/bin/env node
/**
 * WR-01 safety lint (A1-T02). Scans production source (packages/<pkg>/src, apps/<app>/src) for patterns the
 * architecture contract forbids. Exit 1 on any finding. Rules are regexes on source text with a per-line
 * `wr-lint-allow: <rule>` escape that must name the rule (none are used in production code today).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RULES = [
  { id: 'no-shell-true', re: /shell\s*:\s*true/, why: 'spawn with an argument array and shell:false (spec §2)' },
  // Bare exec()/execSync() calls (child_process). Member calls such as db.exec('PRAGMA …') are SQLite, not a shell.
  { id: 'no-exec', re: /(^|[^.\w])(execSync|exec|execFile|execFileSync)\s*\((?!\s*\w+\??\s*:)/, why: 'no shell command strings' },
  { id: 'no-child-exec-import', re: /import\s*\{[^}]*\bexec(Sync)?\b[^}]*\}\s*from\s*['"]node:child_process['"]/, why: 'child_process.exec runs a shell' },
  { id: 'no-eval', re: /\beval\s*\(|new\s+Function\s*\(/, why: 'no dynamic code execution' },
  { id: 'no-public-listener', re: /0\.0\.0\.0|host\s*:\s*['"]::['"]/, why: 'bind to loopback only' },
  { id: 'no-cors', re: /@fastify\/cors|Access-Control-Allow-Origin/, why: 'no CORS on the local API' },
  { id: 'no-live-enable', re: /liveAdapter\s*:\s*['"]ENABLED['"]|useLiveAdapters\s*:\s*true/, why: 'live adapters stay disabled in A1' },
  { id: 'no-secret-literal', re: /(sk-ant-[A-Za-z0-9]|ya29\.[A-Za-z0-9]|ghp_[A-Za-z0-9]{20}|AKIA[0-9A-Z]{16})/, why: 'no credentials in source' },
  { id: 'no-paid-endpoint', re: /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com/, why: 'no direct paid API calls' },
  // SQL on a Db handle built by template interpolation (savepoint names `${sp}` are generated internally).
  { id: 'no-sql-interp-user', re: /\b(db|d|this\.d|v)\.(run|get|all|exec)(<[^>]*>)?\(\s*`[^`]*\$\{(?!sp\})/, why: 'parameterize SQL (bind values, not template interpolation)' },
];
function* walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (/\.(ts|tsx|mjs|js)$/.test(e.name)) yield p;
  }
}
const roots = [];
for (const top of ['packages', 'apps']) {
  for (const pkg of fs.readdirSync(path.join(ROOT, top))) {
    const src = path.join(ROOT, top, pkg, 'src');
    if (fs.existsSync(src)) roots.push(src);
  }
}
const findings = [];
let files = 0;
for (const r of roots) {
  for (const f of walk(r)) {
    files++;
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      for (const rule of RULES) {
        const allowed = line.includes(`wr-lint-allow: ${rule.id}`) || (i > 0 && lines[i - 1].includes(`wr-lint-allow: ${rule.id}`));
        if (rule.re.test(line) && !allowed) findings.push(`${path.relative(ROOT, f)}:${i + 1} [${rule.id}] ${rule.why}`);
      }
    });
  }
}
if (findings.length) {
  console.error(findings.join('\n'));
  console.error(`lint: ${findings.length} finding(s) in ${files} files`);
  process.exit(1);
}
console.log(`lint: OK (${RULES.length} rules, ${files} files)`);
