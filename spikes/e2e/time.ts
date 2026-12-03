// IANA-zone scheduling helpers (spec §3, §6, §12.3). Pure functions; clock is injected.
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); fmtCache.set(tz, f); }
  return f;
}
/** Render an instant as local wall time 'YYYY-MM-DDTHH:mm' in tz. */
export function wall(utcMs: number, tz: string): string {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export type ZoneResolution = { status: 'OK' | 'AMBIGUOUS'; utcMs: number; candidates: number[] } | { status: 'NONEXISTENT'; utcMs: null; candidates: [] };

/** Local wall time in tz -> UTC. Detects DST gaps (NONEXISTENT) and overlaps (AMBIGUOUS, earliest chosen + flagged). */
export function zonedToUtc(local: string, tz: string): ZoneResolution {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) throw new Error('bad local time ' + local);
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const found = new Set<number>();
  for (let offMin = -14 * 60; offMin <= 14 * 60; offMin += 15) {
    const cand = naive - offMin * 60_000;
    if (wall(cand, tz) === local) found.add(cand);
  }
  const c = [...found].sort((a, b) => a - b);
  if (c.length === 0) return { status: 'NONEXISTENT', utcMs: null, candidates: [] };
  return { status: c.length > 1 ? 'AMBIGUOUS' : 'OK', utcMs: c[0], candidates: c };
}

export interface Slot { id: string; utcMs: number; mode: 'REMOTE_SCHEDULED' | 'LOCAL_QUEUED'; state: string }

/**
 * Local due-queue tick after restart/offline. Remote-scheduled items are never touched (they go live without us).
 * Past-grace local items become MISSED_SCHEDULE (owner policy), never auto-posted. At most maxPerTick due items run: no catch-up flood.
 */
export function tick(slots: Slot[], nowMs: number, { graceMs = 30 * 60_000, maxPerTick = 1, paused = false } = {}) {
  const run: string[] = [], missed: string[] = [], remoteWillGoLive: string[] = [];
  for (const s of slots) {
    if (s.mode === 'REMOTE_SCHEDULED' && s.state === 'REMOTE_SCHEDULED' && s.utcMs > nowMs) remoteWillGoLive.push(s.id);
    if (s.mode !== 'LOCAL_QUEUED' || s.state !== 'LOCAL_QUEUED' || s.utcMs > nowMs) continue;
    if (nowMs - s.utcMs > graceMs) { s.state = 'MISSED_SCHEDULE'; missed.push(s.id); continue; }
    if (paused) continue;
    if (run.length < maxPerTick) run.push(s.id);
  }
  return { run, missed, remoteWillGoLive };
}

/** Never schedule in the past: native publishAt must be strictly in the future with a safety margin. */
export function validPublishAt(utcMs: number, nowMs: number, marginMs = 15 * 60_000): boolean {
  return utcMs - nowMs >= marginMs;
}
