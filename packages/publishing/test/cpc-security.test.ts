// WR-01.A5.R1.CP-C targeted security tests (C03, C06, C08-C14, C21-C25). Native DPAPI under the CURRENT (agent) user;
// cross-user isolation is a separate native probe run as wr-publisher (owner-run). FIXTURE transport only, no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { canonicalJson, digest, sha256Hex, type MetadataManifest } from '@wr/contracts';
import { AtomicSealedFs, DpapiCodec, initPublisherKey, renameRetry, KEY_FILE_V2, loadPublisherAuthority, OwnerAuthority, publisherKeyState, rotatePublisherKey, SealedFileKeychain } from '@wr/core';
import {
  aceGrantsWrite, approveRelease, BA, canaryBindingProblems, consumeReleaseApproval, dispatchA5, envProblems, FixtureRemote, FixtureTransport, fixtureViaLiveExecutor, getHumanPlayback, getIntent, hardProblems, humanPlaybackDigest, humanPlaybackProblems,
  listSendJournal, n8Problems, parseSddl, parseWhoami, prepareCanaryBinding, receiptProblems, recordHumanPlayback, releaseApprovalProblems, revokeCanaryBinding, runA5PublishJob, sealCanaryBinding, startupProblems,
  SyncLiveTransport, upsertIntent, YouTubeAdapter, type StartupInput, type StartupProbes,
} from '../src/index.ts';
import { a5Harness, CONTENT, SLOT, YT_CHANNEL, type A5H } from './a5-harness.ts';

const REPO = path.resolve(__dirname, '../../..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wr-cpc-'));
const dirs: string[] = [];
const mk = () => {
  const d = tmp();
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const NOW = '2026-12-06T10:00:00.000Z';
const vaultCodec = () => new DpapiCodec('vault/1');
const keyCodec = () => new DpapiCodec('owner-key/2');

// ---------- C06: DPAPI codec and sealed vault (native, current user) ----------
describe('C06 atomic replace under a transient Windows lock (native)', () => {
  it('renameRetry waits out a short exclusive lock on the target and fails closed when it lasts', async () => {
    const d = mk();
    const target = path.join(d, 'state.json');
    fs.writeFileSync(target, 'old');
    const ps = path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const script = `$f=[IO.File]::Open('${target}','Open','Read','None'); [Console]::Out.WriteLine('locked'); [Console]::Out.Flush(); Start-Sleep -Milliseconds 500; $f.Close()`;
    const child = spawn(ps, ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise<void>((res) => child.stdout!.on('data', (b: Buffer) => b.toString().includes('locked') && res()));
    fs.writeFileSync(path.join(d, 'a.tmp'), 'new-a');
    expect(() => renameRetry(path.join(d, 'a.tmp'), target, 1)).toThrow(/EPERM|EBUSY|EACCES/);
    renameRetry(path.join(d, 'a.tmp'), target);
    expect(fs.readFileSync(target, 'utf8')).toBe('new-a');
    await new Promise((res) => child.on('exit', res));
  }, 20_000);
});
describe('C06 DPAPI vault (native)', () => {
  it('round-trips, binds the purpose, detects tampering and never leaks the secret in errors', () => {
    const SECRET = 'DUMMY-REFRESH-not-a-real-token-77aa';
    const dir = mk();
    const kc = new SealedFileKeychain(path.join(dir, 'vault'), vaultCodec(), new AtomicSealedFs());
    const ref = 'wr/ws-main/work-rewired/youtube/wr-yt';
    kc.set(ref, SECRET);
    expect(kc.kind).toBe('os');
    expect(kc.get(ref)).toBe(SECRET);
    const [file] = fs.readdirSync(path.join(dir, 'vault'));
    const blob = fs.readFileSync(path.join(dir, 'vault', file!));
    expect(blob.includes(Buffer.from(SECRET))).toBe(false);
    expect(JSON.stringify(kc)).not.toContain(SECRET);
    // update is atomic (no temp files left) and delete is idempotent
    kc.set(ref, SECRET + '-v2');
    expect(kc.get(ref)).toBe(SECRET + '-v2');
    expect(fs.readdirSync(path.join(dir, 'vault')).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    // tampered ciphertext fails closed, message carries no secret
    const t = Buffer.from(fs.readFileSync(path.join(dir, 'vault', file!)));
    t[t.length - 3]! ^= 0x5a;
    fs.writeFileSync(path.join(dir, 'vault', file!), t);
    let msg = '';
    try {
      kc.get(ref);
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toBe('DPAPI_UNPROTECT_FAILED');
    // a blob for another purpose does not open (a vault blob cannot be replayed as the owner key)
    const other = vaultCodec().protect(Buffer.from('x'));
    expect(() => keyCodec().unprotect(other)).toThrow('DPAPI_UNPROTECT_FAILED');
    kc.delete(ref);
    kc.delete(ref);
    expect(kc.get(ref)).toBeNull();
  });
  it('refuses a vault directory that is a junction', () => {
    const dir = mk();
    fs.mkdirSync(path.join(dir, 'real'));
    fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'vault'), 'junction');
    expect(() => new SealedFileKeychain(path.join(dir, 'vault'), vaultCodec(), new AtomicSealedFs())).toThrow(/link/);
  });
});

// ---------- C09 / C10: trusted key ----------
describe('C09/C10 trusted publisher key', () => {
  it('initializes once, retires the TEST_ONLY key, rotates only with the exact key id, fails closed', () => {
    const d = mk();
    fs.writeFileSync(path.join(d, 'owner.key'), 'ab'.repeat(32)); // the CP-A dummy
    const legacy = OwnerAuthority.loadOrCreate(d);
    const dummySeal = legacy.seal({ x: 1 });
    expect(() => loadPublisherAuthority(d, keyCodec())).toThrow(/TRUSTED_KEY_NOT_INITIALIZED/);
    expect(publisherKeyState(d)).toMatchObject({ state: 'ABSENT', legacyTestOnlyKeyPresent: true });
    const init = initPublisherKey(d, keyCodec(), NOW);
    expect(init.retiredLegacy).toBe(true);
    expect(fs.existsSync(path.join(d, 'owner.key'))).toBe(false);
    expect(() => initPublisherKey(d, keyCodec(), NOW)).toThrow(/already initialized/);
    const a = loadPublisherAuthority(d, keyCodec());
    expect(a.keyId).toBe(init.keyId);
    expect(a.verify({ x: 1 }, dummySeal)).toBe(false); // dummy approvals no longer verify
    const file = fs.readFileSync(path.join(d, KEY_FILE_V2), 'utf8');
    expect(file).not.toMatch(/[a-f0-9]{64}/); // only the sealed key, no hex key material
    const events = fs.readFileSync(path.join(d, 'key-events.jsonl'), 'utf8');
    expect(events).toContain('KEY_INITIALIZED');
    expect(() => rotatePublisherKey(d, keyCodec(), NOW, 'pk-0000000000000000')).toThrow(/confirmation/);
    const before = a.seal({ y: 2 });
    const rot = rotatePublisherKey(d, keyCodec(), NOW, init.keyId);
    const b = loadPublisherAuthority(d, keyCodec());
    expect(b.keyId).toBe(rot.keyId);
    expect(b.verify({ y: 2 }, before)).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(d, KEY_FILE_V2), 'utf8')).revokedKeyIds).toEqual([init.keyId]);
    // a copied key file sealed for the vault purpose / tampered does not load
    const f = JSON.parse(fs.readFileSync(path.join(d, KEY_FILE_V2), 'utf8'));
    f.sealedKeyB64 = vaultCodec().protect(Buffer.alloc(32, 7)).toString('base64');
    fs.writeFileSync(path.join(d, KEY_FILE_V2), JSON.stringify(f));
    expect(() => loadPublisherAuthority(d, keyCodec())).toThrow();
  });
  it('refuses a non-DPAPI codec and a key file that is a link', () => {
    const d = mk();
    const fake = { kind: 'test-sentinel' as const, protect: (b: Buffer) => b, unprotect: (b: Buffer) => b };
    expect(() => initPublisherKey(d, fake, NOW)).toThrow(/DPAPI/);
    const real = path.join(mk(), 'k.json');
    fs.writeFileSync(real, '{}');
    fs.symlinkSync(real, path.join(d, KEY_FILE_V2));
    expect(publisherKeyState(d).state).toBe('INVALID');
  });
});

// ---------- C11-C14: trusted CP-B binding ----------
const RIGHTS_DOC = { assets: [{ id: 'gsap', status: 'CLEARED' }], schema: 'fixture-rights/1' };
function receiptFor(sha: string, bytes: number, over: (r: Record<string, any>) => void = () => {}) {
  const r: Record<string, any> = {
    schema: 'wr.cp-b.owner-playback-receipt/1', approvalId: 'wr01-a5r1-cpb-430e23316039e3b0', artifact: { artifactSha256: sha, sizeBytes: bytes }, assetRightsDigest: digest(RIGHTS_DOC),
    technicalQa: 'PASS', contentQa: 'PASS', humanPlayback: 'PASS', rights: { status: 'CLEARED' }, disclosure: { containsSyntheticMedia: false, selfDeclaredMadeForKids: false, hasPaidProductPlacement: false, privacyStatus: 'private', publishAt: null },
    scope: 'YOUTUBE_PRIVATE_CANARY_ONLY', binding: 'PENDING_TRUSTED_BINDING', revocation: 'ACTIVE', ownerDecision: { verdict: 'APPROVE' },
  };
  over(r);
  return r;
}
function canaryManifest(h: A5H): MetadataManifest {
  const yt = { ...h.manifest.destinations[0]!.meta, containsSyntheticMedia: false, selfDeclaredMadeForKids: false, privacyStatus: 'private', publishAtUtc: null } as MetadataManifest['destinations'][0]['meta'];
  return { ...h.manifest, disclosure: { syntheticMedia: false, affiliate: false, paidPromotion: false }, destinations: [{ meta: yt, metaDigest: digest(yt) }] };
}

describe('C11-C14 trusted CP-B binding', () => {
  let h: A5H;
  let trusted: OwnerAuthority;
  let keyDir: string;
  beforeAll(() => {
    keyDir = tmp();
    initPublisherKey(keyDir, keyCodec(), NOW);
    trusted = loadPublisherAuthority(keyDir, keyCodec());
  });
  afterEach(() => h?.cleanup());
  const facts = (r = RIGHTS_DOC) => ({ spoolMaster: { sha256: h.master.sha256, bytes: h.master.bytes }, assetRights: r, expectedApprovalId: 'wr01-a5r1-cpb-430e23316039e3b0', expectedArtifactSha256: h.master.sha256, expectedAssetRightsDigest: digest(RIGHTS_DOC) });

  it('C12/C13: refuses every tampered subject before anything is shown or sealed', () => {
    h = a5Harness();
    const sha = h.master.sha256;
    const cases: Array<[string, (r: Record<string, any>) => void, string]> = [
      ['artifact sha', (r) => (r.artifact.artifactSha256 = 'e'.repeat(64)), 'ARTIFACT_NOT_EXPECTED'],
      ['artifact bytes', (r) => (r.artifact.sizeBytes += 1), 'ARTIFACT_NOT_IN_SPOOL'],
      ['rights digest', (r) => (r.assetRightsDigest = 'f'.repeat(64)), 'RIGHTS_DIGEST_MISMATCH'],
      ['disclosure', (r) => (r.disclosure.containsSyntheticMedia = true), 'DISCLOSURE_containsSyntheticMedia'],
      ['made for kids', (r) => (r.disclosure.selfDeclaredMadeForKids = true), 'DISCLOSURE_selfDeclaredMadeForKids'],
      ['scope expansion', (r) => (r.scope = 'YOUTUBE_PUBLIC'), 'SCOPE_NOT_CANARY'],
      ['schedule', (r) => (r.disclosure.publishAt = '2026-12-31T00:00:00Z'), 'DISCLOSURE_NOT_PRIVATE_UNSCHEDULED'],
      ['fake approval id', (r) => (r.approvalId = 'wr01-a5r1-cpb-0000000000000000'), 'APPROVAL_ID_NOT_EXPECTED'],
      ['malformed id', (r) => (r.approvalId = '../../x'), 'APPROVAL_ID_INVALID'],
      ['revoked receipt', (r) => (r.revocation = 'REVOKED'), 'REVOKED'],
      ['rights not cleared', (r) => (r.rights.status = 'CLEARED_PENDING'), 'RIGHTS_NOT_CLEARED'],
    ];
    for (const [name, mut, code] of cases) {
      expect(() => prepareCanaryBinding(h.s, receiptFor(sha, h.master.bytes, mut), facts()), name).toThrow(code);
    }
    expect(() => prepareCanaryBinding(h.s, receiptFor(sha, h.master.bytes), facts({ ...RIGHTS_DOC, schema: 'changed' }))).toThrow('RIGHTS_DIGEST_MISMATCH');
    expect(receiptProblems({})).toContain('RECEIPT_SCHEMA');
    // the owner-typed rights digest must match: a self-consistent agent-made rights document is refused (review P2-3)
    const other = { ...RIGHTS_DOC, schema: 'agent-made' };
    expect(() => prepareCanaryBinding(h.s, receiptFor(sha, h.master.bytes, (r) => (r.assetRightsDigest = digest(other))), facts(other))).toThrow('RIGHTS_DIGEST_NOT_EXPECTED');
  });

  it('C11: seals only with the trusted key and the exact owner phrase; forged/legacy/expired/revoked never pass', () => {
    h = a5Harness();
    const owner = trusted.mintOwner('cpc-owner');
    const prep = prepareCanaryBinding(h.s, receiptFor(h.master.sha256, h.master.bytes), facts());
    expect(prep.subject.authorizesUpload).toBe(false);
    expect(prep.phrase).toMatch(/^BIND wr01-a5r1-cpb-430e23316039e3b0 [a-f0-9]{16} [a-f0-9]{16} [a-f0-9]{8}$/);
    // the unsigned receipt alone: nothing bound
    const f = { approvalId: prep.subject.approvalId, masterSha256: h.master.sha256, masterBytes: h.master.bytes, rightsDigest: digest(RIGHTS_DOC), rightsStatus: 'CLEARED', manifest: canaryManifest(h) };
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, f)).toEqual(['CANARY_BINDING_MISSING']);
    // dummy (legacy) key and a wrong phrase are refused
    expect(() => sealCanaryBinding(h.db, h.clock, h.authority, h.owner, h.s, prep, prep.phrase)).toThrow('TRUSTED_KEY_REQUIRED');
    expect(() => sealCanaryBinding(h.db, h.clock, trusted, owner, h.s, prep, prep.phrase.replace(/.$/, 'x'))).toThrow('OWNER_CONFIRMATION_MISMATCH');
    expect(() => sealCanaryBinding(h.db, h.clock, trusted, h.owner, h.s, prep, prep.phrase)).toThrow(/trusted key/); // owner session of the dummy-key authority
    // an attacker with raw DB write access (not the agent: data\ is publisher-only) bypasses the append-only triggers
    h.db.run('DROP TRIGGER receipts_no_update');
    h.db.run('DROP TRIGGER receipts_no_delete');
    // forged row (no key) inserted straight into SQLite
    const forged = { ...prep.subject, boundAt: NOW, validUntil: '2099-01-01T00:00:00.000Z', keyId: trusted.keyId, seal: 'a'.repeat(64) };
    h.db.run("INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)", [h.s.ws, h.s.ch, 'cb-forged', `canarybind:${h.s.ws}:${h.s.ch}:${prep.subject.approvalId}:${trusted.keyId}`, 'CANARY_BINDING', JSON.stringify(forged), NOW]);
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, f)).toContain('CANARY_BINDING_SEAL_INVALID');
    h.db.run("DELETE FROM receipts WHERE id = 'cb-forged'");
    const b = sealCanaryBinding(h.db, h.clock, trusted, owner, h.s, prep, ` ${prep.phrase} `);
    expect(b.keyId).toBe(trusted.keyId);
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, f)).toEqual([]);
    expect(() => sealCanaryBinding(h.db, h.clock, trusted, owner, h.s, prep, prep.phrase)).toThrow('BINDING_ALREADY_EXISTS');
    // legacy authority, changed artifact/rights/disclosure/scope at dispatch time
    expect(canaryBindingProblems(h.db, h.authority, h.clock, h.s, f)).toContain('CANARY_BINDING_SEAL_INVALID');
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, { ...f, masterSha256: 'e'.repeat(64) })).toContain('CANARY_ARTIFACT_CHANGED');
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, { ...f, rightsDigest: 'e'.repeat(64) })).toContain('CANARY_RIGHTS_CHANGED');
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, { ...f, rightsStatus: 'REVOKED' })).toContain('CANARY_RIGHTS_NOT_CLEARED');
    const pub = canaryManifest(h);
    (pub.destinations[0]!.meta as { privacyStatus: string }).privacyStatus = 'public';
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, { ...f, manifest: pub })).toContain('CANARY_NOT_PRIVATE_UNSCHEDULED');
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, { ...f, manifest: { ...f.manifest, disclosure: { ...f.manifest.disclosure, paidPromotion: true } } })).toContain('CANARY_PAID_PLACEMENT_CHANGED');
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, { ...f, manifest: h.manifest })).toEqual(expect.arrayContaining(['CANARY_SCOPE_EXPANDED', 'CANARY_METADATA_DISCLOSURE_CHANGED']));
    // tampering the stored binding body breaks the seal
    h.db.run("UPDATE receipts SET body_json = replace(body_json, 'YOUTUBE_PRIVATE_CANARY_ONLY', 'YOUTUBE_PUBLIC') WHERE kind = 'CANARY_BINDING'");
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, f)).toEqual(expect.arrayContaining(['CANARY_BINDING_SEAL_INVALID', 'CANARY_SCOPE_CHANGED']));
    h.db.run("UPDATE receipts SET body_json = replace(body_json, 'YOUTUBE_PUBLIC', 'YOUTUBE_PRIVATE_CANARY_ONLY') WHERE kind = 'CANARY_BINDING'");
    // expiry and revocation (C14)
    h.clock.advance(15 * 86_400_000);
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, f)).toContain('CANARY_BINDING_EXPIRED');
    revokeCanaryBinding(h.db, h.clock, owner, h.s, prep.subject.approvalId, 'owner revoked');
    expect(canaryBindingProblems(h.db, trusted, h.clock, h.s, f)).toContain('CANARY_BINDING_REVOKED');
  });

  it('C09/C11: after an approved key rotation the old binding no longer counts and the approval can be bound again (review P2-7)', () => {
    h = a5Harness();
    const d = tmp();
    const k1 = initPublisherKey(d, keyCodec(), NOW);
    const a1 = loadPublisherAuthority(d, keyCodec());
    const f = { approvalId: 'wr01-a5r1-cpb-430e23316039e3b0', masterSha256: h.master.sha256, masterBytes: h.master.bytes, rightsDigest: digest(RIGHTS_DOC), rightsStatus: 'CLEARED', manifest: canaryManifest(h) };
    const p1 = prepareCanaryBinding(h.s, receiptFor(h.master.sha256, h.master.bytes), facts());
    sealCanaryBinding(h.db, h.clock, a1, a1.mintOwner('o1'), h.s, p1, p1.phrase);
    expect(canaryBindingProblems(h.db, a1, h.clock, h.s, f)).toEqual([]);
    rotatePublisherKey(d, keyCodec(), NOW, k1.keyId);
    const a2 = loadPublisherAuthority(d, keyCodec());
    expect(canaryBindingProblems(h.db, a2, h.clock, h.s, f)).toEqual(['CANARY_BINDING_MISSING']);
    const p2 = prepareCanaryBinding(h.s, receiptFor(h.master.sha256, h.master.bytes), facts());
    expect(sealCanaryBinding(h.db, h.clock, a2, a2.mintOwner('o2'), h.s, p2, p2.phrase).keyId).toBe(a2.keyId);
    expect(canaryBindingProblems(h.db, a2, h.clock, h.s, f)).toEqual([]);
    // the playback record is per key id too (re-review P2-a): a record under the old key never blocks the new one
    const o1 = a1.mintOwner('p1');
    recordHumanPlayback(h.db, h.clock, a1, o1, h.s, h.master.sha256, 'old key');
    const o2 = a2.mintOwner('p2');
    const r2 = recordHumanPlayback(h.db, h.clock, a2, o2, h.s, h.master.sha256, 'new key');
    expect(r2.statement).toBe('new key');
    expect(humanPlaybackProblems(a2, h.s, getHumanPlayback(h.db, h.s, h.master.sha256, a2.keyId), h.master.sha256)).toEqual([]);
    expect(getHumanPlayback(h.db, h.s, h.master.sha256, a1.keyId)?.statement).toBe('old key');
  });

  it('C10/C14: approvals sealed with the dummy key fail under the trusted key; a consumed approval cannot be replayed', () => {
    h = a5Harness();
    const a = h.approve();
    expect(releaseApprovalProblems(h.db, trusted, h.clock, h.s, a, h.intentId)).toContain('RELEASE_APPROVAL_SEAL_INVALID');
    consumeReleaseApproval(h.db, h.clock, h.s, a, h.intentId);
    expect(releaseApprovalProblems(h.db, h.authority, h.clock, h.s, a, 'other-intent')).toContain('RELEASE_APPROVAL_ALREADY_USED');
    expect(() => consumeReleaseApproval(h.db, h.clock, h.s, a, 'other-intent')).toThrow('RELEASE_APPROVAL_ALREADY_USED');
  });
});

// ---------- C03: N8 module resolution ----------
describe('C03 N8 resolution guard and placeholder check', () => {
  const runFixture = (guard: boolean, extraEnv: Record<string, string> = {}) => {
    const T = mk();
    fs.mkdirSync(path.join(T, 'node_modules', 'evil'), { recursive: true });
    fs.writeFileSync(path.join(T, 'node_modules', 'evil', 'package.json'), JSON.stringify({ name: 'evil', exports: { import: './index.mjs', require: './index.cjs' } }));
    fs.writeFileSync(path.join(T, 'node_modules', 'evil', 'index.mjs'), "export default 'evil';");
    fs.writeFileSync(path.join(T, 'node_modules', 'evil', 'index.cjs'), "module.exports = 'evil';");
    fs.writeFileSync(path.join(T, 'package.json'), JSON.stringify({ name: 'ancestor', type: 'commonjs', imports: { '#x': './node_modules/evil/index.mjs' } }));
    fs.mkdirSync(path.join(T, 'np', 'evil2'), { recursive: true });
    fs.writeFileSync(path.join(T, 'np', 'evil2', 'index.js'), "module.exports = 'evil2';");
    fs.writeFileSync(path.join(T, 'np', 'addon.node'), 'not really an addon');
    const app = path.join(T, 'app');
    fs.mkdirSync(path.join(app, 'node_modules', 'good'), { recursive: true });
    fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
    fs.writeFileSync(path.join(app, 'node_modules', 'good', 'package.json'), JSON.stringify({ name: 'good', exports: './i.mjs' }));
    fs.writeFileSync(path.join(app, 'node_modules', 'good', 'i.mjs'), "export default 'good';");
    const guardUrl = pathToFileURL(path.join(REPO, 'packages/publishing/src/a5/native/resolve-guard.ts')).href;
    fs.writeFileSync(path.join(app, 'main.mjs'), `
      const { installResolveGuard } = await import(${JSON.stringify(guardUrl)});
      if (${guard}) installResolveGuard(${JSON.stringify(app)});
      const { createRequire } = await import('node:module'); const req = createRequire(import.meta.url);
      const r = {};
      const t = async (k, f) => { try { r[k] = String(await f()); } catch (e) { r[k] = 'REFUSED:' + (e.code || e.name); } };
      await t('good', async () => (await import('good')).default);
      await t('esmAncestor', async () => (await import('evil')).default);
      await t('cjsAncestor', async () => req('evil'));
      await t('nodePath', async () => req('evil2'));
      await t('absolute', async () => (await import(${JSON.stringify(pathToFileURL(path.join(T, 'node_modules', 'evil', 'index.mjs')).href)})).default);
      await t('addon', async () => req(${JSON.stringify(path.join(T, 'np', 'addon.node'))}));
      await t('dataUrl', async () => (await import('data:text/javascript,export default 1')).default);
      await t('builtin', async () => typeof (await import('node:fs')).readFileSync);
      console.log(JSON.stringify(r));`);
    const r = spawnSync(process.execPath, [path.join(app, 'main.mjs')], { cwd: app, encoding: 'utf8', env: { SystemRoot: process.env['SystemRoot'] ?? 'C:\\Windows', NODE_PATH: path.join(T, 'np'), ...extraEnv } });
    return JSON.parse(r.stdout.trim().split('\n').pop()!) as Record<string, string>;
  };
  it('without the guard an ancestor node_modules / NODE_PATH module loads (the N8 risk is real)', () => {
    const r = runFixture(false);
    expect(r).toMatchObject({ good: 'good', esmAncestor: 'evil', cjsAncestor: 'evil', nodePath: 'evil2' });
  });
  it('with the guard only app files and builtins load', () => {
    const r = runFixture(true);
    expect(r['good']).toBe('good');
    expect(r['builtin']).toBe('function');
    for (const k of ['esmAncestor', 'cjsAncestor', 'nodePath', 'absolute', 'addon', 'dataUrl']) expect(r[k], k).toBe('REFUSED:ERR_WR_N8_REFUSED');
  });
  it('maps @wr/* to app\\packages sources (no type stripping under node_modules; review P1-1) and refuses unknown @wr names', () => {
    const app = path.join(mk(), 'app');
    const nm = path.join(app, 'node_modules', '@wr', 'demo');
    fs.mkdirSync(path.join(nm, 'src'), { recursive: true });
    fs.mkdirSync(path.join(app, 'packages', 'demo', 'src'), { recursive: true });
    fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }));
    for (const d of [nm, path.join(app, 'packages', 'demo')]) fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: '@wr/demo', type: 'module', exports: { '.': './src/index.ts' } }));
    fs.writeFileSync(path.join(nm, 'src', 'index.ts'), "const v: string = 'materialized-copy'; export default v;");
    fs.writeFileSync(path.join(app, 'packages', 'demo', 'src', 'index.ts'), "const v: string = 'workspace-src'; export default v;");
    const guardUrl = pathToFileURL(path.join(REPO, 'packages/publishing/src/a5/native/resolve-guard.ts')).href;
    const run = (guard: boolean) => {
      fs.writeFileSync(path.join(app, 'main.mjs'), `
        const { installResolveGuard } = await import(${JSON.stringify(guardUrl)});
        if (${guard}) installResolveGuard(${JSON.stringify(app)});
        const r = {};
        const t = async (k, f) => { try { r[k] = String(await f()); } catch (e) { r[k] = 'REFUSED:' + (e.code || e.name); } };
        await t('demo', async () => (await import('@wr/demo')).default);
        await t('unknown', async () => (await import('@wr/nope')).default);
        console.log(JSON.stringify(r));`);
      const r = spawnSync(process.execPath, [path.join(app, 'main.mjs')], { cwd: app, encoding: 'utf8', env: { SystemRoot: process.env['SystemRoot'] ?? 'C:\\Windows' } });
      return JSON.parse(r.stdout.trim().split('\n').pop()!) as Record<string, string>;
    };
    expect(run(false)['demo']).toBe('REFUSED:ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING');
    expect(run(true)).toEqual({ demo: 'workspace-src', unknown: 'REFUSED:ERR_WR_N8_REFUSED' });
  });
  it('requires a protected, empty, admin-owned placeholder for every ancestor node_modules', () => {
    const root = 'E:\\wr-publisher';
    const rec = { pubSid: 'S-1-5-21-1-1-1-1001', agentSid: 'S-1-5-21-1-1-1-1000', digest: 'a'.repeat(64) };
    const good = 'O:BAG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;AU)';
    const mkProbes = (sddl: string | null, extra: Partial<StartupProbes> = {}): StartupProbes => ({
      identity: () => ({ sid: rec.pubSid, elevated: false, adminEnabled: false }),
      sd: (ps) => Object.fromEntries(ps.map((p) => [p, sddl === null ? null : parseSddl(sddl)])),
      releaseDigest: () => rec.digest,
      isLink: () => false,
      exists: () => sddl !== null,
      isEmptyDir: () => true,
      ...extra,
    });
    const i = { root, record: rec, globalPaths: [] } as unknown as StartupInput;
    expect(n8Problems(i, mkProbes(null))).toEqual(['N8_PLACEHOLDER_MISSING:E:\\node_modules']);
    expect(n8Problems(i, mkProbes(good))).toEqual([]);
    expect(n8Problems(i, mkProbes('O:BAG:SYD:AI(A;OICI;FA;;;BA)(A;ID;0x1301bf;;;AU)')).join()).toMatch(/WRITE_ACE.*DACL_INHERITS|DACL_INHERITS/);
    expect(n8Problems(i, mkProbes(`O:${rec.agentSid}D:P(A;;FA;;;BA)`))).toContain('N8:E:\\node_modules:OWNER_NOT_ADMIN');
    expect(n8Problems(i, mkProbes(`O:BAD:P(A;;FA;;;BA)(A;;0x1200a9;;;${rec.agentSid})`))).toContain('N8:E:\\node_modules:AGENT_HAS_ACE');
    expect(n8Problems(i, mkProbes(good, { isEmptyDir: () => false }))).toContain('N8_NOT_EMPTY:E:\\node_modules');
    expect(n8Problems(i, mkProbes(good, { isLink: () => true }))).toContain('N8_LINK:E:\\node_modules');
  });
  it('SDDL write detection fails closed', () => {
    expect(aceGrantsWrite('0x1200a9')).toBe(false);
    expect(aceGrantsWrite('FR')).toBe(false);
    expect(aceGrantsWrite('GXGR')).toBe(false);
    expect(aceGrantsWrite('CCSWWPLORC')).toBe(false);
    expect(aceGrantsWrite('LC'), 'LC = append/add subdirectory (review P2-1)').toBe(true);
    expect(aceGrantsWrite('RP'), 'RP = write EA (review P2-1)').toBe(true);
    for (const w of ['FA', 'FW', 'GA', 'GW', 'SDGXGWGR', '0x1301bf', 'WD', 'WO', '0x10000', 'CCDCLCSWRPWPDTLOCRSDRCWDWO', 'zz']) expect(aceGrantsWrite(w), w).toBe(true);
    expect(parseSddl('O:BAD:P(A;OICI;FA;;;SY)')).toMatchObject({ owner: BA, protectedDacl: true });
  });
});

// ---------- C08: startup identity and environment ----------
describe('C08 startup invariants', () => {
  const root = 'E:\\wr-publisher';
  const rec = { pubSid: 'S-1-5-21-1-1-1-1001', agentSid: 'S-1-5-21-1-1-1-1000', digest: 'a'.repeat(64) };
  const okEnv = { SystemRoot: 'C:\\Windows', PATH: 'C:\\Windows\\System32', TEMP: `${root}\\data\\tmp`, TMP: `${root}\\data\\tmp` };
  const adminSd = 'O:BAG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;S-1-5-21-1-1-1-1001)';
  const dataSd = 'O:BAG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1301bf;;;S-1-5-21-1-1-1-1001)';
  const nmSd = 'O:BAG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;AU)';
  const probes = (o: Partial<StartupProbes> & { id?: Partial<ReturnType<StartupProbes['identity']>> } = {}): StartupProbes => ({
    identity: () => ({ sid: rec.pubSid, elevated: false, adminEnabled: false, ...o.id }),
    sd: (ps) => Object.fromEntries(ps.map((p) => [p, parseSddl(/\\(data|vault)$/.test(p) ? dataSd : p.endsWith('node_modules') ? nmSd : adminSd)])),
    releaseDigest: () => rec.digest,
    isLink: () => false,
    exists: () => true,
    isEmptyDir: () => true,
    ...o,
  });
  const input = (o: Partial<StartupInput> = {}): StartupInput => ({ root, record: rec, env: okEnv, execPath: `${root}\\runtime\\node\\node.exe`, cwd: `${root}\\app`, globalPaths: [], keyState: { state: 'PRESENT', legacyTestOnlyKeyPresent: false }, ...o });
  it('passes only when every invariant holds', () => {
    expect(startupProblems(input(), probes())).toEqual({ publishing: 'ENABLED', problems: [] });
  });
  it.each([
    ['wrong user', input(), probes({ id: { sid: 'S-1-5-21-1-1-1-1002' } }), 'WRONG_WINDOWS_IDENTITY'],
    ['agent user', input(), probes({ id: { sid: 'S-1-5-21-1-1-1-1000' } }), 'RUNNING_AS_AGENT'],
    ['elevated', input(), probes({ id: { elevated: true } }), 'ELEVATED_TOKEN'],
    ['admin group', input(), probes({ id: { adminEnabled: true } }), 'ADMIN_GROUP_ENABLED'],
    ['identity unknown', input(), probes({ identity: () => { throw new Error('x'); } }), 'IDENTITY_UNKNOWN'],
    ['runtime path', input({ execPath: 'C:\\nvm4w\\nodejs\\node.exe' }), probes(), 'UNTRUSTED_RUNTIME_PATH'],
    ['cwd', input({ cwd: 'E:\\Downloads' }), probes(), 'CWD_NOT_APP'],
    ['NODE_OPTIONS', input({ env: { ...okEnv, NODE_OPTIONS: '--require x' } }), probes(), 'ENV_NOT_ALLOWED:NODE_OPTIONS'],
    ['NODE_PATH', input({ env: { ...okEnv, NODE_PATH: 'E:\\x' } }), probes(), 'ENV_NOT_ALLOWED:NODE_PATH'],
    ['PATH', input({ env: { ...okEnv, PATH: 'E:\\agent;C:\\Windows\\System32' } }), probes(), 'ENV_PATH_NOT_SYSTEM32'],
    ['TEMP', input({ env: { ...okEnv, TEMP: 'E:\\Downloads\\tmp' } }), probes(), 'ENV_TEMP_NOT_DATA_TMP'],
    ['release digest', input(), probes({ releaseDigest: () => 'b'.repeat(64) }), 'RELEASE_DIGEST_MISMATCH'],
    ['release link', input(), probes({ releaseDigest: () => { throw new Error('LINK_IN_RELEASE'); } }), 'RELEASE_DIGEST_UNVERIFIABLE'],
    ['link root', input(), probes({ isLink: (p) => p === root }), 'LINK_OR_MISSING:wr-publisher'],
    ['app owner', input(), probes({ sd: (ps) => Object.fromEntries(ps.map((p) => [p, parseSddl(p.endsWith('\\app') ? `O:${rec.agentSid}D:P(A;;FA;;;BA)` : p.endsWith('node_modules') ? nmSd : adminSd)])) }), 'app:OWNER_NOT_ADMIN'],
    ['vault agent ace', input(), probes({ sd: (ps) => Object.fromEntries(ps.map((p) => [p, parseSddl(p.endsWith('\\vault') ? `${dataSd}(A;;0x1200a9;;;${rec.agentSid})` : p.endsWith('node_modules') ? nmSd : adminSd)])) }), 'vault:AGENT_HAS_ACE'],
    ['data inherited group grant (review P1-2)', input(), probes({ sd: (ps) => Object.fromEntries(ps.map((p) => [p, parseSddl(p.endsWith('\\data') ? 'O:BAG:SYD:AI(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;0x1301bf;;;AU)' : p.endsWith('node_modules') ? nmSd : adminSd)])) }), 'data:UNEXPECTED_ACE:S-1-5-11'],
    ['vault BU read grant (review P1-2)', input(), probes({ sd: (ps) => Object.fromEntries(ps.map((p) => [p, parseSddl(p.endsWith('\\vault') ? `${dataSd}(A;OICI;FR;;;BU)` : p.endsWith('node_modules') ? nmSd : adminSd)])) }), 'vault:UNEXPECTED_ACE:S-1-5-32-545'],
    ['data owned by agent', input(), probes({ sd: (ps) => Object.fromEntries(ps.map((p) => [p, parseSddl(p.endsWith('\\data') ? `O:${rec.agentSid}D:PAI(A;OICI;FA;;;BA)` : p.endsWith('node_modules') ? nmSd : adminSd)])) }), 'data:OWNER_NOT_ADMIN'],
    ['root inherits from E:\\', input(), probes({ sd: (ps) => Object.fromEntries(ps.map((p) => [p, parseSddl(p === root ? 'O:BAG:SYD:AI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)' : p.endsWith('node_modules') ? nmSd : p.endsWith('\\data') || p.endsWith('\\vault') ? dataSd : adminSd)])) }), 'root:DACL_INHERITS'],
    ['key absent', input({ keyState:{ state: 'ABSENT', legacyTestOnlyKeyPresent: false } }), probes(), 'TRUSTED_KEY_ABSENT'],
    ['legacy key', input({ keyState: { state: 'PRESENT', legacyTestOnlyKeyPresent: true } }), probes(), 'LEGACY_TEST_ONLY_KEY_PRESENT'],
    ['N8 placeholder missing', input(), probes({ exists: (p) => !p.endsWith('node_modules') }), 'N8_PLACEHOLDER_MISSING:E:\\node_modules'],
  ])('refuses: %s', (_n, i, p, code) => {
    const r = startupProblems(i, p);
    expect(r.publishing).toBe('DISABLED');
    expect(r.problems).toContain(code);
  });
  it('key problems alone allow only the owner key commands', () => {
    const r = startupProblems(input({ keyState: { state: 'ABSENT', legacyTestOnlyKeyPresent: true } }), probes());
    expect(hardProblems(r)).toEqual([]);
    expect(hardProblems(startupProblems(input({ keyState: { state: 'ABSENT', legacyTestOnlyKeyPresent: true } }), probes({ id: { elevated: true } })))).toEqual(['ELEVATED_TOKEN']);
  });
  it('parses whoami output and the current (agent) process is refused as publisher', () => {
    const id = parseWhoami('"host\\\\u","S-1-5-21-9-9-9-1000"', '"BUILTIN\\\\Administrators","Alias","S-1-5-32-544","Group used for deny only"\n"Mandatory Label\\\\Medium Mandatory Level","Label","S-1-16-8192",""');
    expect(id).toEqual({ sid: 'S-1-5-21-9-9-9-1000', elevated: false, adminEnabled: false });
    expect(parseWhoami('"h\\\\u","S-1-5-21-9-9-9-1000"', '"BUILTIN\\\\Administrators","Alias","S-1-5-32-544","Mandatory group, Enabled by default, Enabled group, Group owner"\n"x","Label","S-1-16-12288",""')).toMatchObject({ elevated: true, adminEnabled: true });
    // localized attribute text is unknown: fail closed (review P3-4)
    expect(parseWhoami('"h\\\\u","S-1-5-21-9-9-9-1000"', '"VORDEFINIERT\\\\Administratoren","Alias","S-1-5-32-544","Verbindliche Gruppe, Aktivierte Gruppe"').adminEnabled).toBe(true);
    expect(parseWhoami('"h\\\\u","S-1-5-21-9-9-9-1001"', '"VORDEFINIERT\\\\Benutzer","Alias","S-1-5-32-545","Aktivierte Gruppe"').adminEnabled).toBe(false);
    expect(envProblems({ ...process.env } as Record<string, string>, 'E:\\wr-publisher').length).toBeGreaterThan(0);
  });
});

// ---------- C21-C25: live executor integrated through the A5 dispatcher (fixture remote) ----------
describe('C21-C25 executor integration (live executor over fixture, gate intact)', () => {
  let h: A5H;
  afterEach(() => h?.cleanup());
  function world(scripts: Record<string, unknown[]> = {}) {
    h = a5Harness();
    const keyDir = mk();
    initPublisherKey(keyDir, keyCodec(), NOW);
    const trusted = loadPublisherAuthority(keyDir, keyCodec());
    const owner = trusted.mintOwner('cpc-owner');
    const m = canaryManifest(h);
    const intent = upsertIntent(h.db, h.clock, h.s, { contentId: CONTENT, destination: 'youtube', accountId: 'wr-yt', slotId: `${SLOT}-canary` }, m.destinations[0]!.metaDigest);
    const remote = new FixtureRemote({ seed: 'cpc', startMs: h.clock.nowMs(), youtubeChannelId: YT_CHANNEL });
    const inner = new FixtureTransport({ remote, scripts: scripts as never });
    const transport = fixtureViaLiveExecutor(inner, (ref) => h.keychain.get(ref));
    const rightsDigest = digest(RIGHTS_DOC);
    const a = approveRelease(h.db, h.clock, h.authority, h.owner, h.s, h.scopeFor(m, { rightsDigest, scheduleUtc: null }));
    const prep = prepareCanaryBinding(h.s, receiptFor(h.master.sha256, h.master.bytes), { spoolMaster: { sha256: h.master.sha256, bytes: h.master.bytes }, assetRights: RIGHTS_DOC, expectedApprovalId: 'wr01-a5r1-cpb-430e23316039e3b0', expectedArtifactSha256: h.master.sha256, expectedAssetRightsDigest: digest(RIGHTS_DOC) });
    sealCanaryBinding(h.db, h.clock, trusted, owner, h.s, prep, prep.phrase);
    const extraGate = (s: typeof h.s, x: Parameters<typeof canaryBindingProblems>[4] extends infer _ ? any : never) => canaryBindingProblems(h.db, trusted, h.clock, s, { approvalId: prep.subject.approvalId, masterSha256: x.approval.scope.masterSha256, masterBytes: x.approval.scope.masterBytes, rightsDigest: x.rights.digest, rightsStatus: x.rights.status, manifest: x.manifest });
    const deps = { ...h.deps(), transport, adapters: { youtube: new YouTubeAdapter() }, extraGate };
    const input = { ...h.input(a, m), intentId: intent.id, rights: { digest: rightsDigest, status: 'CLEARED' as const } };
    return { intentId: intent.id, trusted, owner, m, remote, inner, transport, a, deps, input, prep };
  }
  it('C21: request -> gate -> identity -> verified upload through executeLive -> readback; token never stored', () => {
    const w = world();
    const out = dispatchA5(w.deps, h.s, w.input, h.job);
    expect(out).toMatchObject({ kind: 'VERIFIED', state: 'PUBLISHED' });
    expect(w.remote.objectCount('youtube')).toBe(1);
    const insert = w.inner.calls().find((c) => c.op === 'youtube.videos.insert')!.body as Record<string, any>;
    expect(insert.status).toMatchObject({ privacyStatus: 'private', selfDeclaredMadeForKids: false, containsSyntheticMedia: false });
    expect(insert.status.publishAt).toBeUndefined();
    expect(w.transport.exchanges.length).toBeGreaterThanOrEqual(3);
    expect(w.transport.exchanges.every((x) => x.tokenMatches && /^https:\/\/(www|youtube)\.googleapis\.com\//.test(x.url))).toBe(true);
    const put = w.inner.calls().find((c) => c.method === 'PUT');
    expect(put?.file?.sha256).toBe(h.master.sha256);
    const dump = JSON.stringify(h.db.all('SELECT body_json FROM receipts')) + JSON.stringify(listSendJournal(h.db, h.s, w.intentId)) + JSON.stringify(w.transport.exchanges);
    expect(dump).not.toContain('ya29.FIXTURE-SECRET');
    expect(getIntent(h.db, h.s, w.intentId).state).toBe('PUBLISHED');
    // C22: the same intent again never uploads twice
    expect(dispatchA5(w.deps, h.s, w.input, h.job)).toMatchObject({ kind: 'ALREADY_VERIFIED' });
    expect(w.remote.objectCount('youtube')).toBe(1);
  });
  it('C22: an ambiguous upload is HELD for reconcile, never retried', () => {
    const w = world();
    w.inner.script('youtube.videos.upload', { effect: 'REMOTE', respond: { kind: 'AMBIGUOUS', reason: 'reset after send' } });
    const out = dispatchA5(w.deps, h.s, w.input, h.job);
    expect(out.kind).toBe('RECONCILE_REQUIRED');
    const puts = () => w.inner.calls().filter((c) => c.method === 'PUT').length;
    const n = puts();
    expect(dispatchA5(w.deps, h.s, w.input, h.job).kind).toBe('RECONCILE_REQUIRED');
    expect(puts()).toBe(n);
  });
  it('C23: pause, binding revocation or rights change right before dispatch block it with nothing sent', () => {
    for (const mut of ['pause', 'revoke', 'rights'] as const) {
      const w = world();
      if (mut === 'pause') h.db.run('UPDATE host_state SET global_pause = 1');
      if (mut === 'revoke') revokeCanaryBinding(h.db, h.clock, w.owner, h.s, w.prep.subject.approvalId, 'test');
      const input = mut === 'rights' ? { ...w.input, rights: { ...w.input.rights, status: 'REVOKED' as const } } : w.input;
      const out = dispatchA5(w.deps, h.s, input, h.job);
      expect(out.kind, mut).toBe('GATE_BLOCKED');
      // the binding gate itself refuses (not only the pre-existing A5 checks; review P3-3)
      const want = { pause: 'HOST_PAUSED', revoke: 'CANARY_BINDING_REVOKED', rights: 'CANARY_RIGHTS_NOT_CLEARED' }[mut];
      if (mut !== 'pause') expect((out as { reasons: string[] }).reasons, mut).toContain(want);
      expect(w.transport.exchanges.length, mut).toBe(0);
      h.cleanup();
    }
  });
  it('C23: a trusted authority without the binding gate is refused (review P2-4)', () => {
    const w = world();
    const { extraGate: _g, ...noGate } = w.deps;
    const out = dispatchA5({ ...noGate, authority: w.trusted }, h.s, w.input, h.job);
    expect(out).toMatchObject({ kind: 'GATE_BLOCKED', reasons: expect.arrayContaining(['CANARY_BINDING_GATE_MISSING']) });
    expect(w.transport.exchanges.length).toBe(0);
  });
  it('C25: a pinned fixture executor cannot be switched to live mode after construction (review P3-5)', () => {
    const w = world();
    const o = (w.transport as unknown as { o: { mode: string } }).o;
    expect(Object.isFrozen(o)).toBe(true);
    expect(() => { (o as { mode: string }).mode = 'live'; }).toThrow();
  });
  it('C25: a live-mode executor is refused by the unchanged gate and never reaches the network', () => {
    const w = world();
    let fetched = false;
    const live = new SyncLiveTransport({ mode: 'live', tokenFor: () => { fetched = true; return 'x'; } });
    expect(dispatchA5({ ...w.deps, transport: live }, h.s, w.input, h.job)).toMatchObject({ kind: 'GATE_BLOCKED', reasons: expect.arrayContaining(['LIVE_TRANSPORT_DISABLED']) });
    expect(runA5PublishJob({ ...w.deps, transport: live }, h.s, h.job, () => null)).toMatchObject({ kind: 'REFUSED' });
    expect(fetched).toBe(false);
    expect(w.remote.objectCount()).toBe(0);
  });
});

describe('C22 sanity: canonical digests match the CP-B values', () => {
  it('canonicalJson digest of a sorted-keys document equals sha256 of the canonical string', () => {
    expect(sha256Hex(canonicalJson({ b: 1, a: [1, 'x'] }))).toBe(digest({ a: [1, 'x'], b: 1 }));
    expect(humanPlaybackDigest).toBeTypeOf('function');
  });
});
