/**
 * STUB (A2). Research interfaces only. A1 never fetches, scrapes or calls any source. Research and model responses are
 * untrusted DATA: they are stored as inert text and never executed or used as instructions/SQL/paths.
 */
export interface SourceEvidence {
  url: string;
  retrievedAt: string | null;
  publishedAt: string | null;
  region: string | null;
  excerpt: string;
  gaps: string[];
  label: 'FIXTURE' | 'LIVE';
}
export interface ResearchProvider {
  readonly status: 'STUB';
  propose(topic: string): Promise<SourceEvidence[]>;
}
export const fixtureResearch: ResearchProvider = {
  status: 'STUB',
  async propose(topic: string) {
    return [{ url: 'fixture://evidence/1', retrievedAt: null, publishedAt: null, region: 'US', excerpt: `FIXTURE evidence for "${topic.slice(0, 120)}" (no real research in A1)`, gaps: ['no live source (A2)'], label: 'FIXTURE' }];
  },
};
/** Neutralize untrusted text for display/storage: strip control chars, cap length. It is never interpreted. */
export function inertText(s: string, max = 2000): string {
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);
}
