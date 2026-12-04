import {
  A5TikTokMetaSchema,
  type A5DestinationMeta,
  type AdapterResult,
  type CapabilityRecord,
  type MasterRef,
  type PreparedPublish,
  type PublishContext,
  type PublisherAdapter,
  type PublishTransport,
} from '@wr/contracts';
import { capabilitiesFor, LIMITS } from './capabilities.ts';
import { CANCEL_UNSUPPORTED_REASON } from './youtube.ts';

/**
 * TikTok is MANUAL-ONLY in A5. Direct Post needs an audited app plus a per-post creator consent UI; unaudited clients
 * can only post SELF_ONLY. There is no compliant free automated path, so this adapter never calls the transport and
 * never reports success: the owner posts from the manual export package and records the result (OWNER_REPORTED).
 */
export const TIKTOK_MANUAL_REASON =
  'TikTok Direct Post requires an audited app and a per-post creator consent UI (unaudited = SELF_ONLY); no compliant free automated path. Use the manual export package.';

export class TikTokAdapter implements PublisherAdapter {
  readonly platform = 'tiktok' as const;

  capabilities(): CapabilityRecord[] {
    return capabilitiesFor('tiktok');
  }

  validate(meta: A5DestinationMeta, master: MasterRef): string[] {
    if (meta.platform !== 'tiktok') return ['WRONG_PLATFORM'];
    if (!A5TikTokMetaSchema.safeParse(meta).success) return ['SCHEMA_INVALID:tiktok'];
    const out: string[] = [];
    if (master.durationSec > LIMITS.tiktok.maxDurationSec) out.push('DURATION_TOO_LONG:tiktok');
    if (master.width > master.height) out.push('ASPECT_NOT_VERTICAL:tiktok');
    if (meta.caption.length > LIMITS.tiktok.captionMaxChars) out.push('CAPTION_TOO_LONG:tiktok');
    if (meta.coverTimestampMs > master.durationSec * 1000) out.push('COVER_OUT_OF_RANGE:tiktok');
    return out;
  }

  prepare(_meta: A5DestinationMeta, _ctx: PublishContext): PreparedPublish | { kind: 'MANUAL_REQUIRED'; reason: string } {
    return { kind: 'MANUAL_REQUIRED', reason: TIKTOK_MANUAL_REASON };
  }

  identity(_t: PublishTransport, _ctx: PublishContext): AdapterResult {
    return { kind: 'MANUAL_REQUIRED', reason: TIKTOK_MANUAL_REASON };
  }

  initiate(_t: PublishTransport, _p: PreparedPublish, _ctx: PublishContext): AdapterResult {
    return { kind: 'MANUAL_REQUIRED', reason: TIKTOK_MANUAL_REASON };
  }

  status(_t: PublishTransport, _remoteId: string, _ctx: PublishContext): AdapterResult {
    return { kind: 'UNSUPPORTED', reason: 'no remote readback for a manual TikTok post; the owner record is OWNER_REPORTED' };
  }

  findByMarker(_t: PublishTransport, _ctx: PublishContext): { kind: 'UNSUPPORTED'; reason: string } {
    return { kind: 'UNSUPPORTED', reason: 'no automated TikTok access in A5' };
  }

  cancel(_t: PublishTransport, _remoteId: string, _ctx: PublishContext): AdapterResult {
    return { kind: 'UNSUPPORTED', reason: CANCEL_UNSUPPORTED_REASON };
  }
}
