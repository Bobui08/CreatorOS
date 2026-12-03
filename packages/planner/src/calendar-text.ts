import type { PlanBody } from '@wr/contracts';

/**
 * Human-readable month view of a wr.plan/1.1 body (Markdown). Pure; used by `wr planner calendar` and the A3 docs.
 * It renders what the plan says, including draft/hold reasons; it never upgrades a draft.
 */
export function renderPlanCalendar(b: PlanBody, o: { planId?: string; version?: number } = {}): string {
  const a = b.a3;
  const bySlot = new Map(b.slots.map((s) => [s.slotId, s]));
  const esc = (s: string) => s.replace(/[|\n]/g, ' ');
  const head = [
    `# ${esc(b.title)}`,
    '',
    `- plan: ${o.planId ?? '-'}${o.version ? ` v${o.version}` : ''} · schema ${b.schemaVersion} · timezone ${b.timezone} · window ${b.window.start} .. ${b.window.end}`,
  ];
  if (!a) return [...head, '', '(not an A3 plan: no day kinds or readiness recorded)', ''].join('\n');
  const m = a.capacityMath as Record<string, unknown>;
  head.push(
    `- readiness: **${a.readiness}** · data: ${a.dataClass} · snapshot ${a.researchSnapshot.snapshotId} (sha256 ${a.researchSnapshot.contentSha256.slice(0, 12)}…, as of ${a.researchSnapshot.asOf})`,
    `- labels: ${a.labels.join(' · ')}`,
    `- capacity: posts/week ${String(m.postsPerWeek ?? '?')} (basis ${String(m.basis ?? '?')}), target in horizon ${String(m.targetPostsInHorizon ?? '?')}, renders ${String(m.renders ?? b.slots.length)}, destinations ${String(m.destinations ?? '?')}`,
    `- strategy: ${a.strategy.mode}${a.strategy.applied ? ' (applied)' : ''}${a.strategy.cacheHit ? ' (cache hit)' : ''}`,
    '- simulation only: no live publishing, no scheduler.',
  );
  const rows = a.days.map((d) => {
    const s = d.slotIds.map((id) => bySlot.get(id)).filter((x) => !!x);
    const what = s.map((x) => `${x.localTime} ${esc(x.title ?? x.topic)} [${x.format}; ${x.platforms.join('+')}] ${x.readiness ?? ''}`).join('<br>') || esc(d.note);
    const why = s.flatMap((x) => x.readinessReasons ?? []).slice(0, 3).map(esc).join('; ');
    return `| ${d.localDate} | ${new Date(`${d.localDate}T00:00:00Z`).toUTCString().slice(0, 3)} | ${d.kind} | ${what} | ${why || '-'} |`;
  });
  const tail = ['', a.readiness === 'READY' ? '## Open research gaps (not blocking)' : '## Why not READY', ...(a.readinessReasons.length ? a.readinessReasons.map((r) => `- ${esc(r)}`) : ['- (none)']), '', '## Not scheduled', ...(a.rejected.length ? a.rejected.slice(0, 40).map((r) => `- ${esc(r.ref)}: ${esc(r.reason)}`) : ['- (none)'])];
  return [...head, '', '| date | day | kind | content | draft/hold reasons |', '|---|---|---|---|---|', ...rows, ...tail, ''].join('\n');
}
