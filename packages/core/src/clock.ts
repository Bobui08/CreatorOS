import { randomBytes } from 'node:crypto';

export interface Clock {
  nowMs(): number;
  nowIso(): string;
}
export const systemClock: Clock = {
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
};
/** Deterministic test clock. */
export class FakeClock implements Clock {
  private t: number;
  constructor(startIso = '2026-12-07T12:00:00.000Z') {
    this.t = Date.parse(startIso);
  }
  nowMs() {
    return this.t;
  }
  nowIso() {
    return new Date(this.t).toISOString();
  }
  advance(ms: number) {
    this.t += ms;
  }
  set(iso: string) {
    this.t = Date.parse(iso);
  }
}

/** Lower-case, ID_RE-compatible random id with a readable prefix. */
export function newId(prefix: string): string {
  return `${prefix}-${randomBytes(9).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
}
export function correlationId(): string {
  return randomBytes(8).toString('hex');
}
export const isoFromMs = (ms: number) => new Date(ms).toISOString();
