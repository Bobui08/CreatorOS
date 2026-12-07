/**
 * WR-01.A5 CP-F: the creative bundle produced by the REAL Claude Code CLI call (canary 2, 2026-12-04, digest 1db28dce…,
 * outcome OK, 1 call) fed through the existing production pipeline. FakeEngine only: no model call, no network, no real
 * render, no publish. What this proves: the live agent output passes the contract, keeps provenance to the input facts,
 * and is accepted by every stage up to REVIEW_READY with a FIXTURE master. It does NOT prove a live render.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CreativeBundleSchema, bundleTotalSec, type CreativeBundle } from '@wr/contracts';
import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { FakeEngine } from '@wr/production';
import { tmpDir } from '@wr/testing';
import { PILOT, WS_ID, drainProduction, fxPilotRequest, seedPilot } from './production-fixtures.ts';

const root = path.resolve(import.meta.dirname, '../..');
const ev = path.join(root, 'docs/wr-01/a5-r1/cp-f/evidence');
const live = JSON.parse(fs.readFileSync(path.join(ev, 'canary2_bundle.json'), 'utf8')) as CreativeBundle;
const receipt = JSON.parse(fs.readFileSync(path.join(ev, 'canary2_receipt.json'), 'utf8'));
const v2 = path.join(root, 'tests/production/pilot/clipboard-history-v2');
const facts = JSON.parse(fs.readFileSync(path.join(v2, 'creative-bundle.json'), 'utf8'));
const prov = JSON.parse(fs.readFileSync(path.join(v2, 'provenance.json'), 'utf8'));

describe('CP-F live Claude canary 2 bundle', () => {
  it('receipt: one real subscription call, OK, valid bundle, digest bound to the input', () => {
    expect(receipt).toMatchObject({ outcome: 'OK', calls: 1, bundleValid: true });
    expect(receipt.receipt).toMatchObject({
      provider: 'claude-code-cli', cliVersion: '2.1.333', model: 'claude-sonnet-5-5', digest: '1db28dced5ddd7ff5fab85c35c4458e626ecc4b4ca4f63fba21351a07d3c769c',
      inputSha256: '952e172780defb1e5827add4cfc8cb2dc874759e82cd8f69994e095b6ebc11fa', exitCode: 0, timedOut: false, cliSubtype: 'success',
      auth: { authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'team' },
    });
    expect(receipt.receipt.usage.cacheCreationTokens).toBeLessThan(10_000); // A4 manual run: 213,291 (default preamble)
  });

  it('contract + provenance: schema-valid; every claim is an input fact verbatim with the same sources; only allowed assets; no demo claim', () => {
    expect(CreativeBundleSchema.safeParse(live).success).toBe(true);
    const byId = new Map(facts.claims.map((c: { id: string }) => [c.id, c]));
    for (const c of live.claims) {
      const f = byId.get(c.id) as { text: string; sourceIds: string[] } | undefined;
      expect(f, c.id).toBeDefined();
      expect(c.text).toBe(f!.text);
      expect(c.sourceIds).toEqual(f!.sourceIds);
    }
    const srcIds = new Set(prov.sources.map((s: { id: string }) => s.id));
    for (const c of live.claims) for (const s of c.sourceIds) expect(srcIds.has(s)).toBe(true);
    const allowed = new Map(facts.assets.map((a: { id: string; kind: string; receiptId: string | null }) => [a.id, a]));
    for (const a of live.assets) expect(allowed.get(a.id)).toMatchObject({ kind: a.kind, receiptId: a.receiptId });
    expect(live.claimsDemonstration).toBe(false);
    expect(live.hook.startSec).toBe(0);
    expect(live.hook.endSec).toBeLessThanOrEqual(3);
  });

  it('runtime pipeline (FakeEngine): the live bundle is accepted by all 9 stages; FIXTURE master; no publish; release waits for a human', async () => {
    const clock = new FakeClock('2026-12-07T12:00:00.000Z');
    // the fake master has the bundle's own length (a real render would); TECH_QA checks duration against the bundle
    const engine = new FakeEngine({ durationSec: bundleTotalSec(live) });
    const svc = new AppService({ dataDir: tmpDir('wr-cpf-'), clock, withOwnerAuthority: true, productionEngine: async () => engine, creativeAgents: [] });
    const owner = svc.ownerPrincipal();
    seedPilot(svc, owner);
    const rids = [...new Set(live.assets.map((a) => a.receiptId).filter((x): x is string => !!x))];
    for (const id of rids) {
      const kind = live.assets.find((a) => a.receiptId === id)!.kind;
      svc.production.addAssetReceipt(owner, WS_ID, PILOT, { receiptId: id, kind, source: 'FIXTURE receipt for the CP-F pipeline check', license: 'FIXTURE-LICENSE', licenseUrl: null, attribution: '', restrictions: '', fileSha256: null, verifiedBy: 'GENERATED_ORIGINAL', status: 'CLEARED' });
    }
    svc.production.createRequest(owner, WS_ID, PILOT, fxPilotRequest('cpf1', { claimIds: live.claims.map((c) => c.id), receipts: { rights: rids }, creative: { source: 'DEV_AGENT_AUTHORED', bundle: live } }));
    const st = svc.production.start(owner, WS_ID, PILOT, 'cpf1');
    expect(st.started).toBe(true);
    await drainProduction(svc, clock);
    const s = svc.production.status(owner, WS_ID, PILOT, 'cpf1');
    expect(s.stages.map((x) => `${x.stage}:${x.job?.state ?? '-'}`)).toEqual(['PREPARE', 'SCRIPT', 'STORYBOARD', 'ASSETS', 'VALIDATE', 'RENDER', 'TECH_QA', 'CONTENT_QA', 'REVIEW_READY'].map((x) => `${x}:SUCCEEDED`));
    expect(s.master).toMatchObject({ kind: 'render', label: 'FIXTURE' });
    expect(s.release.state).toBe('HUMAN_PLAYBACK_PENDING');
    expect(svc.db.get<{ n: number }>('SELECT count(*) AS n FROM runs WHERE include_publish = 1')!.n).toBe(0);
    // the SCRIPT stage stored exactly the live bundle
    const scriptRow = svc.db.get<{ detail_json: string }>("SELECT detail_json FROM production_stage_receipts WHERE request_id = 'cpf1' AND stage = 'SCRIPT' AND accepted = 1");
    expect(JSON.parse(scriptRow!.detail_json)).toMatchObject({ source: 'DEV_AGENT_AUTHORED', beats: live.beats.length, claimsDemonstration: false });
    expect(bundleTotalSec(live)).toBe(50);
    svc.close?.();
  });
});
