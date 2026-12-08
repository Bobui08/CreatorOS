import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, canonicalJson, Id, IsoInstant, Sha256, sha256Hex } from '@wr/contracts';
// zod is the same pinned version @wr/contracts uses (declared in this package's package.json).
import { renameRetry } from '@wr/core';
import { z } from 'zod';
import type { PublisherSpool, SpoolRef } from '../../spool.ts';

/**
 * WR-01.A5.R1 CP-C: bounded, fail-closed reader for the isolated publisher's inbox. The agent (another OS user) can only
 * ADD entries to the inbox; the publisher can only READ it. Everything there is hostile: requests are pure data (never
 * imported, evaluated or spawned), every read is size-, depth- and count-bounded, links/devices/odd names are refused, and
 * all publisher state lives in an InboxLedger keyed by hashes the agent cannot steer.
 */
export const INBOX_LIMITS = Object.freeze({
  maxRequestBytes: 65_536,
  maxEntriesScanned: 64,
  maxPendingItems: 16,
  // 512 MiB: the canary master is ~9 MB and a YouTube Short is at most a few minutes, so even a high-bitrate 1080x1920
  // master stays far below it. The cap bounds the disk + hashing work one untrusted request can force on the publisher.
  maxMediaBytes: 512 * 1024 * 1024,
  maxJsonDepth: 8,
  maxStringLength: 4096,
});
export type InboxLimits = { readonly [K in keyof typeof INBOX_LIMITS]: number };

const REQUEST_ID_RE = /^[a-z0-9][a-z0-9-]{7,63}$/;
const REQUEST_NAME_RE = /^[A-Za-z0-9._-]{1,128}\.request\.json$/;
const MEDIA_NAME_RE = /^[A-Za-z0-9._-]{1,128}\.mp4$/;
const DOS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9]|conin\$|conout\$)$/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_RECORD_BYTES = 16_384;
const samePath = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Basename only, Windows-safe: no separators, no `..`, no ADS `:`, no trailing dot/space, no DOS device names. */
export function isSafeInboxName(name: string, re: RegExp): boolean {
  if (/[\\/:\0]/.test(name) || name.includes('..') || /[. ]$/.test(name)) return false;
  if (DOS_RESERVED.test(name.split('.')[0]!)) return false;
  return re.test(name);
}

const MediaSchema = z.strictObject({
  file: z.string().max(140).refine((s) => isSafeInboxName(s, MEDIA_NAME_RE)),
  sha256: Sha256,
  bytes: z.number().int().positive().max(INBOX_LIMITS.maxMediaBytes),
});
const CanaryPayloadSchema = z.strictObject({
  contentId: Id,
  media: MediaSchema,
  approvalId: z.string().regex(/^[a-z0-9-]{8,80}$/),
});
const BindingPayloadSchema = z.strictObject({
  receipt: z.record(z.string(), z.unknown()),
  receiptSha256: Sha256,
  assetRights: z.record(z.string(), z.unknown()),
  assetRightsDigest: Sha256,
  /** The approved master, copied into the publisher spool and hash-verified like canary media, so the binding can
   *  check the artifact against the publisher's OWN copy (never the receipt's word). */
  media: MediaSchema.optional(),
});
/** kind -> payload schema. Frozen: request content can never add or swap a handler. */
/** A7 S5: a plan-slot release submission (wr.slot-release/1, untrusted) plus its master, ingested like canary media. */
const SlotReleasePayloadSchema = z.strictObject({
  submission: z.record(z.string(), z.unknown()),
  submissionSha256: Sha256,
  media: MediaSchema,
});
export const INBOX_KIND_SCHEMAS = Object.freeze({ PUBLISH_CANARY: CanaryPayloadSchema, BINDING_SUBMISSION: BindingPayloadSchema, SLOT_RELEASE: SlotReleasePayloadSchema });
const EnvelopeSchema = z.strictObject({
  schema: z.literal('wr.inbox.request/1'),
  requestId: z.string().regex(REQUEST_ID_RE),
  kind: z.enum(['PUBLISH_CANARY', 'BINDING_SUBMISSION', 'SLOT_RELEASE']),
  workspaceId: Id,
  channelId: Id,
  createdAt: IsoInstant,
  payload: z.unknown(),
});
export type CanaryPayload = z.infer<typeof CanaryPayloadSchema>;
export type BindingPayload = z.infer<typeof BindingPayloadSchema>;
export type SlotReleasePayload = z.infer<typeof SlotReleasePayloadSchema>;
type Envelope = Omit<z.infer<typeof EnvelopeSchema>, 'kind' | 'payload'> & { fileName: string; requestDigest: string };
export type AcceptedRequest =
  | (Envelope & { kind: 'PUBLISH_CANARY'; payload: CanaryPayload; media: SpoolRef })
  | (Envelope & { kind: 'BINDING_SUBMISSION'; payload: BindingPayload; media: SpoolRef | null })
  | (Envelope & { kind: 'SLOT_RELEASE'; payload: SlotReleasePayload; media: SpoolRef });
export interface ScanReport {
  accepted: AcceptedRequest[];
  rejected: { name: string; reason: string }[];
  skippedDuplicates: number;
  flooded: boolean;
}

/** lstat-refuses links, requires a directory, returns its real path. */
function realDir(p: string, what: string): string {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(p);
  } catch {
    throw new AppError('NOT_FOUND', `${what} not found`);
  }
  if (st.isSymbolicLink()) throw new AppError('PATH_ESCAPE', `${what} is a symlink/junction (refused)`);
  if (!st.isDirectory()) throw new AppError('VALIDATION_FAILED', `${what} is not a directory`);
  return fs.realpathSync.native(p);
}

export type LedgerState = 'ACCEPTED' | 'DONE' | 'REJECTED';
export interface LedgerRecord {
  v: 1;
  requestId: string | null;
  requestDigest: string | null;
  kind: string | null;
  fileName: string;
  state: LedgerState;
  reason: string | null;
  updatedAt: string;
}
type NewRecord = Omit<LedgerRecord, 'v'>;

/**
 * Publisher-owned dedup/state store. One file per request named by sha256(requestId) (the agent never chooses a path),
 * created exclusively (temp `wx` + fsync + hard-link, which fails if the name exists) and updated atomically (temp `wx` +
 * fsync + rename). Pending requests also carry a `p-` marker so the pending count is a directory listing, not a re-read.
 */
export class InboxLedger {
  readonly dir: string;
  readonly maxRejectionRecords: number;
  private rejections: number;
  constructor(dir: string, opts: { maxRejectionRecords?: number } = {}) {
    fs.mkdirSync(dir, { recursive: true });
    this.dir = realDir(dir, 'inbox ledger dir');
    this.maxRejectionRecords = opts.maxRejectionRecords ?? 1024;
    this.rejections = fs.readdirSync(this.dir).filter((n) => n.startsWith('f-') || n.startsWith('x-')).length;
  }
  /** Re-checked before every write: a state dir swapped for a link would hand publisher state to someone else. */
  assertUsable(): void {
    if (!samePath(realDir(this.dir, 'inbox ledger dir'), this.dir)) throw new AppError('PATH_ESCAPE', 'inbox ledger dir moved (refused)');
  }
  private idHash(requestId: string): string {
    return sha256Hex(`wr.inbox.request-id\0${requestId}`);
  }
  get(requestId: string): LedgerRecord | null {
    const h = this.idHash(requestId);
    return readRecord(path.join(this.dir, `r-${h}.json`)) ?? readRecord(path.join(this.dir, `x-${h}.json`));
  }
  hasRejectedFile(fileKey: string): boolean {
    return fs.existsSync(path.join(this.dir, `f-${fileKey}.json`));
  }
  pendingCount(): number {
    return fs.readdirSync(this.dir).filter((n) => n.startsWith('p-')).length;
  }
  /** False when the id is already recorded (lost a race): the caller treats it as a duplicate. */
  accept(rec: NewRecord & { requestId: string }): boolean {
    const h = this.idHash(rec.requestId);
    const marker = path.join(this.dir, `p-${h}`);
    // Marker first: a crash between the two writes over-counts pending (safe), never under-counts.
    fs.closeSync(fs.openSync(marker, 'w', 0o600));
    if (this.createExclusive(`r-${h}.json`, rec)) return true;
    if (readRecord(path.join(this.dir, `r-${h}.json`))?.state !== 'ACCEPTED') fs.rmSync(marker, { force: true });
    return false;
  }
  /** Bounded: past maxRejectionRecords nothing more is written (the bad file is then merely re-parsed, still bounded). */
  recordRejection(fileKey: string, rec: NewRecord): void {
    if (this.rejections >= this.maxRejectionRecords) return;
    if (this.createExclusive(`f-${fileKey}.json`, rec)) this.rejections++;
    // A schema-valid request burns its id; `x-` never overwrites an existing `r-` record of a legitimate request.
    if (rec.requestId && !this.get(rec.requestId) && this.createExclusive(`x-${this.idHash(rec.requestId)}.json`, rec)) this.rejections++;
  }
  /** Executor finishes an ACCEPTED request: ACCEPTED -> DONE | REJECTED, atomically. */
  markDone(requestId: string, outcome: 'DONE' | 'REJECTED', opts: { reason?: string; nowIso?: string } = {}): LedgerRecord {
    if (!REQUEST_ID_RE.test(requestId)) throw new AppError('VALIDATION_FAILED', 'requestId is malformed');
    if (outcome !== 'DONE' && outcome !== 'REJECTED') throw new AppError('VALIDATION_FAILED', 'outcome must be DONE or REJECTED');
    const h = this.idHash(requestId);
    const file = path.join(this.dir, `r-${h}.json`);
    const cur = readRecord(file);
    if (!cur) throw new AppError('NOT_FOUND', 'inbox request not found');
    if (cur.state !== 'ACCEPTED') throw new AppError('ILLEGAL_TRANSITION', `inbox request is ${cur.state}`);
    const next: LedgerRecord = { ...cur, state: outcome, reason: opts.reason?.slice(0, 64) ?? null, updatedAt: opts.nowIso ?? new Date().toISOString() };
    this.assertUsable();
    renameRetry(this.writeTmp(next), file);
    fs.rmSync(path.join(this.dir, `p-${h}`), { force: true });
    return next;
  }
  private writeTmp(rec: object): string {
    const tmp = path.join(this.dir, `.tmp-${randomBytes(8).toString('hex')}`);
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeSync(fd, JSON.stringify(rec));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return tmp;
  }
  private createExclusive(name: string, rec: NewRecord): boolean {
    this.assertUsable();
    const tmp = this.writeTmp({ v: 1, ...rec });
    try {
      fs.linkSync(tmp, path.join(this.dir, name));
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw e;
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  }
}

function readRecord(file: string): LedgerRecord | null {
  let buf: Buffer;
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > MAX_RECORD_BYTES) throw new AppError('INTERNAL', 'inbox ledger record is not a plain bounded file');
    buf = fs.readFileSync(file);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
  const rec = JSON.parse(buf.toString('utf8')) as LedgerRecord;
  if (rec?.v !== 1) throw new AppError('INTERNAL', 'inbox ledger record is corrupt');
  return rec;
}

/** Open once, fstat the descriptor against the pre-open lstat (TOCTOU), read at most max+1 bytes. Returns a reason on refusal. */
function readPlainFile(p: string, lst: fs.BigIntStats, max: number): Buffer | string {
  if (lst.isSymbolicLink()) return 'LINK_REFUSED';
  if (!lst.isFile()) return 'NOT_REGULAR';
  if (lst.nlink > 1n) return 'LINK_REFUSED'; // a hard link could alias a file outside the inbox
  if (lst.size > BigInt(max)) return 'TOO_LARGE';
  if (!samePath(fs.realpathSync.native(p), p)) return 'LINK_REFUSED';
  const fd = fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const st = fs.fstatSync(fd, { bigint: true });
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino || st.size !== lst.size) return 'CHANGED_DURING_READ';
    const buf = Buffer.alloc(max + 1);
    let n = 0;
    while (n < buf.length) {
      const r = fs.readSync(fd, buf, n, buf.length - n, n);
      if (r <= 0) break;
      n += r;
    }
    return n > max ? 'TOO_LARGE' : buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * A6 (review finding 4): one bounded, link-free JSON file from the publisher inbox, with the same checks as inbox
 * requests (no symlink/junction/hard link, realpath inside, fstat == lstat, bounded read, depth pre-scan). The file
 * content is never echoed in a reason.
 */
export function readInboxJsonFile(dir: string, name: string, max: number, maxDepth = 32): { ok: true; value: unknown } | { ok: false; reason: string } {
  if (!/^[A-Za-z0-9_.-]{1,120}$/.test(name)) return { ok: false, reason: 'NAME_INVALID' };
  let dl: fs.Stats;
  try {
    dl = fs.lstatSync(dir);
  } catch {
    return { ok: false, reason: 'INBOX_MISSING' };
  }
  if (dl.isSymbolicLink() || !dl.isDirectory() || !samePath(fs.realpathSync.native(dir), dir)) return { ok: false, reason: 'INBOX_DIR_LINK_REFUSED' };
  const p = path.join(dir, name);
  let lst: fs.BigIntStats;
  try {
    lst = fs.lstatSync(p, { bigint: true });
  } catch {
    return { ok: false, reason: 'NOT_FOUND' };
  }
  let r: Buffer | string;
  try {
    r = readPlainFile(p, lst, max);
  } catch {
    return { ok: false, reason: 'READ_FAILED' };
  }
  if (typeof r === 'string') return { ok: false, reason: r };
  const text = r.toString('utf8');
  if (!depthWithin(text, maxDepth)) return { ok: false, reason: 'TOO_DEEP' };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, reason: 'JSON_INVALID' };
  }
}

/** Nesting pre-scan on the raw text so JSON.parse never sees a deep document. */
function depthWithin(text: string, max: number): boolean {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inStr) {
      if (esc) esc = false;
      else if (c === 92) esc = true;
      else if (c === 34) inStr = false;
    } else if (c === 34) inStr = true;
    else if (c === 123 || c === 91) {
      if (++depth > max) return false;
    } else if (c === 125 || c === 93) depth--;
  }
  return true;
}

function guardValue(v: unknown, depth: number, lim: InboxLimits): string | null {
  if (typeof v === 'string') return v.length > lim.maxStringLength ? 'STRING_TOO_LONG' : null;
  if (v === null || typeof v !== 'object') return null;
  if (depth > lim.maxJsonDepth) return 'JSON_TOO_DEEP';
  if (Array.isArray(v)) {
    for (const x of v) {
      const bad = guardValue(x, depth + 1, lim);
      if (bad) return bad;
    }
    return null;
  }
  for (const k of Object.keys(v)) {
    if (FORBIDDEN_KEYS.has(k)) return 'FORBIDDEN_KEY'; // JSON.parse makes these own props; refuse before any merge/spread
    if (k.length > lim.maxStringLength) return 'STRING_TOO_LONG';
    const bad = guardValue((v as Record<string, unknown>)[k], depth + 1, lim);
    if (bad) return bad;
  }
  return null;
}

function parseGuarded(buf: Buffer, lim: InboxLimits): { value: unknown } | string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf); // strips one leading BOM
  } catch {
    return 'JSON_INVALID';
  }
  if (!depthWithin(text, lim.maxJsonDepth)) return 'JSON_TOO_DEEP';
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return 'JSON_INVALID';
  }
  return guardValue(value, 1, lim) ?? { value };
}

const digestOk = (value: unknown, expected: string) => {
  try {
    return sha256Hex(canonicalJson(value)) === expected;
  } catch {
    return false;
  }
};

function ingestMedia(inbox: string, m: CanaryPayload['media'], spool: PublisherSpool, lim: InboxLimits): SpoolRef | string {
  if (m.bytes > lim.maxMediaBytes) return 'MEDIA_TOO_LARGE';
  const p = path.join(inbox, m.file); // m.file is a validated basename: cannot leave the inbox
  let st: fs.BigIntStats;
  try {
    st = fs.lstatSync(p, { bigint: true });
  } catch {
    return 'MEDIA_MISSING';
  }
  if (st.isSymbolicLink() || st.nlink > 1n) return 'LINK_REFUSED';
  if (!st.isFile()) return 'MEDIA_NOT_REGULAR';
  if (st.size !== BigInt(m.bytes)) return 'MEDIA_MISMATCH';
  try {
    // Spool re-checks link/realpath/root, pins the open file (TOCTOU), copies exclusively and verifies sha256 from the copy.
    return spool.ingest(p, { sha256: m.sha256, bytes: m.bytes }, [inbox]);
  } catch (e) {
    return e instanceof AppError && e.code === 'PATH_ESCAPE' ? 'LINK_REFUSED' : 'MEDIA_MISMATCH';
  }
}

/** One bounded pass over the inbox. Only inbox/ledger-level misconfiguration throws; a hostile file is reported, never thrown. */
/**
 * `select` (review P2-2): when given, a valid request it does not select is left untouched (not accepted, not counted,
 * not rejected), so agent-queued junk can never fill the pending quota of an owner command or be consumed by it.
 * `offerUnfinished`: a selected request already ACCEPTED but not finished (owner typo, Ctrl+C) is offered again instead
 * of being burnt as a duplicate. Only for an owner command that finishes or rejects what it is offered.
 */
export type InboxSelect = (r: { kind: keyof typeof INBOX_KIND_SCHEMAS; workspaceId: string; channelId: string; payload: unknown }) => boolean;
export function scanInbox(opts: { inboxDir: string; ledger: InboxLedger; spool: PublisherSpool; nowIso: string; limits?: Partial<InboxLimits>; select?: InboxSelect; offerUnfinished?: boolean }): ScanReport {
  const lim: InboxLimits = { ...INBOX_LIMITS, ...opts.limits };
  const { ledger, spool, nowIso } = opts;
  ledger.assertUsable();
  const inbox = realDir(opts.inboxDir, 'inbox dir');
  const report: ScanReport = { accepted: [], rejected: [], skippedDuplicates: 0, flooded: false };
  const names: string[] = [];
  const dir = fs.opendirSync(inbox);
  try {
    for (let e = dir.readSync(); e; e = dir.readSync()) {
      if (names.length >= lim.maxEntriesScanned) {
        report.flooded = true; // INBOX_FLOODED: process nothing rather than an attacker-chosen subset
        return report;
      }
      names.push(e.name);
    }
  } finally {
    dir.closeSync();
  }
  let pending = ledger.pendingCount();
  for (const name of names.sort()) {
    if (!name.endsWith('.request.json')) continue; // media and anything else is only ever read via a validated request
    const shown = name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 128);
    try {
      handle(name, shown);
    } catch {
      report.rejected.push({ name: shown, reason: 'INTERNAL_ERROR' });
    }
  }
  return report;

  function handle(name: string, shown: string): void {
    const p = path.join(inbox, name);
    let lst: fs.BigIntStats;
    try {
      lst = fs.lstatSync(p, { bigint: true });
    } catch {
      report.rejected.push({ name: shown, reason: 'VANISHED' });
      return;
    }
    const fileKey = sha256Hex(`${name}\0${lst.size}\0${lst.mtimeNs}\0${lst.ino}`);
    if (ledger.hasRejectedFile(fileKey)) return; // reported once already; never re-parsed
    const reject = (reason: string, id: Pick<LedgerRecord, 'requestId' | 'requestDigest' | 'kind'> | null = null, record = true) => {
      report.rejected.push({ name: shown, reason });
      if (record) ledger.recordRejection(fileKey, { requestId: null, requestDigest: null, kind: null, ...id, fileName: shown, state: 'REJECTED', reason, updatedAt: nowIso });
    };
    if (!isSafeInboxName(name, REQUEST_NAME_RE)) return reject('NAME_INVALID');
    const raw = readPlainFile(p, lst, lim.maxRequestBytes);
    if (typeof raw === 'string') return reject(raw);
    const parsed = parseGuarded(raw, lim);
    if (typeof parsed === 'string') return reject(parsed);
    const env = EnvelopeSchema.safeParse(parsed.value);
    if (!env.success) return reject('SCHEMA_INVALID');
    const { kind, payload: _p, ...head } = env.data;
    const pay = INBOX_KIND_SCHEMAS[kind].safeParse(env.data.payload);
    if (!pay.success) return reject('SCHEMA_INVALID');
    if (opts.select && !opts.select({ kind, workspaceId: head.workspaceId, channelId: head.channelId, payload: pay.data })) return;
    const requestDigest = sha256Hex(canonicalJson(parsed.value));
    const prior = ledger.get(head.requestId);
    const resume = !!opts.offerUnfinished && !!prior && prior.state === 'ACCEPTED' && prior.requestDigest === requestDigest;
    if (prior && !resume) {
      if (prior.requestDigest === requestDigest) report.skippedDuplicates++;
      else reject('REQUEST_ID_REUSED'); // replay/tamper: never touches the legitimate record
      return;
    }
    if (!resume && pending >= lim.maxPendingItems) return reject('PENDING_LIMIT', null, false); // transient: retried next scan
    const id = { requestId: head.requestId, requestDigest, kind };
    const base = { ...head, fileName: shown, requestDigest };
    let acc: AcceptedRequest;
    if (kind === 'BINDING_SUBMISSION') {
      const b = pay.data as BindingPayload;
      if (!digestOk(b.receipt, b.receiptSha256)) return reject('RECEIPT_DIGEST_MISMATCH', id);
      if (!digestOk(b.assetRights, b.assetRightsDigest)) return reject('ASSET_RIGHTS_DIGEST_MISMATCH', id);
      let media: SpoolRef | null = null;
      if (b.media) {
        const m = ingestMedia(inbox, b.media, spool, lim);
        if (typeof m === 'string') return reject(m, id);
        media = m;
      }
      acc = { ...base, kind, payload: b, media };
    } else if (kind === 'SLOT_RELEASE') {
      const r = pay.data as SlotReleasePayload;
      if (!digestOk(r.submission, r.submissionSha256)) return reject('SUBMISSION_DIGEST_MISMATCH', id);
      const media = ingestMedia(inbox, r.media, spool, lim);
      if (typeof media === 'string') return reject(media, id);
      acc = { ...base, kind, payload: r, media };
    } else {
      const c = pay.data as CanaryPayload;
      const media = ingestMedia(inbox, c.media, spool, lim);
      if (typeof media === 'string') return reject(media, id);
      acc = { ...base, kind, payload: c, media };
    }
    if (resume) {
      report.accepted.push(acc);
      return;
    }
    if (!ledger.accept({ ...id, fileName: shown, state: 'ACCEPTED', reason: null, updatedAt: nowIso })) {
      report.skippedDuplicates++;
      return;
    }
    pending++;
    report.accepted.push(acc);
  }
}
