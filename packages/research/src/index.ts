/**
 * WR-01.A2 Market Intelligence: pure, deterministic research algorithms and restricted adapters. Research and model
 * output are untrusted DATA: stored as inert text, never executed, never used as instructions, SQL or paths.
 * Persistence and authorization live in @wr/service (ResearchService) on the shared Db.
 */
export * from './csv.ts';
export * from './urls.ts';
export * from './text.ts';
export * from './importers.ts';
export * from './evidence.ts';
export * from './outliers.ts';
export * from './trends.ts';
export * from './scoring.ts';
export * from './fetch.ts';
export * from './sources.ts';

/** A1 stub kept for the MCP `research.propose` compatibility path; returns FIXTURE-labelled evidence only. */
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
export * from './youtube-api.ts';
