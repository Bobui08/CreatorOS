import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AppError, canonicalJson, sha256Hex } from '@wr/contracts';
import { PublisherSpool } from '../src/spool.ts';
import { INBOX_LIMITS, InboxLedger, isSafeInboxName, scanInbox, type ScanReport } from '../src/a5/native/inbox.ts';

const NOW = '2026-12-05T10:00:00Z';
const roots: string[] = [];
afterEach(() => {
  while (roots.length) {
    const r = roots.pop()!;
    const spool = path.join(r, 'data', 'spool');
    if (fs.existsSync(spool)) for (const f of fs.readdirSync(spool)) fs.chmodSync(path.join(spool, f), 0o666);
    fs.rmSync(r, { recursive: true, force: true, maxRetries: 3 });
  }
});

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-cpc-inbox-'));
  roots.push(root);
  const inbox = path.join(root, 'inbox');
  fs.mkdirSync(inbox);
  const ledger = new InboxLedger(path.join(root, 'data', 'inbox-state'));
  const spool = new PublisherSpool(path.join(root, 'data', 'spool'));
  const scan = (limits?: Parameters<typeof scanInbox>[0]['limits']): ScanReport => scanInbox({ inboxDir: inbox, ledger, spool, nowIso: NOW, limits });
  return { root, inbox, ledger, spool, scan };
}

const MEDIA = Buffer.from('fake-mp4-bytes-'.repeat(1000));
const MEDIA_SHA = sha256Hex(MEDIA);
let seq = 0;
const rid = () => `req-${String(++seq).padStart(6, '0')}`;
function canary(over: Record<string, unknown> = {}, media: Record<string, unknown> = {}) {
  return {
    schema: 'wr.inbox.request/1',
    requestId: rid(),
    kind: 'PUBLISH_CANARY',
    workspaceId: 'ws1',
    channelId: 'yt_main',
    createdAt: NOW,
    payload: { contentId: 'c1', media: { file: 'clip.mp4', sha256: MEDIA_SHA, bytes: MEDIA.length, ...media }, approvalId: 'appr-0001' },
    ...over,
  };
}
function binding(over: Record<string, unknown> = {}) {
  const receipt = { b: [1, 2, { z: 'x' }], a: 'channel-proof' };
  const assetRights = { owner: 'ws1', assets: [{ id: 'm1', license: 'own' }] };
  return {
    schema: 'wr.inbox.request/1',
    requestId: rid(),
    kind: 'BINDING_SUBMISSION',
    workspaceId: 'ws1',
    channelId: 'yt_main',
    createdAt: NOW,
    payload: { receipt, receiptSha256: sha256Hex(canonicalJson(receipt)), assetRights, assetRightsDigest: sha256Hex(canonicalJson(assetRights)) },
    ...over,
  };
}
const put = (dir: string, name: string, body: unknown) => fs.writeFileSync(path.join(dir, name), typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
const reasons = (r: ScanReport) => r.rejected.map((x) => x.reason);
const errCode = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof AppError ? e.code : String(e);
  }
  return 'NO_THROW';
};
function trySymlinkFile(target: string, link: string): boolean {
  try {
    fs.symlinkSync(target, link, 'file');
    return true;
  } catch (e) {
    if (['EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) return false;
    throw e;
  }
}

describe('CP-C inbox: limits and names', () => {
  it('limits are frozen with the agreed values', () => {
    expect(Object.isFrozen(INBOX_LIMITS)).toBe(true);
    expect(INBOX_LIMITS).toEqual({ maxRequestBytes: 65536, maxEntriesScanned: 64, maxPendingItems: 16, maxMediaBytes: 536870912, maxJsonDepth: 8, maxStringLength: 4096 });
  });
  it('canonicalJson is sorted-keys, no-whitespace JSON (the CP-B digest format)', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 'x'], c: null } })).toBe('{"a":{"c":null,"d":[1,"x"]},"b":1}');
  });
  it('isSafeInboxName refuses traversal, ADS, devices and trailing dots', () => {
    const re = /^[A-Za-z0-9._-]{1,128}\.mp4$/;
    for (const bad of ['..\\x.mp4', 'a/b.mp4', 'C:x.mp4', 'x.mp4:ads', 'CON.mp4', 'nul.mp4', 'com1.mp4', 'x.mp4.', 'x.mp4 ', '.', '..', '..x.mp4', 'x.exe']) expect(isSafeInboxName(bad, re), bad).toBe(false);
    expect(isSafeInboxName('clip_01.final.mp4', re)).toBe(true);
  });
});

describe('CP-C inbox: happy paths', () => {
  it('PUBLISH_CANARY copies media into the spool and verifies its hash', () => {
    const t = setup();
    put(t.inbox, 'clip.mp4', MEDIA);
    const req = canary();
    put(t.inbox, 'a.request.json', req);
    const r = t.scan();
    expect(r.rejected).toEqual([]);
    expect(r.accepted).toHaveLength(1);
    const a = r.accepted[0]!;
    expect(a.kind).toBe('PUBLISH_CANARY');
    expect(a.requestDigest).toBe(sha256Hex(canonicalJson(req)));
    if (a.kind !== 'PUBLISH_CANARY') throw new Error('kind');
    expect(a.media.sha256).toBe(MEDIA_SHA);
    expect(path.dirname(a.media.path)).toBe(t.spool.root);
    expect(sha256Hex(fs.readFileSync(a.media.path))).toBe(MEDIA_SHA);
    expect(t.ledger.get(req.requestId)?.state).toBe('ACCEPTED');
    expect(t.ledger.pendingCount()).toBe(1);
  });
  it('BINDING_SUBMISSION with matching digests is accepted with its typed payload', () => {
    const t = setup();
    const req = binding();
    put(t.inbox, 'b.request.json', req);
    const r = t.scan();
    expect(r.accepted).toHaveLength(1);
    const a = r.accepted[0]!;
    if (a.kind !== 'BINDING_SUBMISSION') throw new Error('kind');
    expect(a.payload.receiptSha256).toBe(req.payload.receiptSha256);
    expect(a.media).toBeNull();
  });
  it('BINDING_SUBMISSION can carry the approved master: copied into the spool and hash-verified', () => {
    const t = setup();
    put(t.inbox, 'master.mp4', MEDIA);
    const req = binding();
    (req.payload as Record<string, unknown>).media = { file: 'master.mp4', sha256: MEDIA_SHA, bytes: MEDIA.length };
    put(t.inbox, 'b.request.json', req);
    const r = t.scan();
    expect(r.rejected).toEqual([]);
    expect(r.accepted[0]!.media).toMatchObject({ sha256: MEDIA_SHA, bytes: MEDIA.length });
    expect(t.spool.refFor(MEDIA_SHA, MEDIA.length).sha256).toBe(MEDIA_SHA);
    const bad = binding();
    (bad.payload as Record<string, unknown>).media = { file: 'master.mp4', sha256: 'e'.repeat(64), bytes: MEDIA.length };
    put(t.inbox, 'c.request.json', bad);
    expect(reasons(t.scan()).length).toBe(1);
  });
  it('BINDING_SUBMISSION with a wrong receipt or asset-rights digest is rejected', () => {
    const t = setup();
    const b1 = binding();
    b1.payload.receiptSha256 = 'a'.repeat(64);
    const b2 = binding();
    b2.payload.assetRights = { ...b2.payload.assetRights, owner: 'someone-else' };
    put(t.inbox, 'b1.request.json', b1);
    put(t.inbox, 'b2.request.json', b2);
    const r = t.scan();
    expect(r.accepted).toEqual([]);
    expect(reasons(r).sort()).toEqual(['ASSET_RIGHTS_DIGEST_MISMATCH', 'RECEIPT_DIGEST_MISMATCH']);
    expect(t.ledger.get(b1.requestId)?.state).toBe('REJECTED');
  });
});

describe('CP-C inbox: hostile request content', () => {
  it('refuses oversized, deep, polluted, unknown-key, bad-kind and malformed requests without throwing or echoing content', () => {
    const t = setup();
    put(t.inbox, 'big.request.json', JSON.stringify({ ...binding(), pad: 'x'.repeat(INBOX_LIMITS.maxRequestBytes) }));
    let deep: unknown = 1;
    for (let i = 0; i < 20; i++) deep = { d: deep };
    put(t.inbox, 'deep.request.json', binding({ payload: { ...binding().payload, receipt: deep } }));
    put(t.inbox, 'proto.request.json', '{"__proto__":{"polluted":true},' + JSON.stringify(binding()).slice(1));
    const ctor = binding();
    put(t.inbox, 'ctor.request.json', { ...ctor, payload: { ...ctor.payload, receipt: { constructor: { prototype: 1 } } } });
    put(t.inbox, 'unknown.request.json', binding({ extra: 1 }));
    put(t.inbox, 'kind.request.json', binding({ kind: 'RUN_SHELL' }));
    put(t.inbox, 'longstr.request.json', binding({ channelId: 'x'.repeat(5000) }));
    put(t.inbox, 'garbage.request.json', '{"secret-content": ');
    put(t.inbox, 'bad-utf8.request.json', Buffer.from([0x7b, 0xff, 0xfe, 0x7d]));
    put(t.inbox, 'media-big.request.json', canary({}, { bytes: INBOX_LIMITS.maxMediaBytes + 1 }));
    put(t.inbox, 'badid.request.json', binding({ requestId: '../../etc' }));
    let r!: ScanReport;
    expect(() => (r = t.scan())).not.toThrow();
    const by = Object.fromEntries(r.rejected.map((x) => [x.name, x.reason]));
    expect(by).toEqual({
      'bad-utf8.request.json': 'JSON_INVALID',
      'badid.request.json': 'SCHEMA_INVALID',
      'big.request.json': 'TOO_LARGE',
      'ctor.request.json': 'FORBIDDEN_KEY',
      'deep.request.json': 'JSON_TOO_DEEP',
      'garbage.request.json': 'JSON_INVALID',
      'kind.request.json': 'SCHEMA_INVALID',
      'longstr.request.json': 'STRING_TOO_LONG',
      'media-big.request.json': 'SCHEMA_INVALID',
      'proto.request.json': 'FORBIDDEN_KEY',
      'unknown.request.json': 'SCHEMA_INVALID',
    });
    expect(r.accepted).toEqual([]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('secret-content');
  });
  it('a lower runtime media limit is enforced before any copy', () => {
    const t = setup();
    put(t.inbox, 'clip.mp4', MEDIA);
    put(t.inbox, 'a.request.json', canary());
    expect(reasons(t.scan({ maxMediaBytes: 100 }))).toEqual(['MEDIA_TOO_LARGE']);
    expect(fs.readdirSync(t.spool.root)).toEqual([]);
  });
  it('media names with traversal / ADS / device / drive / trailing dot are schema-invalid', () => {
    const t = setup();
    const bad = ['..\\x.mp4', 'a/b.mp4', 'C:x.mp4', 'x.mp4:ads', 'CON.mp4', 'x.mp4.', '../clip.mp4'];
    bad.forEach((file, i) => put(t.inbox, `m${i}.request.json`, canary({}, { file })));
    const r = t.scan();
    expect(reasons(r)).toEqual(bad.map(() => 'SCHEMA_INVALID'));
  });
  it('request file names that are unsafe are refused', () => {
    const t = setup();
    // Device names (CON.request.json) are not created on disk here: older Windows maps them to the console. isSafeInboxName covers them.
    put(t.inbox, 'we ird.request.json', binding());
    put(t.inbox, 'a..b.request.json', binding());
    put(t.inbox, 'x+y.request.json', binding());
    const r = t.scan();
    expect(reasons(r)).toEqual(['NAME_INVALID', 'NAME_INVALID', 'NAME_INVALID']);
    expect(isSafeInboxName('CON.request.json', /^[A-Za-z0-9._-]{1,128}\.request\.json$/)).toBe(false);
    expect(r.accepted).toEqual([]);
  });
});

describe('CP-C inbox: links and non-regular files', () => {
  it('a request that is a junction or a directory is refused', () => {
    const t = setup();
    const outside = path.join(t.root, 'outside');
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(t.inbox, 'j.request.json'), 'junction');
    fs.mkdirSync(path.join(t.inbox, 'd.request.json'));
    const r = t.scan();
    expect(Object.fromEntries(r.rejected.map((x) => [x.name, x.reason]))).toEqual({ 'd.request.json': 'NOT_REGULAR', 'j.request.json': 'LINK_REFUSED' });
  });
  it('a request that is a file symlink is refused (skipped when symlinks need privilege)', (ctx) => {
    const t = setup();
    const target = path.join(t.root, 'outside.json');
    fs.writeFileSync(target, JSON.stringify(binding()));
    if (!trySymlinkFile(target, path.join(t.inbox, 's.request.json'))) return ctx.skip();
    expect(reasons(t.scan())).toEqual(['LINK_REFUSED']);
  });
  it('a hard-linked request is refused (could alias a file outside the inbox)', () => {
    const t = setup();
    const target = path.join(t.root, 'outside.json');
    fs.writeFileSync(target, JSON.stringify(binding()));
    fs.linkSync(target, path.join(t.inbox, 'h.request.json'));
    expect(reasons(t.scan())).toEqual(['LINK_REFUSED']);
  });
  it('media that is a junction, missing, wrong sha or wrong size is refused and nothing is spooled', () => {
    const t = setup();
    const outside = path.join(t.root, 'outside');
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(t.inbox, 'jun.mp4'), 'junction');
    fs.mkdirSync(path.join(t.inbox, 'dir.mp4'));
    put(t.inbox, 'clip.mp4', MEDIA);
    put(t.inbox, 'r1.request.json', canary({}, { file: 'jun.mp4' }));
    put(t.inbox, 'r2.request.json', canary({}, { file: 'nope.mp4' }));
    put(t.inbox, 'r3.request.json', canary({}, { sha256: 'b'.repeat(64) }));
    put(t.inbox, 'r4.request.json', canary({}, { bytes: MEDIA.length + 1 }));
    put(t.inbox, 'r5.request.json', canary({}, { file: 'dir.mp4' }));
    const r = t.scan();
    expect(r.rejected.map((x) => `${x.name}:${x.reason}`)).toEqual([
      'r1.request.json:LINK_REFUSED',
      'r2.request.json:MEDIA_MISSING',
      'r3.request.json:MEDIA_MISMATCH',
      'r4.request.json:MEDIA_MISMATCH',
      'r5.request.json:MEDIA_NOT_REGULAR',
    ]);
    expect(fs.readdirSync(t.spool.root)).toEqual([]);
  });
  it('an inbox that is itself a junction is refused', () => {
    const t = setup();
    const j = path.join(t.root, 'inbox-link');
    fs.symlinkSync(t.inbox, j, 'junction');
    expect(errCode(() => scanInbox({ inboxDir: j, ledger: t.ledger, spool: t.spool, nowIso: NOW }))).toBe('PATH_ESCAPE');
  });
  it('a ledger state dir that is (or becomes) a junction is refused', () => {
    const t = setup();
    const real = path.join(t.root, 'elsewhere');
    fs.mkdirSync(real);
    const j = path.join(t.root, 'state-link');
    fs.symlinkSync(real, j, 'junction');
    expect(errCode(() => new InboxLedger(j))).toBe('PATH_ESCAPE');
    const stateDir = path.join(t.root, 'data', 'state2');
    const ledger = new InboxLedger(stateDir);
    fs.rmSync(stateDir, { recursive: true });
    fs.symlinkSync(real, stateDir, 'junction');
    put(t.inbox, 'b.request.json', binding());
    expect(errCode(() => scanInbox({ inboxDir: t.inbox, ledger, spool: t.spool, nowIso: NOW }))).toBe('PATH_ESCAPE');
    expect(fs.readdirSync(real)).toEqual([]);
  });
});

describe('CP-C inbox: bounds, dedup and ledger', () => {
  it('more than maxEntriesScanned entries floods the scan and nothing is processed', () => {
    const t = setup();
    put(t.inbox, 'a.request.json', binding());
    for (let i = 0; i < INBOX_LIMITS.maxEntriesScanned; i++) put(t.inbox, `junk-${i}.txt`, 'x');
    const r = t.scan();
    expect(r).toEqual({ accepted: [], rejected: [], skippedDuplicates: 0, flooded: true });
    expect(fs.readdirSync(t.ledger.dir)).toEqual([]);
  });
  it('stops accepting at maxPendingItems and resumes once the executor finishes one', () => {
    const t = setup();
    for (let i = 0; i < INBOX_LIMITS.maxPendingItems + 2; i++) put(t.inbox, `b${String(i).padStart(2, '0')}.request.json`, binding());
    const r1 = t.scan();
    expect(r1.accepted).toHaveLength(INBOX_LIMITS.maxPendingItems);
    expect(reasons(r1)).toEqual(['PENDING_LIMIT', 'PENDING_LIMIT']);
    t.ledger.markDone(r1.accepted[0]!.requestId, 'DONE', { nowIso: NOW });
    const r2 = t.scan();
    expect(r2.accepted).toHaveLength(1);
    expect(reasons(r2)).toEqual(['PENDING_LIMIT']);
    expect(r2.skippedDuplicates).toBe(INBOX_LIMITS.maxPendingItems);
  });
  it('select leaves junk untouched (no pending quota) and offerUnfinished re-offers an unfinished selected request (review P2-2)', () => {
    const t = setup();
    for (let i = 0; i < INBOX_LIMITS.maxPendingItems + 4; i++) put(t.inbox, `a${String(i).padStart(2, '0')}.request.json`, canary());
    const real = binding({ channelId: 'yt_real' });
    put(t.inbox, 'z.request.json', real);
    const sel = { select: (r: { kind: string; channelId: string }) => r.kind === 'BINDING_SUBMISSION' && r.channelId === 'yt_real', offerUnfinished: true };
    const s = () => scanInbox({ inboxDir: t.inbox, ledger: t.ledger, spool: t.spool, nowIso: NOW, ...sel });
    const r1 = s();
    expect(r1.accepted.map((x) => x.requestId)).toEqual([real.requestId]);
    expect(r1.rejected).toEqual([]);
    expect(t.ledger.pendingCount()).toBe(1);
    // owner typo / Ctrl+C: the same request is offered again, not burnt as a duplicate
    const r2 = s();
    expect(r2.accepted.map((x) => x.requestId)).toEqual([real.requestId]);
    expect(t.ledger.pendingCount()).toBe(1);
    t.ledger.markDone(real.requestId, 'DONE', { nowIso: NOW });
    expect(s().accepted).toEqual([]);
    // without offerUnfinished the old duplicate semantics hold
    expect(t.scan().skippedDuplicates).toBe(1);
  });
  it('a duplicate requestId with identical content is skipped; different content is REQUEST_ID_REUSED', () => {
    const t = setup();
    const req = binding();
    put(t.inbox, 'a.request.json', req);
    put(t.inbox, 'b.request.json', req);
    const r1 = t.scan();
    expect(r1.accepted).toHaveLength(1);
    expect(r1.skippedDuplicates).toBe(1);
    put(t.inbox, 'c.request.json', { ...req, channelId: 'other' });
    const r2 = t.scan();
    expect(r2.accepted).toEqual([]);
    expect(r2.rejected).toEqual([{ name: 'c.request.json', reason: 'REQUEST_ID_REUSED' }]);
    expect(t.ledger.get(req.requestId)).toMatchObject({ state: 'ACCEPTED', requestDigest: sha256Hex(canonicalJson(req)) });
  });
  it('markDone transitions ACCEPTED -> DONE once; unknown ids and repeats are refused', () => {
    const t = setup();
    const req = binding();
    put(t.inbox, 'a.request.json', req);
    t.scan();
    expect(t.ledger.markDone(req.requestId, 'DONE', { nowIso: NOW }).state).toBe('DONE');
    expect(t.ledger.get(req.requestId)?.state).toBe('DONE');
    expect(t.ledger.pendingCount()).toBe(0);
    expect(errCode(() => t.ledger.markDone(req.requestId, 'REJECTED'))).toBe('ILLEGAL_TRANSITION');
    expect(errCode(() => t.ledger.markDone('req-unknown-1', 'DONE'))).toBe('NOT_FOUND');
    expect(errCode(() => t.ledger.markDone('../../x', 'DONE'))).toBe('VALIDATION_FAILED');
    expect(t.scan().skippedDuplicates).toBe(1);
  });
  it('ledger files are named by hashes, never by agent-chosen ids', () => {
    const t = setup();
    put(t.inbox, 'a.request.json', binding());
    t.scan();
    for (const n of fs.readdirSync(t.ledger.dir)) expect(n).toMatch(/^[prfx]-[a-f0-9]{64}(\.json)?$/);
  });
  it('a rejected file is recorded once and not re-parsed on the next scan', () => {
    const t = setup();
    const p = path.join(t.inbox, 'bad.request.json');
    const bad = JSON.stringify(binding({ kind: 'NOPE_NOPE_NOPE_NOPE' }));
    fs.writeFileSync(p, bad);
    const fixed = new Date('2026-01-01T00:00:00Z'); // whole-second mtime so it can be restored exactly below
    fs.utimesSync(p, fixed, fixed);
    const before = fs.statSync(p);
    expect(reasons(t.scan())).toEqual(['SCHEMA_INVALID']);
    // Same name, size and mtime but now valid content: if it were re-parsed it would be accepted.
    const good = JSON.stringify(binding({ kind: 'BINDING_SUBMISSION' }));
    fs.writeFileSync(p, good.padEnd(bad.length, ' '));
    expect(fs.statSync(p).size).toBe(before.size);
    fs.utimesSync(p, before.atime, before.mtime);
    const r2 = t.scan();
    expect(r2).toEqual({ accepted: [], rejected: [], skippedDuplicates: 0, flooded: false });
  });
  it('rejection records are bounded', () => {
    const t = setup();
    const ledger = new InboxLedger(path.join(t.root, 'data', 'small'), { maxRejectionRecords: 2 });
    for (let i = 0; i < 5; i++) put(t.inbox, `g${i}.request.json`, '{');
    const r = scanInbox({ inboxDir: t.inbox, ledger, spool: t.spool, nowIso: NOW });
    expect(reasons(r)).toHaveLength(5);
    expect(fs.readdirSync(ledger.dir).filter((n) => n.startsWith('f-'))).toHaveLength(2);
  });
});
