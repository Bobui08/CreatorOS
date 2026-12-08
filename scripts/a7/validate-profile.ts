/**
 * WR-01.A7 Track B - validate a creative profile against the frozen CreativeProfileSchema (read-only, no network,
 * no agent call, no settings files read).
 *
 *   node scripts/a7/validate-profile.ts [docs/wr-01/a7/research/creative-profile-wr-v1.json]
 *
 * Prints PASS/FAIL, canonical JSON length (limit 6000) and the profile digest (digest() from @wr/contracts, the same
 * function the canary uses for creativeProfile.digest).
 */
import fs from 'node:fs';
import path from 'node:path';
import { CreativeProfileSchema, canonicalJson, digest } from '@wr/contracts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const file = path.resolve(process.argv[2] ?? path.join(ROOT, 'docs', 'wr-01', 'a7', 'research', 'creative-profile-wr-v1.json'));
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const r = CreativeProfileSchema.safeParse(raw);
const out: Record<string, unknown> = { file: path.relative(ROOT, file).replace(/\\/g, '/'), fileBytes: fs.statSync(file).size };
if (!r.success) {
  out.schema = 'FAIL';
  out.issues = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  process.exit(1);
}
out.schema = 'PASS (CreativeProfileSchema wr.creative-profile/1)';
out.profileId = r.data.profileId;
out.revision = r.data.revision;
out.canonicalChars = canonicalJson(r.data).length;
out.digest = digest(r.data);
process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
