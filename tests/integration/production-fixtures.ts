/**
 * WR-01.A4 production FIXTURES (tests, stress, e2e). No real render, no network, no model.
 */
import type { CreativeBundle } from '@wr/contracts';
import type { Principal } from '@wr/core';
import type { AppService } from '@wr/service';
import { WORK_REWIRED } from '@wr/testing';

export const PILOT = 'a4-pilot';
export const WS_ID = 'ws-main';

export function fxBundle(over: Partial<CreativeBundle> = {}): CreativeBundle {
  const beats = [0, 9, 18, 27].map((t, i) => ({
    id: `b${i + 1}`, startSec: t, endSec: t + 9, purpose: i === 0 ? 'hook' : i === 3 ? 'cta' : 'explain', visual: `FIXTURE visual ${i + 1}`, motion: 'slow push', transition: 'cut',
    narration: `FIXTURE narration ${i + 1}`, caption: `Caption ${i + 1}`, assets: i === 0 ? ['music-1'] : ['voice-1'], sfx: [],
  }));
  return {
    schemaVersion: 'wr.creative-bundle/1', title: 'FIXTURE: local AI on an old laptop', hook: { text: 'Your old laptop can run AI.', startSec: 0, endSec: 3 },
    audienceHypothesis: 'FIXTURE: budget-conscious creators', claims: [{ id: 'c1', text: 'A 3B model runs on 8 GB RAM (FIXTURE).', sourceIds: ['ev-fixture-1'], kind: 'ESSENTIAL' }],
    claimsDemonstration: false, voice: { speaker: 'am_michael', lines: beats.map((b) => ({ beatId: b.id, text: b.narration })) }, beats, music: { style: 'calm', gain: 0.3 },
    safeZones: { topPx: 220, bottomPx: 420, sidePx: 60 }, cta: 'Follow for the next test', disclosures: ['FIXTURE'],
    assets: [{ id: 'music-1', kind: 'MUSIC', description: 'synth music (LumReels generated)', receiptId: 'rc-music' }, { id: 'voice-1', kind: 'VOICE', description: 'Kokoro voice', receiptId: 'rc-voice' }],
    ...over,
  };
}

export function fxReceipt(id: string, kind: 'MUSIC' | 'VOICE' | 'DEMO_CAPTURE' | 'CODE_ENGINE', status: 'CLEARED' | 'UNKNOWN' | 'RESTRICTED' = 'CLEARED') {
  return { receiptId: id, kind, source: 'FIXTURE source', license: 'FIXTURE-LICENSE', licenseUrl: null, attribution: '', restrictions: '', fileSha256: null, verifiedBy: 'GENERATED_ORIGINAL' as const, status };
}

export function fxPilotRequest(requestId: string, over: Record<string, unknown> = {}) {
  return {
    schemaVersion: 'wr.production-request/1', requestId, channelId: PILOT, mode: 'ISOLATED_PILOT',
    pilotAuth: { grantedBy: 'DEV_TASK_A4', scope: 'production-only, no publish', note: 'FIXTURE pilot' }, contentKey: `pilot:${requestId}`, claimIds: ['c1'], language: 'en-US',
    format: { aspect: '9:16', width: 1080, height: 1920, fps: 30, targetSec: [30, 60] }, brandStyle: 'dark, lime accent', receipts: { rights: ['rc-music', 'rc-voice'] },
    budget: { maxModelCalls: 0, maxRenderMin: 5, maxDiskMB: 50 }, enginePin: { name: 'fake', head: 'fixture', version: '0.0.0-fixture' },
    creative: { source: 'FIXTURE', bundle: fxBundle() }, quality: 'draft', ...over,
  };
}

export function fxPlannerRequest(requestId: string, ch: string, planRef: { planId: string; version: number; slotId: string; authorizationId: string }, over: Record<string, unknown> = {}) {
  return { ...fxPilotRequest(requestId), channelId: ch, mode: 'PLANNER', pilotAuth: undefined, planRef, contentKey: `${ch}:${planRef.slotId}`, ...over };
}

/** Pilot channel (no accounts), flagged as isolated pilot, with CLEARED music/voice receipts. */
export function seedPilot(svc: AppService, owner: Principal, ch = PILOT) {
  svc.createChannel(owner, WS_ID, { ...WORK_REWIRED.channel, id: ch, name: `A4 pilot ${ch}`, handle: null }, WORK_REWIRED.brand, []);
  svc.production.setPilotChannel(owner, WS_ID, ch, true);
  svc.production.addAssetReceipt(owner, WS_ID, ch, fxReceipt('rc-music', 'MUSIC'));
  svc.production.addAssetReceipt(owner, WS_ID, ch, fxReceipt('rc-voice', 'VOICE'));
}

/** Drive production jobs deterministically: claim/execute until idle (fake clock advanced for backoffs). */
export async function drainProduction(svc: AppService, clock: { advance(ms: number): void }, o: { worker?: string; maxSteps?: number } = {}) {
  const worker = o.worker ?? 'pw';
  const log: string[] = [];
  let idle = 0;
  for (let i = 0; i < (o.maxSteps ?? 100); i++) {
    const c = svc.production.claim(worker, 60_000);
    if (!c) {
      if (++idle > 3) break;
      clock.advance(5_000);
      continue;
    }
    idle = 0;
    const r = await svc.production.execute(c, worker);
    log.push(`${String(c.payload.stage)}#${c.fence}:${r}`);
  }
  return log;
}
