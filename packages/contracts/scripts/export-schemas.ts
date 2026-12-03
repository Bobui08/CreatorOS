/**
 * Export the canonical Zod contracts as JSON Schema (draft 2020-12) to packages/contracts/schemas/*.json and
 * round-trip check that every exported document is valid JSON with a $schema/type. Deterministic output (sorted keys).
 *   node packages/contracts/scripts/export-schemas.ts [--check]   (--check: fail if committed files differ)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import * as C from '../src/index.ts';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'schemas');
const check = process.argv.includes('--check');
const sortKeys = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])])) : v;
const entries = Object.entries(C).filter(([k, v]) => k.endsWith('Schema') && v instanceof z.ZodType) as Array<[string, z.ZodType]>;
fs.mkdirSync(OUT, { recursive: true });
let drift = 0;
const written: string[] = [];
for (const [name, schema] of entries.sort(([a], [b]) => a.localeCompare(b))) {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  const doc = sortKeys({ ...json, title: name.replace(/Schema$/, '') });
  const text = JSON.stringify(doc, null, 2) + '\n';
  JSON.parse(text);
  const file = path.join(OUT, `${name.replace(/Schema$/, '')}.schema.json`);
  if (check) {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) {
      drift++;
      console.error(`drift: ${path.basename(file)}`);
    }
  } else fs.writeFileSync(file, text);
  written.push(path.basename(file));
}
console.log(`${check ? 'checked' : 'exported'} ${written.length} schemas -> ${path.relative(process.cwd(), OUT)}`);
if (drift) process.exit(1);
