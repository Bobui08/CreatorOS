import { z } from 'zod';
import { Id, IsoInstant, Platform, Sha256 } from './schemas.ts';
import type { IntentState } from './states.ts';

/**
 * WR-01.A5 publishing contracts (frozen before parallel work; docs/wr-01/a5/PUBLISHING_CONTRACT_AND_CANARY_PLAN.md).
 * Everything here is transport-neutral. A5 has NO live transport: every adapter runs behind a deny-by-default live gate
 * and a fixture transport that never touches the network.
 */
const Text = (max: number) => z.string().max(max);

// ---------- capability evidence (S3) ----------
export const EVIDENCE_LEVELS = ['DOC_VERIFIED', 'FIXTURE_VERIFIED', 'LIVE_READ_VERIFIED', 'LIVE_WRITE_VERIFIED', 'BLOCKED', 'UNSUPPORTED', 'UNKNOWN'] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];
export const CapabilityRecordSchema = z
  .object({
    provider: z.enum(['youtube', 'facebook', 'tiktok', 'composio']),
    id: z.string().regex(/^[a-z0-9-]{2,64}$/),
    claim: Text(300),
    value: z.union([z.string().max(300), z.number(), z.boolean(), z.null()]),
    level: z.enum(EVIDENCE_LEVELS),
    url: Text(400),
    accessedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();
export type CapabilityRecord = z.infer<typeof CapabilityRecordSchema>;

// ---------- disclosures and metadata manifest (S2) ----------
/** Disclosures are explicit facts from the brief/rights receipts; never inferred from hashtags. */
export const DisclosureSchema = z.object({ syntheticMedia: z.boolean(), affiliate: z.boolean(), paidPromotion: z.boolean() }).strict();
export type Disclosure = z.infer<typeof DisclosureSchema>;
/** How a destination carries one disclosure. UNSUPPORTED for a REQUIRED disclosure blocks the destination. */
export const DisclosureCarrier = z.enum(['API_FIELD', 'CAPTION_TEXT', 'MANUAL_TOGGLE', 'UNSUPPORTED']);

export const A5YouTubeMetaSchema = z
  .object({
    platform: z.literal('youtube'),
    title: Text(100).min(1),
    description: Text(5000),
    tags: z.array(Text(100)).max(30),
    categoryId: z.string().regex(/^\d{1,3}$/),
    defaultLanguage: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
    containsSyntheticMedia: z.boolean(),
    /** A5.R1 CR-A5-16: declared per content (CreativeInput.madeForKids), never a global literal. */
    selfDeclaredMadeForKids: z.boolean(),
    /** A5 never sets public directly. publishAt (private -> public at that instant) is the only path to public. */
    privacyStatus: z.literal('private'),
    publishAtUtc: IsoInstant.nullable(),
  })
  .strict();
export const A5FacebookMetaSchema = z
  .object({
    platform: z.literal('facebook'),
    /** Reels description (caption). Disclosures that have no API field are carried as caption text. */
    description: Text(2200).min(1),
    /** Page id the Reel is published to (Pages only, never a personal profile). */
    pageId: z.string().regex(/^\d{5,25}$/),
    scheduledPublishTimeUtc: IsoInstant.nullable(),
  })
  .strict();
export const A5TikTokMetaSchema = z
  .object({
    platform: z.literal('tiktok'),
    caption: Text(2200).min(1),
    hashtags: z.array(z.string().regex(/^#[A-Za-z0-9_]{1,50}$/)).max(10),
    coverTimestampMs: z.number().int().nonnegative(),
    /** Creator-specific choices are made by the owner in TikTok at post time (no default privacy): null here. */
    privacyLevel: z.null(),
    disclosure: z.object({ aiGenerated: z.boolean(), brandedContent: z.boolean(), yourBrand: z.boolean() }).strict(),
    suggestedPublishUtc: IsoInstant.nullable(),
  })
  .strict();
export const A5DestinationMetaSchema = z.discriminatedUnion('platform', [A5YouTubeMetaSchema, A5FacebookMetaSchema, A5TikTokMetaSchema]);
export type A5DestinationMeta = z.infer<typeof A5DestinationMetaSchema>;

export const MasterRefSchema = z
  .object({
    contentId: Id,
    revision: z.number().int().positive(),
    sha256: Sha256,
    bytes: z.number().int().positive(),
    durationSec: z.number().positive(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    /** REAL masters need owner human-playback evidence for this exact sha256 before any release approval. */
    label: z.enum(['FIXTURE', 'REAL_RENDER']),
  })
  .strict();
export type MasterRef = z.infer<typeof MasterRefSchema>;

export const MetadataManifestSchema = z
  .object({
    schemaVersion: z.literal('wr.metadata-manifest/1'),
    workspaceId: Id,
    channelId: Id,
    locale: z.string().regex(/^[a-z]{2}-[A-Z]{2}$/),
    timezone: Text(64).min(1),
    master: MasterRefSchema,
    disclosure: DisclosureSchema,
    /** Per destination: the metadata and its digest (digest = digest(meta)). */
    destinations: z.array(z.object({ meta: A5DestinationMetaSchema, metaDigest: Sha256 }).strict()).min(1).max(3),
    /** Cache key of the (optional) creative bundle the text came from; FIXTURE when no AI was used. */
    creativeSource: z.object({ kind: z.enum(['FIXTURE', 'OWNER_EDIT', 'CACHED_BUNDLE']), key: Sha256 }).strict(),
  })
  .strict();
export type MetadataManifest = z.infer<typeof MetadataManifestSchema>;

// ---------- release approval (S1): owner-only, bound to the exact manifest ----------
export const ReleaseApprovalScopeSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    contentId: Id,
    contentRevision: z.number().int().positive(),
    destination: Platform,
    accountId: Id,
    /** Remote identity the account must read back as (YouTube channel id, Facebook Page id). */
    destinationExternalId: Text(64).min(1),
    masterSha256: Sha256,
    masterBytes: z.number().int().positive(),
    metadataDigest: Sha256,
    manifestDigest: Sha256,
    rightsDigest: Sha256,
    disclosure: DisclosureSchema,
    scheduleUtc: IsoInstant.nullable(),
    timezone: Text(64).min(1),
    planAuthorizationId: Id,
    humanPlaybackDigest: Sha256,
    approvalScope: z.literal('SINGLE_POST'),
    /** A5: only FIXTURE dispatch exists; a LIVE approval is refused by the live gate regardless. */
    mode: z.enum(['FIXTURE', 'LIVE']),
  })
  .strict();
export type ReleaseApprovalScope = z.infer<typeof ReleaseApprovalScopeSchema>;
export const ReleaseApprovalSchema = z
  .object({
    id: Id,
    scope: ReleaseApprovalScopeSchema,
    scopeDigest: Sha256,
    seal: Sha256,
    actor: z.literal('owner'),
    approvedAt: IsoInstant,
    expiresAt: IsoInstant,
  })
  .strict();
export type ReleaseApproval = z.infer<typeof ReleaseApprovalSchema>;
export const HumanPlaybackSchema = z
  .object({ masterSha256: Sha256, statement: Text(500).min(1), recordedAt: IsoInstant, seal: Sha256 })
  .strict();
export type HumanPlayback = z.infer<typeof HumanPlaybackSchema>;

// ---------- adapter contract (S4-S6) ----------
export type TransportRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Stable operation id, e.g. 'youtube.videos.insert'. The fixture transport keys its scripted responses on it. */
  op: string;
  url: string;
  query?: Record<string, string>;
  body?: unknown;
  /** Upload bytes come only from the verified publisher spool. */
  file?: { spoolPath: string; sha256: string; bytes: number };
};
/**
 * A5.R1 CR-A5-08: an already-open, verified spool handle. The transport streams `chunks()` (hash-while-send) and checks
 * `result()` after the last byte; a mismatch after bytes left is AMBIGUOUS (never a retry). The path is never re-opened.
 */
export interface VerifiedUpload {
  readonly sha256: string;
  readonly bytes: number;
  chunks(): Iterable<Uint8Array>;
  /** Hash and size of the bytes actually streamed so far (call after the last chunk). */
  result(): { sha256: string; bytes: number };
}
export interface TransportCtx {
  credentialRef: string;
  /** Present only for the request that carries `file`. */
  upload?: VerifiedUpload;
}
export type TransportResult =
  | { kind: 'RESPONSE'; status: number; headers: Record<string, string>; body: unknown }
  /** Definitely not sent (DNS/connect refused before any byte). */
  | { kind: 'NOT_SENT'; reason: string }
  /** Sent, outcome unknown (timeout/reset after send). Never blind-retried. */
  | { kind: 'AMBIGUOUS'; reason: string };
export interface PublishTransport {
  readonly kind: 'fixture' | 'live';
  send(req: TransportRequest, ctx: TransportCtx): TransportResult;
}

export type RemoteStatus = 'PROCESSING' | 'SCHEDULED' | 'PUBLISHED' | 'PRIVATE' | 'FAILED' | 'NOT_FOUND';
export type AdapterResult =
  | { kind: 'ACCEPTED'; remoteId: string; operationToken?: string }
  | { kind: 'REMOTE'; remoteId: string; status: RemoteStatus; scheduledForUtc: string | null; privacy: string | null; marker: string | null; detail?: string }
  | { kind: 'AMBIGUOUS'; reason: string; remoteId?: string }
  | { kind: 'RETRYABLE'; reason: string; retryAfterMs: number | null }
  | { kind: 'AUTH_REQUIRED'; reason: string }
  | { kind: 'BLOCKED'; reason: string }
  | { kind: 'MANUAL_REQUIRED'; reason: string }
  | { kind: 'UNSUPPORTED'; reason: string };

export interface PreparedPublish {
  platform: Platform;
  /** Exact requests that would be sent (no credentials). Digest is part of the canary plan. */
  requests: TransportRequest[];
  requestDigest: string;
  marker: string;
}
export interface PublishContext {
  accountId: string;
  destinationExternalId: string;
  credentialRef: string;
  marker: string;
  spool: { path: string; sha256: string; bytes: number };
  /** A5.R1 CR-A5-08: verified open handle for the upload request (set by the dispatcher, never by the adapter). */
  upload?: VerifiedUpload;
  /** A5.R1 CR-A5-15: durable send journal (redacted session URI, early id) written before the next network step. */
  journal?: (e: SendJournalEvent) => void;
}
export type SendJournalEvent =
  | { kind: 'INIT_SENT'; op: string }
  | { kind: 'SESSION_OPENED'; sessionRedacted: string; sessionDigest: string }
  | { kind: 'BYTES_SENT'; sha256: string; bytes: number; hashMatches: boolean }
  | { kind: 'REMOTE_ID'; remoteId: string };
export interface PublisherAdapter {
  readonly platform: Platform;
  capabilities(): CapabilityRecord[];
  /** Pure: metadata + master constraints. Empty list = valid. */
  validate(meta: A5DestinationMeta, master: MasterRef): string[];
  prepare(meta: A5DestinationMeta, ctx: PublishContext): PreparedPublish | { kind: 'MANUAL_REQUIRED' | 'UNSUPPORTED' | 'BLOCKED'; reason: string };
  /** Account identity readback; must equal the approved destinationExternalId. */
  identity(t: PublishTransport, ctx: PublishContext): AdapterResult | { kind: 'IDENTITY'; externalId: string };
  initiate(t: PublishTransport, p: PreparedPublish, ctx: PublishContext): AdapterResult;
  status(t: PublishTransport, remoteId: string, ctx: PublishContext): AdapterResult;
  /** Find objects created with this marker (only where the platform can prove it); otherwise UNSUPPORTED. */
  findByMarker(t: PublishTransport, ctx: PublishContext): AdapterResult[] | { kind: 'UNSUPPORTED'; reason: string };
  /** Remote cancel. Destructive remote actions are UNSUPPORTED in A5 (owner-only, separate approval). */
  cancel(t: PublishTransport, remoteId: string, ctx: PublishContext): AdapterResult;
}

// ---------- A5 destination states (ADR-A5-01: projection over the A1 intent machine, no migration) ----------
export const A5_STATES = [
  'DRAFT', 'VALIDATED', 'APPROVED', 'READY', 'UPLOAD_IN_PROGRESS', 'PROCESSING', 'SCHEDULED_CONFIRMED', 'PUBLISHED_CONFIRMED',
  'RETRYABLE', 'UNKNOWN_REMOTE_STATE', 'MANUAL_REQUIRED', 'BLOCKED', 'CANCEL_REQUESTED', 'CANCELLED_CONFIRMED',
] as const;
export type A5State = (typeof A5_STATES)[number];
export type A5Evidence = 'REMOTE_VERIFIED' | 'OWNER_REPORTED' | 'LOCAL_ONLY' | 'FIXTURE';
export interface A5Projection {
  state: A5State;
  evidence: A5Evidence;
  from: IntentState | 'NO_INTENT';
}
