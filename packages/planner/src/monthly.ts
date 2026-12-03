/**
 * WR-01.A3 deterministic rolling planner. Pure function: no I/O, no clock, no model call (runtime research/planning is
 * deterministic Node code; optional AI advice is validated input only). Same input -> same plan body.
 *
 * Policy (also in docs/wr-01/a3/PLANNER_POLICY.md):
 *  - Horizon: `days` calendar days from `startDate` in the channel timezone; start may not be in the past.
 *  - Only HIGH_PRIORITY and RESEARCH_MORE candidates may be scheduled; HOLD / LOW_PRIORITY / NO_SCORE never are.
 *  - READY needs: known capacity, HIGH_PRIORITY with no hold, demo available when needed, rights cleared. Otherwise DRAFT.
 *  - First `bufferDays` days are PRODUCTION days (no ready assets are manufactured); zero-post days are normal.
 *  - Posts = min(maxPostsPerWeek, capacity-derived items/week, advice) prorated to the horizon; one slot = one master
 *    asset (one render) published to N destinations.
 */
import type { A3ResearchExport, PlanBody, PlanSlot, PlannerCapacity, PlannerRequest, StrategyAdvice } from '@wr/contracts';

export const PLANNER_VERSION = 'planner/1';

export interface MonthlyPlanInput {
  request: PlannerRequest;
  timezone: string;
  /** Today's local date in the channel timezone (from the service clock). */
  todayLocal: string;
  snapshot: { snapshotId: string; contentSha256: string; exportDigest: string; asOf: string; cutoffSemantics: string; exportJson: A3ResearchExport };
  /** candidateIds already scheduled by OTHER plans of this channel in an overlapping window (novelty, A3-T13). */
  alreadyPlanned: ReadonlySet<string>;
  /** Resolve a local slot time; returns ok:false for a DST gap. Injected so this package stays I/O- and core-free. */
  toUtc: (localDate: string, localTime: string, policy?: 'earlier' | 'later') => { ok: true; ambiguous: boolean } | { ok: false; reason: string };
  advice?: { advice: StrategyAdvice; mode: 'FIXTURE' | 'LIVE'; callId: string | null; cacheHit: boolean } | null;
  /** The channel's research profile revision now; a different one than the snapshot's keeps the plan NOT_READY. */
  currentProfileRevision?: number;
}

export interface MonthlyPlanResult {
  body: PlanBody;
  summary: { contentSlots: number; readySlots: number; draftSlots: number; renders: number; destinations: number; restDays: number; productionDays: number; researchDays: number };
}

const DAY = 86_400_000;
export function addDays(localDate: string, n: number): string {
  return new Date(Date.parse(`${localDate}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}
const normTitle = (t: string) => t.toLowerCase().replace(/fixture:\s*/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export function capacityMath(c: PlannerCapacity, formats: readonly ('short' | 'long')[], days: number, advicePostsPerWeek: number | null) {
  const per = formats.map((f) => c.minutesPerItem[f]);
  const known = c.ownerMinutesPerWeek !== null && per.every((m) => m.value !== null && m.basis !== 'UNKNOWN');
  // Conservative: the most expensive requested format sets the per-item cost (no averaging that would overcommit).
  const itemMinutes = known ? Math.max(...per.map((m) => m.value ?? 0)) : null;
  const budgetPerWeek = c.ownerMinutesPerWeek === null ? null : Math.floor(c.ownerMinutesPerWeek * (1 - c.safetyMargin));
  const capacityPerWeek = known && itemMinutes ? Math.floor((budgetPerWeek ?? 0) / itemMinutes) : null;
  // Unknown capacity: a conservative DRAFT-only placeholder rate (<= 2/week), never READY.
  const candidatesPerWeek = [c.maxPostsPerWeek, capacityPerWeek ?? Math.min(2, c.maxPostsPerWeek), ...(advicePostsPerWeek === null ? [] : [advicePostsPerWeek])];
  const postsPerWeek = Math.max(0, Math.min(...candidatesPerWeek));
  return {
    capacityKnown: known,
    basis: known ? (per.every((m) => m.basis === 'MEASURED') ? 'MEASURED' : 'ESTIMATED') : 'UNKNOWN',
    ownerMinutesPerWeek: c.ownerMinutesPerWeek,
    safetyMargin: c.safetyMargin,
    budgetMinutesPerWeek: budgetPerWeek,
    minutesPerItemConservative: itemMinutes,
    capacityPostsPerWeek: capacityPerWeek,
    maxPostsPerWeek: c.maxPostsPerWeek,
    advicePostsPerWeek,
    postsPerWeek,
    targetPostsInHorizon: Math.floor((postsPerWeek * days) / 7),
  };
}

/** No backdating (A3-T11). Shared by planMonth and the service pre-check that runs before any strategy call. */
export function assertStartNotPast(startDate: string, todayLocal: string, timezone: string): void {
  if (startDate < todayLocal) throw new Error(`PAST_START: startDate ${startDate} is before today ${todayLocal} in ${timezone} (no backdating)`);
}

export function planMonth(i: MonthlyPlanInput): MonthlyPlanResult {
  const r = i.request;
  assertStartNotPast(r.startDate, i.todayLocal, i.timezone);
  const exp = i.snapshot.exportJson;
  const end = addDays(r.startDate, r.days - 1);
  const advice = i.advice?.advice ?? null;
  const math = capacityMath(r.capacity, r.formats, r.days, advice ? advice.postsPerWeek : null);
  const rejected: Array<{ ref: string; reason: string }> = [];

  // 1) eligibility (deterministic gates; advice cannot add or un-hold a candidate)
  const seenTitles = new Map<string, string>();
  const eligible: Array<A3ResearchExport['candidates'][number]> = [];
  const sorted = [...exp.candidates].sort((a, b) => {
    const pr = (x: string) => (x === 'HIGH_PRIORITY' ? 0 : x === 'RESEARCH_MORE' ? 1 : 2);
    return pr(a.score.priority) - pr(b.score.priority) || (b.score.conservativeScore ?? -1) - (a.score.conservativeScore ?? -1) || a.candidate.candidateId.localeCompare(b.candidate.candidateId);
  });
  for (const x of sorted) {
    const id = `${x.candidate.candidateId}@${x.candidate.revision}`;
    const t = normTitle(x.candidate.body.title);
    if (!r.formats.includes(x.candidate.body.format as 'short' | 'long')) rejected.push({ ref: id, reason: `FORMAT_NOT_REQUESTED: ${x.candidate.body.format}` });
    else if (x.score.priority !== 'HIGH_PRIORITY' && x.score.priority !== 'RESEARCH_MORE') rejected.push({ ref: id, reason: `${x.score.priority}: ${x.score.holdReasons.join('; ') || 'not eligible for scheduling'}`.slice(0, 300) });
    else if (i.alreadyPlanned.has(x.candidate.candidateId)) rejected.push({ ref: id, reason: 'ALREADY_PLANNED: scheduled by another plan of this channel in an overlapping window' });
    else if (seenTitles.has(t)) rejected.push({ ref: id, reason: `DUPLICATE_TOPIC: same normalized title as ${seenTitles.get(t)}` });
    else {
      seenTitles.set(t, id);
      eligible.push(x);
    }
  }
  // Advice may only reorder eligible candidates; unknown ids are reported, never added.
  if (advice) {
    const pos = new Map(advice.candidateOrder.map((c, k) => [c, k]));
    for (const c of advice.candidateOrder) if (!eligible.some((e) => e.candidate.candidateId === c)) rejected.push({ ref: `advice:${c}`, reason: 'ADVICE_IGNORED: candidate not eligible or not in the pinned snapshot' });
    eligible.sort((a, b) => (pos.get(a.candidate.candidateId) ?? 999) - (pos.get(b.candidate.candidateId) ?? 999));
  }

  // 2) placement: after the production buffer, evenly spaced, at most maxPerDay (1 slot/day by default)
  const firstContent = Math.min(r.capacity.bufferDays, r.days);
  const available = Math.max(0, r.days - firstContent);
  const perDay = Math.max(0, Math.min(1, r.capacity.maxPerDay));
  const total = Math.min(eligible.length, math.targetPostsInHorizon, available * perDay);
  for (const x of eligible.slice(total)) rejected.push({ ref: `${x.candidate.candidateId}@${x.candidate.revision}`, reason: 'CAPACITY: not placed within the capacity-limited cadence of this horizon' });
  const slots: PlanSlot[] = [];
  const dayKind = new Map<string, { kind: 'CONTENT' | 'REST' | 'RESEARCH' | 'PRODUCTION' | 'BUFFER'; slotIds: string[]; note: string }>();
  for (let d = 0; d < r.days; d++) dayKind.set(addDays(r.startDate, d), { kind: d < firstContent ? 'BUFFER' : 'REST', slotIds: [], note: d < firstContent ? 'production buffer: script/record/render ahead of the first post' : 'no post (zero-post day)' });
  const planPlatforms = (fmt: string) => (fmt === 'long' ? (r.platforms.includes('youtube') ? (['youtube'] as const) : r.platforms) : r.platforms);
  for (let k = 0; k < total; k++) {
    const x = eligible[k]!;
    const date = addDays(r.startDate, firstContent + Math.floor((k * available) / total));
    let time = r.publishTime;
    let policy: 'earlier' | 'later' | undefined;
    let t = i.toUtc(date, time);
    if (!t.ok) {
      // DST gap: move one hour later and say so (never silently).
      const [h, m] = time.split(':').map(Number) as [number, number];
      // Re-review P3: never wrap 23:xx to 00:xx of the same date.
      if (h < 23) {
        time = `${String(h + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
        t = i.toUtc(date, time);
        if (t.ok) rejected.push({ ref: `${date} ${r.publishTime}`, reason: `DST_GAP: local time does not exist; slot moved to ${time}` });
      }
      if (!t.ok) {
        // No valid local time on this date: the candidate is not placed (never an invalid slot time in the plan body).
        rejected.push({ ref: `${x.candidate.candidateId}@${x.candidate.revision}`, reason: `DST_GAP_UNRESOLVED: ${date} ${r.publishTime} does not exist and no later valid time that date; not placed` });
        continue;
      }
    }
    if (t.ok && t.ambiguous) policy = 'earlier';
    const c = x.candidate;
    const reasons: string[] = [];
    if (!math.capacityKnown) reasons.push('CAPACITY_UNKNOWN');
    if (x.score.priority !== 'HIGH_PRIORITY') reasons.push(`${x.score.priority}: exploratory only`);
    if (x.score.holdReasons.length) reasons.push(...x.score.holdReasons.map((h) => `HOLD: ${h}`.slice(0, 200)));
    if (c.body.recheckAt.slice(0, 10) < i.todayLocal) reasons.push(`RECHECK_DUE: candidate recheckAt ${c.body.recheckAt.slice(0, 10)} has passed; needs a newer research export`);
    const demo = c.body.requiredDemo.needed ? (r.capacity.demoAvailable[c.candidateId] ?? c.body.requiredDemo.available) : 'YES';
    if (demo !== 'YES') reasons.push(`DEMO_${demo}: ${c.body.requiredDemo.description}`.slice(0, 200));
    if (r.capacity.rightsCleared !== true) reasons.push(r.capacity.rightsCleared === false ? 'RIGHTS_NOT_CLEARED' : 'RIGHTS_UNKNOWN');
    const slotId = `s-${date.replace(/-/g, '')}-1`;
    const evidence = [...new Set([...Object.values(c.body.components).flatMap((v) => v.evidenceIds), ...c.body.claims.flatMap((v) => v.evidenceIds)])].slice(0, 20);
    slots.push({
      slotId, localDate: date, localTime: time, ...(policy ? { offsetPolicy: policy } : {}),
      topic: c.body.title.slice(0, 200), pillar: c.body.pillar.slice(0, 80), format: c.body.format as PlanSlot['format'],
      platforms: [...planPlatforms(c.body.format)], claimType: 'educational',
      monetization: c.body.monetization.route === 'digital-product' ? 'own-product' : c.body.monetization.route,
      evidenceRefs: evidence.map((e) => `evidence://${e}`),
      candidateRef: { candidateId: c.candidateId, revision: c.revision },
      readiness: reasons.length ? 'DRAFT' : 'READY', readinessReasons: reasons.slice(0, 12),
      title: c.body.title.slice(0, 200), hookConcept: c.body.hookConcept.slice(0, 300), durationSec: null,
      disclosures: c.body.disclosures.filter((d) => d !== 'NONE'),
      masterAssetKey: `master-${c.candidateId}-r${c.revision}`.slice(0, 120),
      experiment: { variable: advice?.experimentVariable ?? r.experimentVariable, hypothesis: `${(advice?.experimentVariable ?? r.experimentVariable)} effect on stayed-to-watch and US share (cohort vs channel median at same age)`.slice(0, 300), windows: ['24h', '72h', '7d', '28d'] },
    });
    const dk = dayKind.get(date)!;
    dk.kind = 'CONTENT';
    dk.slotIds.push(slotId);
    dk.note = `${c.body.format} → ${planPlatforms(c.body.format).join('+')} (1 render)`;
    const prev = addDays(date, -1);
    const pd = dayKind.get(prev);
    if (pd && pd.kind === 'REST') {
      pd.kind = 'PRODUCTION';
      pd.note = `prepare ${slotId}: script, record demo, render, QA`;
    }
  }
  if (total === 0) for (const [, v] of dayKind) if (v.kind === 'REST' || v.kind === 'BUFFER') { v.kind = 'RESEARCH'; v.note = 'no eligible candidate: resolve holds / import missing evidence (see unresolved)'; }

  const ready = slots.filter((s) => s.readiness === 'READY').length;
  const planReasons: string[] = [];
  if (!math.capacityKnown) planReasons.push('CAPACITY_UNKNOWN: owner time or per-format minutes unknown');
  if (slots.length === 0) planReasons.push('NO_CONTENT_SLOTS: no eligible candidate in the pinned snapshot');
  if (ready < slots.length) planReasons.push(`${slots.length - ready} of ${slots.length} content slots are DRAFT`);
  if (exp.dataClass === 'MIXED') planReasons.push('MIXED_DATA_CLASS');
  const profileChanged = i.currentProfileRevision !== undefined && i.currentProfileRevision !== exp.profileRevision;
  if (profileChanged) planReasons.push(`PROFILE_CHANGED: snapshot uses research profile r${exp.profileRevision}, channel is now at r${i.currentProfileRevision}; export and pin a new snapshot`);
  for (const u of exp.unresolved.slice(0, 8)) planReasons.push(`UNRESOLVED: ${u}`.slice(0, 300));
  const isReady = math.capacityKnown && slots.length > 0 && ready === slots.length && exp.dataClass !== 'MIXED' && !profileChanged;
  const labels = [exp.dataClass === 'FIXTURE' ? 'FIXTURE plan — simulation only' : `${exp.dataClass} research snapshot`, isReady ? 'READY for owner review (simulation only; live publishing disabled)' : 'EXPLORATORY DRAFT — not a production calendar'];
  const days = [...dayKind.entries()].map(([localDate, v]) => ({ localDate, kind: v.kind, slotIds: v.slotIds, note: v.note.slice(0, 200) }));
  const body: PlanBody = {
    schemaVersion: 'wr.plan/1.1',
    title: `${r.planId}: ${r.startDate}..${end} (${exp.dataClass}${isReady ? '' : ', draft'})`.slice(0, 200),
    timezone: i.timezone,
    window: { start: r.startDate, end },
    maxPerDay: Math.max(1, r.capacity.maxPerDay),
    slots,
    notes: `Deterministic ${PLANNER_VERSION} from research snapshot ${i.snapshot.snapshotId} (${exp.dataClass}). ${labels.join('. ')}. Publish time ${r.publishTime} ${i.timezone} is a configurable hypothesis, not a proven best time. No performance guarantee.`.slice(0, 2000),
    a3: {
      plannerVersion: PLANNER_VERSION,
      researchSnapshot: { snapshotId: i.snapshot.snapshotId, contentSha256: i.snapshot.contentSha256, exportDigest: i.snapshot.exportDigest, asOf: i.snapshot.asOf, cutoffSemantics: i.snapshot.cutoffSemantics.slice(0, 300) },
      profileRevision: exp.profileRevision,
      dataClass: exp.dataClass,
      readiness: isReady ? 'READY' : 'NOT_READY',
      readinessReasons: planReasons.slice(0, 30),
      capacity: r.capacity as unknown as Record<string, unknown>,
      capacityMath: { ...math, renders: slots.length, destinations: slots.reduce((a, s) => a + s.platforms.length, 0), maxConcurrentRender: r.capacity.maxConcurrentRender, renderMinutesPerDay: r.capacity.renderMinutesPerDay },
      days,
      rejected: rejected.slice(0, 60),
      strategy: i.advice ? { mode: i.advice.mode, callId: i.advice.callId, cacheHit: i.advice.cacheHit, applied: true, notes: advice!.rationale.slice(0, 500) } : { mode: 'OFF', callId: null, cacheHit: false, applied: false, notes: 'AI strategy OFF: deterministic plan only' },
      labels,
    },
  };
  const count = (k: string) => days.filter((d) => d.kind === k).length;
  return { body, summary: { contentSlots: slots.length, readySlots: ready, draftSlots: slots.length - ready, renders: slots.length, destinations: body.a3!.capacityMath.destinations as number, restDays: count('REST'), productionDays: count('PRODUCTION') + count('BUFFER'), researchDays: count('RESEARCH') } };
}
