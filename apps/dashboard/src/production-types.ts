/** Response shapes of the WR-01.A4 production routes (apps/server/src/http.ts -> ProductionService). Read-only mirror. */

export const PRODUCTION_STAGES = ['PREPARE', 'SCRIPT', 'STORYBOARD', 'ASSETS', 'VALIDATE', 'RENDER', 'TECH_QA', 'CONTENT_QA', 'REVIEW_READY'] as const;

export interface ProductionStageView {
  stage: string;
  job: { id: string; state: string; reason: string | null; attempts: number; maxAttempts: number; fence: number } | null;
  accepted: { receiptId: string; inputDigest: string; outputDigest: string; attemptFence: number; artifactIds: string[]; endedAt: string; detail: Record<string, unknown> } | null;
}

export interface ProductionMaster {
  id: string;
  contentId: string;
  version: number;
  sha256: string;
  bytes: number;
  label: 'SIMULATED' | 'FIXTURE' | 'REAL';
  createdAt: string;
}

export interface ProductionRelease {
  state: string;
  techQa: string;
  contentQa: string;
  rightsPending: string[];
  flags: Record<string, boolean>;
  publishing: string;
}

export interface ProductionStatus {
  requestId: string;
  channelId: string;
  mode: 'PLANNER' | 'ISOLATED_PILOT';
  contentKey: string;
  digest: string;
  status: 'CREATED' | 'ACTIVE' | 'HELD' | 'CANCELLED';
  heldReasons: string[];
  runId: string | null;
  createdAt: string;
  label: { engine: 'NATIVE' | 'FIXTURE'; creative: string; publishing: string };
  gate:
    | { mode: 'PLANNER'; planRef?: { planId: string; version: number; slotId: string; authorizationId: string }; problems: string[] }
    | { mode: 'ISOLATED_PILOT'; pilotChannel: boolean; pilotAuth?: { grantedBy: string; scope: string; note?: string } };
  stages: ProductionStageView[];
  release: ProductionRelease;
  master: ProductionMaster | null;
}

export interface ProductionStageReceipt {
  receiptId: string;
  stage: string;
  jobId: string;
  attemptFence: number;
  inputDigest: string;
  outputDigest: string;
  artifactIds: string[];
  engineVersion: string;
  outcome: string;
  accepted: boolean;
  startedAt: string;
  endedAt: string;
  invalidatedAt: string | null;
  invalidatedReason: string | null;
  detail: Record<string, unknown>;
}

export interface ProductionAssetReceipt {
  receiptId: string;
  kind: string;
  source: string;
  license: string;
  status: 'CLEARED' | 'UNKNOWN' | 'RESTRICTED';
  verifiedBy: string;
}

export interface ProductionReceipts {
  stage: ProductionStageReceipt[];
  assets: ProductionAssetReceipt[];
  humanReview: { verdict: 'PASS' | 'FAIL'; notes: string; reviewedAt?: string } | null;
}

export interface ProductionArtifact {
  artifactId: string;
  contentId: string;
  version: number;
  kind: string;
  file: string;
  sha256: string;
  bytes: number;
  label: string;
  createdAt: string;
  mediaType: 'video/mp4' | 'image/jpeg' | null;
}
