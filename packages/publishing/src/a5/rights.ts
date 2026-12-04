import { digest } from '@wr/contracts';

/**
 * WR-01.A5.R1 CR-A5-13: release rights bound to the ACTUAL A4 asset receipts, the exact master and the human playback.
 * The snapshot is produced from the A4 rights store (ProductionService.a5RightsSnapshot); this module only judges it.
 * Anything not provably CLEARED (missing receipt, pending code/GSAP or font receipt, restricted, unknown) is UNKNOWN and
 * blocks; a revoked/expired/broken-supersession receipt is REVOKED and blocks.
 */
export interface A5RightsReceipt {
  receiptId: string;
  kind: string;
  /** Effective status at evaluation time (A4 effectiveRights: CLEARED, PENDING, RESTRICTED, UNKNOWN, REVOKED, EXPIRED, SUPERSEDE_INVALID). */
  status: string;
  fileSha256: string | null;
}
export interface A5RightsSnapshot {
  contentId: string;
  /** Master the A4 production actually rendered (must equal the approved master). */
  masterSha256: string;
  receipts: A5RightsReceipt[];
  /** A4 release reasons that keep rights pending (e.g. ASSET_x_NO_RECEIPT, DEMO_RECEIPT_REQUIRED). */
  pending: string[];
}
export type A5RightsProvider = (contentId: string) => A5RightsSnapshot | null;
export interface A5RightsAttestation {
  digest: string;
  status: 'CLEARED' | 'UNKNOWN' | 'REVOKED';
  problems: string[];
  binding: { contentId: string; masterSha256: string; humanPlaybackDigest: string };
}

const BAD = new Set(['REVOKED', 'EXPIRED', 'SUPERSEDE_INVALID']);

export function rightsAttestation(snap: A5RightsSnapshot | null, binding: { contentId: string; masterSha256: string; humanPlaybackDigest: string }): A5RightsAttestation {
  if (!snap) return { digest: '', status: 'UNKNOWN', problems: ['RIGHTS_SNAPSHOT_MISSING'], binding };
  const problems: string[] = [];
  if (snap.contentId !== binding.contentId) problems.push('RIGHTS_WRONG_CONTENT');
  if (snap.masterSha256 !== binding.masterSha256) problems.push('RIGHTS_NOT_FOR_THIS_MASTER');
  if (snap.receipts.length === 0) problems.push('RIGHTS_NO_ASSET_RECEIPTS');
  for (const r of snap.receipts) if (r.status !== 'CLEARED') problems.push(`RECEIPT_${r.receiptId}_${r.status}`);
  problems.push(...snap.pending);
  const receipts = [...snap.receipts].sort((a, b) => (a.receiptId < b.receiptId ? -1 : a.receiptId > b.receiptId ? 1 : 0));
  const d = digest({ v: 'wr.a5-rights/1', contentId: snap.contentId, masterSha256: snap.masterSha256, humanPlaybackDigest: binding.humanPlaybackDigest, receipts, pending: [...snap.pending].sort() });
  const status = snap.receipts.some((r) => BAD.has(r.status)) ? 'REVOKED' : problems.length ? 'UNKNOWN' : 'CLEARED';
  // binding reports what the SNAPSHOT is for (not an echo of the request), so the dispatch gate can compare it to the approval
  return { digest: d, status, problems: [...new Set(problems)].sort(), binding: { contentId: snap.contentId, masterSha256: snap.masterSha256, humanPlaybackDigest: binding.humanPlaybackDigest } };
}
