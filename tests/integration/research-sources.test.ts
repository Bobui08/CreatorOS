import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { sha256Hex } from '@wr/contracts';
import { FakeClock, importBundle, logicalDigest } from '@wr/core';
import { openDb } from '@wr/storage';
import { sourceMatrix } from '@wr/research';
import { FX_CHANNELS_CSV, FX_EVIDENCE_CSV, FX_PROFILE_A, FX_PROFILE_B, tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const A = 'work-rewired';

describe('A2-T04 source capability matrix fails closed; manual import works offline; no unexpected network', () => {
  it('A2-T04 matrix statuses, collect blocked while public read is off, zero transport calls during import/run/export', async () => {
    const off = sourceMatrix({ publicReadEnabled: false });
    const by = Object.fromEntries(off.map((s) => [s.sourceId, s]));
    expect(by.youtube!.status).toBe('PARTIAL');
    expect(by.youtube!.automated).toBe(false);
    expect(by.reddit!.automated).toBe(false);
    expect(by.github!.status).toBe('NOT_RUN');
    expect(by.hackernews!.status).toBe('NOT_RUN');
    expect(by['creator-tools']!.status).toBe('NOT_RUN');
    for (const s of off) expect(s.cost === 'FREE' || s.cost === 'FREE_WITH_LIMITS' || s.cost === 'UNKNOWN', s.sourceId).toBe(true);
    for (const s of off) expect(s.requiresCredential, s.sourceId).toBe(false);
    const on = sourceMatrix({ publicReadEnabled: true });
    expect(on.filter((s) => s.automated).map((s) => s.sourceId).sort()).toEqual(['github', 'hackernews']);

    const clock = new FakeClock('2026-12-02T12:00:00.000Z');
    const { svc } = newService({ clock });
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    let calls = 0;
    svc.research.transport = async () => {
      calls++;
      throw new Error('network must not be used');
    };
    svc.research.setProfile(owner, WS, A, { body: FX_PROFILE_A, dataClass: 'FIXTURE' });
    expect(svc.research.sources(owner, WS, A).find((s) => s.sourceId === 'github')!.status).toBe('NOT_RUN');
    for (const [schemaId, content] of [['wr.youtube-channels/1', FX_CHANNELS_CSV], ['wr.evidence/1', FX_EVIDENCE_CSV]] as const) {
      const p = svc.research.previewImport(owner, WS, A, { schemaId, sourceId: schemaId === 'wr.evidence/1' ? 'manual' : 'youtube', content, partialPolicy: 'VALID_ROWS_ONLY' });
      svc.research.commitImport(owner, WS, A, p.receipt.importId);
    }
    const col = svc.research.requestCollect(owner, WS, A, { github: ['ollama/ollama'], hnQueries: ['local llm'] }).job;
    for (const kind of ['OUTLIERS', 'TRENDS', 'SCORE', 'EXPORT'] as const) svc.research.requestRun(owner, WS, A, { kind });
    for (let i = 0; i < 20; i++) {
      const c = svc.research.claim('t', 60_000);
      if (!c) break;
      await svc.research.execute(c, 't');
    }
    const states = svc.research.jobs(owner, WS, A).map((j) => `${j.kind}:${j.state}`).sort();
    expect(states).toEqual(['COLLECT:BLOCKED', 'EXPORT:SUCCEEDED', 'IMPORT_COMMIT:SUCCEEDED', 'IMPORT_COMMIT:SUCCEEDED', 'OUTLIERS:SUCCEEDED', 'SCORE:SUCCEEDED', 'TRENDS:SUCCEEDED']);
    expect(svc.research.job(owner, WS, A, col.id).job.reason).toMatch(/PUBLIC_READ_DISABLED/);
    expect(calls, 'no network call while public read is off').toBe(0);
    // Missing evidence stays null (no demand evidence -> null component, never 0).
    expect(svc.research.status(owner, WS, A).counts.trendImports).toBe(0);
    svc.close();
  });
});

describe('A2-T02 backup/restore covers research tables and staged/exported research artifacts', () => {
  it('A2-T02 transfer bundle: research rows + _research files restored byte-identical; logical digest equal', async () => {
    const clock = new FakeClock('2026-12-02T12:00:00.000Z');
    const { svc, dataDir } = newService({ clock });
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    svc.research.setProfile(owner, WS, A, { body: FX_PROFILE_A, dataClass: 'FIXTURE' });
    svc.research.setProfile(owner, WS, 'bep-nha-fixture', { body: FX_PROFILE_B, dataClass: 'FIXTURE' });
    const p = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: FX_EVIDENCE_CSV, partialPolicy: 'VALID_ROWS_ONLY' });
    svc.research.commitImport(owner, WS, A, p.receipt.importId);
    svc.research.requestRun(owner, WS, A, { kind: 'EXPORT' });
    for (let i = 0; i < 5; i++) {
      const c = svc.research.claim('t', 60_000);
      if (!c) break;
      await svc.research.execute(c, 't');
    }
    const researchFiles = (root: string) => {
      const out: string[] = [];
      const walk = (d: string) => {
        if (!fs.existsSync(d)) return;
        for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : out.push(path.relative(root, path.join(d, e.name)).split(path.sep).join('/'));
      };
      walk(root);
      return out.filter((f) => f.includes('_research/')).sort();
    };
    const srcFiles = researchFiles(dataDir);
    expect(srcFiles.some((f) => f.includes('_research/imports/'))).toBe(true);
    expect(srcFiles.some((f) => f.includes('_research/exports/'))).toBe(true);
    // A2-F03: a RUNNING research job makes the source non-quiescent (its staged/export files may still be written).
    svc.research.requestRun(owner, WS, A, { kind: 'SCORE' });
    const inflight = svc.research.claim('t', 60_000)!;
    expect(inflight).not.toBeNull();
    svc.setPaused(owner, true);
    await expect(svc.exportWorkspace(owner, path.join(tmpDir('wr-rbundle-busy-'), 'bundle'), { deactivateSource: false })).rejects.toMatchObject({ code: 'TRANSFER_REJECTED' });
    await svc.research.execute(inflight, 't');
    const digest = logicalDigest(svc.db);
    const bundle = path.join(tmpDir('wr-rbundle-'), 'bundle');
    const r = await svc.exportWorkspace(owner, bundle, { deactivateSource: false });
    expect(r.manifest.artifacts.some((a) => a.file.includes('_research/'))).toBe(true);
    const target = path.join(tmpDir('wr-rtarget-'), 'data');
    const imported = importBundle(clock, owner, bundle, target);
    const db = openDb(imported.dbFile, { readOnly: true });
    try {
      expect(logicalDigest(db)).toBe(digest);
      expect(db.get<{ n: number }>('SELECT count(*) AS n FROM research_evidence')!.n).toBeGreaterThan(0);
    } finally {
      db.close();
    }
    const dstFiles = researchFiles(target);
    expect(dstFiles.length).toBe(srcFiles.length);
    for (const f of srcFiles) {
      const dst = dstFiles.find((x) => x.endsWith(f.slice(f.indexOf('_research/'))) && x.includes(f.split('/').slice(-4, -2).join('/')));
      expect(dst, f).toBeDefined();
      expect(sha256Hex(fs.readFileSync(path.join(target, dst!)))).toBe(sha256Hex(fs.readFileSync(path.join(dataDir, f))));
    }
    svc.close();
  });
});
