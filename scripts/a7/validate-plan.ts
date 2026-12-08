/**
 * WR-01.A7 Track B - validate a plan proposal body with the repo's own contract and core rules (read-only).
 *
 *   node scripts/a7/validate-plan.ts [docs/wr-01/a7/plan/plan-a7-proposal.json]
 *
 * Checks: PlanBodySchema (zod, @wr/contracts) + validatePlanBody (@wr/core: window, duplicate ids, DST, maxPerDay),
 * plus A7 proposal rules (no duplicate topics/titles, >= 3 exploration slots, first three slots fixed, ~13 slots).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PlanBodySchema, canonicalJson, sha256Hex } from '@wr/contracts';
import { validatePlanBody } from '@wr/core';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const file = path.resolve(process.argv[2] ?? path.join(ROOT, 'docs', 'wr-01', 'a7', 'plan', 'plan-a7-proposal.json'));
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const parsed = PlanBodySchema.safeParse(raw);
const report: Record<string, unknown> = { file: path.relative(ROOT, file).replace(/\\/g, '/') };
if (!parsed.success) {
  report.schema = 'FAIL';
  report.issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exit(1);
}
const body = parsed.data;
report.schema = 'PASS (PlanBodySchema)';
report.schemaVersion = body.schemaVersion;
report.canonicalSha256 = sha256Hex(canonicalJson(body));
const coreErrors = validatePlanBody(body);
report.validatePlanBody = coreErrors.length ? coreErrors : 'PASS (0 errors)';

const extra: string[] = [];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const topicIds = body.slots.map((s) => /^(W3-S\d+|A6-[A-Z0-9]+)/.exec(s.topic)?.[1] ?? s.topic);
if (new Set(topicIds).size !== topicIds.length) extra.push('duplicate topic ids');
if (new Set(body.slots.map((s) => norm(s.title ?? ''))).size !== body.slots.length) extra.push('duplicate titles');
const expl = body.slots.filter((s) => s.topic.includes('EXPLORATION')).length;
if (expl < 3) extra.push(`only ${expl} exploration slots`);
const firstThree = topicIds.slice(0, 3).join(',');
if (firstThree !== 'W3-S01,W3-S03,W3-S04') extra.push(`first three slots are ${firstThree}`);
if (body.slots.length < 12 || body.slots.length > 14) extra.push(`slot count ${body.slots.length}`);
const sorted = [...body.slots].sort((a, b) => `${a.localDate}T${a.localTime}`.localeCompare(`${b.localDate}T${b.localTime}`));
if (sorted.map((s) => s.slotId).join() !== body.slots.map((s) => s.slotId).join()) extra.push('slots not in date order');
for (const s of body.slots) if (s.readiness === 'HOLD' && !(s.readinessReasons ?? []).length) extra.push(`${s.slotId}: HOLD without reason`);
report.a7Rules = extra.length ? extra : 'PASS';
const count = (k: (s: (typeof body.slots)[number]) => string) => body.slots.reduce<Record<string, number>>((a, s) => ((a[k(s)] = (a[k(s)] ?? 0) + 1), a), {});
report.summary = {
  slots: body.slots.length, window: body.window, timezone: body.timezone,
  readiness: count((s) => s.readiness ?? 'UNSET'), exploration: expl,
  day3Pillar: count((s) => /\((P0\d)/.exec(s.topic)?.[1] ?? '?'), repoPillar: count((s) => s.pillar), day3Format: count((s) => /Format ([ABEF])/.exec(s.topic)?.[1] ?? (/(Format [ABEF])/.exec(s.topic) ? '?' : 'see md')),
  monetization: count((s) => s.monetization), times: count((s) => s.localTime),
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
process.exit(coreErrors.length || extra.length ? 1 : 0);
