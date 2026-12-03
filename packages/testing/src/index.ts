import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BrandProfile, ChannelInput } from '@wr/contracts';

/** Pilot channel profile (spec §1). Account IDs are UNVERIFIED placeholders; no real binding exists. */
export const WORK_REWIRED: { channel: ChannelInput; brand: BrandProfile } = {
  channel: {
    id: 'work-rewired',
    name: 'Work Rewired',
    handle: '@WorkRewiredMedia',
    locale: 'en-US',
    targetGeo: 'US',
    targetAge: '25-44 (intent, not guaranteed)',
    niche: 'AI Tools & Automation for creators/productivity',
    timezone: 'America/New_York',
    displayZones: ['Asia/Ho_Chi_Minh', 'UTC'],
  },
  brand: {
    voice: 'Practical, evidence-first, no hype; real experiments only',
    palette: ['#0B0D10', '#C6FF3D', '#F2F2F2'],
    pillars: ['free-local-ai', 'workflow-automation', 'tool-comparisons', 'real-experiments'],
    rightsPolicy: 'Own footage/screens only; licensed assets with recorded provenance',
    disclosurePolicy: 'Always disclose AI assistance and affiliate links',
    bannedClaims: ['guaranteed income', 'fake results'],
  },
};

/** Fictitious second channel with a different niche, locale, brand and timezone (isolation fixture). */
export const FIXTURE_CHANNEL_B: { channel: ChannelInput; brand: BrandProfile } = {
  channel: {
    id: 'bep-nha-fixture',
    name: 'Bep Nha (FIXTURE)',
    handle: null,
    locale: 'vi-VN',
    targetGeo: 'VN',
    targetAge: null,
    niche: 'Home cooking (fictitious test channel)',
    timezone: 'Asia/Ho_Chi_Minh',
    displayZones: ['UTC'],
  },
  brand: {
    voice: 'Warm, homely (FIXTURE)',
    palette: ['#FFF7E6', '#D9480F'],
    pillars: ['quick-meals'],
    rightsPolicy: 'FIXTURE',
    disclosurePolicy: 'FIXTURE',
    bannedClaims: [],
  },
};

export function tmpDir(prefix = 'wr-test-'): string {
  const base = path.join(os.tmpdir(), 'wr-studio-tests');
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, prefix));
}
export function rmDir(d: string): void {
  try {
    fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    /* a killed child may still hold a handle on Windows */
  }
}
export * from './research-fixtures.ts';
