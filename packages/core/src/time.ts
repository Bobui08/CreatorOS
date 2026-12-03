// IANA-zone scheduling helpers (spec §3, §6, §12.3). Pure; the clock is injected by callers. Ported from A0 spike T-01/T-02.
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    fmtCache.set(tz, f);
  }
  return f;
}
/** Instant -> local wall time 'YYYY-MM-DDTHH:mm' in tz. */
export function wall(utcMs: number, tz: string): string {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export type ZoneResolution =
  | { status: 'OK' | 'AMBIGUOUS'; candidates: number[] }
  | { status: 'NONEXISTENT'; candidates: [] };

/** Local wall time -> candidate UTC instants. Gap => NONEXISTENT, overlap => AMBIGUOUS (both candidates returned). */
export function resolveLocal(local: string, tz: string): ZoneResolution {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) throw new Error('bad local time');
  const naive = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  const found = new Set<number>();
  for (let offMin = -14 * 60; offMin <= 14 * 60; offMin += 15) {
    const cand = naive - offMin * 60_000;
    if (wall(cand, tz) === local) found.add(cand);
  }
  const c = [...found].sort((a, b) => a - b);
  if (c.length === 0) return { status: 'NONEXISTENT', candidates: [] };
  return { status: c.length > 1 ? 'AMBIGUOUS' : 'OK', candidates: c };
}

export type SlotTime = { ok: true; utcMs: number; ambiguous: boolean; policy: 'earlier' | 'later' | null } | { ok: false; reason: 'NONEXISTENT_LOCAL_TIME' | 'AMBIGUOUS_NEEDS_POLICY' };

/** Resolve a plan slot: DST gap is rejected, overlap requires an explicit stored policy (A1 tightening of A0 "earliest"). */
export function slotToUtc(localDate: string, localTime: string, tz: string, policy?: 'earlier' | 'later'): SlotTime {
  const r = resolveLocal(`${localDate}T${localTime}`, tz);
  if (r.status === 'NONEXISTENT') return { ok: false, reason: 'NONEXISTENT_LOCAL_TIME' };
  if (r.status === 'AMBIGUOUS') {
    if (!policy) return { ok: false, reason: 'AMBIGUOUS_NEEDS_POLICY' };
    return { ok: true, utcMs: policy === 'earlier' ? r.candidates[0]! : r.candidates[r.candidates.length - 1]!, ambiguous: true, policy };
  }
  return { ok: true, utcMs: r.candidates[0]!, ambiguous: false, policy: null };
}

export function displayTimes(utcMs: number, zones: readonly string[]): Record<string, string> {
  const out: Record<string, string> = { UTC: new Date(utcMs).toISOString().slice(0, 16).replace('T', ' ') };
  for (const z of zones) out[z] = wall(utcMs, z).replace('T', ' ');
  return out;
}

export interface DueSlot {
  id: string;
  utcMs: number;
  mode: 'REMOTE_SCHEDULED' | 'LOCAL_QUEUED';
  state: string;
}
/**
 * Local due-queue tick after restart/offline. Remote-scheduled items are never touched (they go live without us).
 * Past-grace local items become MISSED_SCHEDULE (owner policy), never auto-posted. At most maxPerTick: no catch-up flood.
 */
export function tickDue(slots: readonly DueSlot[], nowMs: number, { graceMs = 30 * 60_000, maxPerTick = 1, paused = false } = {}) {
  const run: string[] = [];
  const missed: string[] = [];
  const remoteWillGoLive: string[] = [];
  for (const s of slots) {
    if (s.mode === 'REMOTE_SCHEDULED' && s.state === 'REMOTE_SCHEDULED' && s.utcMs > nowMs) remoteWillGoLive.push(s.id);
    if (s.mode !== 'LOCAL_QUEUED' || s.state !== 'LOCAL_QUEUED' || s.utcMs > nowMs) continue;
    if (nowMs - s.utcMs > graceMs) {
      missed.push(s.id);
      continue;
    }
    if (paused) continue;
    if (run.length < maxPerTick) run.push(s.id);
  }
  return { run, missed, remoteWillGoLive };
}

/** Native publishAt must be strictly in the future with a safety margin: never schedule in the past. */
export function validPublishAt(utcMs: number, nowMs: number, marginMs = 15 * 60_000): boolean {
  return utcMs - nowMs >= marginMs;
}
