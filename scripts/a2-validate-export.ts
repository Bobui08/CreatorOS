/**
 * Validate an A3 research export file and write its receipt (schema + canonical digest recomputation).
 *   node scripts/a2-validate-export.ts [docs/wr-01/a2/dossier/A3_RESEARCH_EXPORT.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { A3ResearchExportSchema, canonicalJson, sha256Hex } from '@wr/contracts';

const ROOT = path.resolve(import.meta.dirname, '..');
const file = path.resolve(process.argv[2] ?? path.join(ROOT, 'docs', 'wr-01', 'a2', 'dossier', 'A3_RESEARCH_EXPORT.json'));
const raw = fs.readFileSync(file);
const json = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
const parsed = A3ResearchExportSchema.safeParse(json);
const { digest, ...rest } = json;
const recomputed = sha256Hex(canonicalJson(rest));
const ok = parsed.success && digest === recomputed;
const lines = [
  '# A3_RESEARCH_EXPORT validation receipt',
  '',
  `file: ${path.relative(ROOT, file).split(path.sep).join('/')}`,
  `file sha256: ${sha256Hex(raw)}`,
  `schema: ${String(json.schemaVersion)} -> ${parsed.success ? 'VALID' : `INVALID: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`}`,
  `canonical digest (stored): ${String(digest)}`,
  `canonical digest (recomputed over all fields except digest): ${recomputed}`,
  `match: ${digest === recomputed}`,
  `dataClass: ${String(json.dataClass)}`,
  `profileRevision: ${String(json.profileRevision)}`,
  `researchRunId: ${String(json.researchRunId)}`,
  `asOf: ${String(json.asOf)}`,
  `candidates: ${(json.candidates as unknown[]).length}; evidence: ${(json.evidence as unknown[]).length}; notACalendar: ${String(json.notACalendar)}`,
  `result: ${ok ? 'PASS' : 'FAIL'}`,
  '',
];
fs.writeFileSync(file.replace(/\.json$/, '.validation.txt'), lines.join('\n'));
console.log(lines.join('\n'));
process.exit(ok ? 0 : 1);
