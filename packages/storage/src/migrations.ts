import { AppError, sha256Hex } from '@wr/contracts';
import type { Db } from './db.ts';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

const appendOnly = (t: string) => `
CREATE TRIGGER ${t}_no_update BEFORE UPDATE ON ${t} BEGIN SELECT RAISE(ABORT, '${t} is append-only'); END;
CREATE TRIGGER ${t}_no_delete BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT, '${t} is append-only'); END;`;

/** v1: base schema. Every content-scoped table carries (workspace_id, channel_id) with composite FKs (F-18). */
const M0001 = `
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 64),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

-- Host-level (not channel content). One row per database.
CREATE TABLE host_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  host_id TEXT NOT NULL,
  activation_state TEXT NOT NULL CHECK (activation_state IN ('ACTIVE','DEACTIVATED','IMPORTED_PENDING_RECONCILE')),
  deactivated_at TEXT,
  deactivation_evidence TEXT,
  emergency_stop INTEGER NOT NULL DEFAULT 0 CHECK (emergency_stop IN (0,1)),
  emergency_reason TEXT,
  global_pause INTEGER NOT NULL DEFAULT 0 CHECK (global_pause IN (0,1)),
  live_publishing INTEGER NOT NULL DEFAULT 0 CHECK (live_publishing = 0),
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE channels (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  handle TEXT,
  locale TEXT NOT NULL,
  target_geo TEXT NOT NULL,
  target_age TEXT,
  niche TEXT NOT NULL,
  timezone TEXT NOT NULL,
  display_zones TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','ARCHIVED')),
  brand_revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, id)
) STRICT;

CREATE TABLE accounts (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('youtube','facebook','tiktok')),
  display_name TEXT NOT NULL,
  external_id TEXT,
  verification TEXT NOT NULL CHECK (verification IN ('UNVERIFIED','FIXTURE')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id),
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id)
) STRICT;

CREATE TABLE brand_revisions (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  profile_json TEXT NOT NULL,
  digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, revision),
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id)
) STRICT;
${appendOnly('brand_revisions')}

CREATE TABLE plans (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  body_json TEXT NOT NULL,
  digest TEXT NOT NULL,
  proposed_by TEXT NOT NULL CHECK (proposed_by IN ('owner','agent','mcp','system')),
  status TEXT NOT NULL CHECK (status IN ('PROPOSED','SUPERSEDED')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, plan_id, version),
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id)
) STRICT;
CREATE TRIGGER plans_immutable BEFORE UPDATE OF body_json, digest, plan_id, version, workspace_id, channel_id, proposed_by ON plans
BEGIN SELECT RAISE(ABORT, 'plan versions are immutable'); END;
CREATE TRIGGER plans_no_delete BEFORE DELETE ON plans BEGIN SELECT RAISE(ABORT, 'plans are append-only'); END;

CREATE TABLE authorizations (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  plan_version INTEGER NOT NULL,
  scope_json TEXT NOT NULL,
  scope_digest TEXT NOT NULL,
  seal TEXT NOT NULL,
  actor TEXT NOT NULL CHECK (actor = 'owner'),
  status TEXT NOT NULL CHECK (status IN ('APPROVED','REVOKED')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  PRIMARY KEY (workspace_id, channel_id, id),
  FOREIGN KEY (workspace_id, channel_id, plan_id, plan_version) REFERENCES plans(workspace_id, channel_id, plan_id, version)
) STRICT;
CREATE TRIGGER authorizations_immutable BEFORE UPDATE OF scope_json, scope_digest, seal, plan_id, plan_version, actor, expires_at, created_at, workspace_id, channel_id, id ON authorizations
BEGIN SELECT RAISE(ABORT, 'authorizations are immutable'); END;
CREATE TRIGGER authorizations_revoke_only BEFORE UPDATE OF status ON authorizations
WHEN NOT (OLD.status = 'APPROVED' AND NEW.status = 'REVOKED')
BEGIN SELECT RAISE(ABORT, 'authorization status may only go APPROVED -> REVOKED'); END;
CREATE TRIGGER authorizations_no_delete BEFORE DELETE ON authorizations BEGIN SELECT RAISE(ABORT, 'authorizations are append-only'); END;

CREATE TABLE runs (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  plan_version INTEGER NOT NULL,
  authorization_id TEXT,
  slot_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode = 'SIMULATION'),
  scenario_json TEXT NOT NULL,
  include_publish INTEGER NOT NULL CHECK (include_publish IN (0,1)),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id),
  FOREIGN KEY (workspace_id, channel_id, plan_id, plan_version) REFERENCES plans(workspace_id, channel_id, plan_id, version),
  FOREIGN KEY (workspace_id, channel_id, authorization_id) REFERENCES authorizations(workspace_id, channel_id, id)
) STRICT;

CREATE TABLE jobs (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  destination TEXT CHECK (destination IS NULL OR destination IN ('youtube','facebook','tiktok')),
  payload_json TEXT NOT NULL,
  state TEXT NOT NULL,
  reason TEXT,
  error_class TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL CHECK (max_attempts BETWEEN 1 AND 50),
  fence INTEGER NOT NULL DEFAULT 0,
  lease_owner TEXT,
  lease_expires_at TEXT,
  next_run_at TEXT NOT NULL,
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  side_effect INTEGER NOT NULL DEFAULT 0 CHECK (side_effect IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id),
  FOREIGN KEY (workspace_id, channel_id, run_id) REFERENCES runs(workspace_id, channel_id, id)
) STRICT;
CREATE INDEX jobs_claim ON jobs(state, next_run_at);
CREATE INDEX jobs_run ON jobs(workspace_id, channel_id, run_id);

CREATE TABLE job_deps (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  dep_id TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, job_id, dep_id),
  FOREIGN KEY (workspace_id, channel_id, job_id) REFERENCES jobs(workspace_id, channel_id, id),
  FOREIGN KEY (workspace_id, channel_id, dep_id) REFERENCES jobs(workspace_id, channel_id, id)
) STRICT;

CREATE TABLE attempts (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  fence INTEGER NOT NULL,
  worker TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  outcome TEXT,
  detail TEXT,
  PRIMARY KEY (workspace_id, channel_id, job_id, fence),
  FOREIGN KEY (workspace_id, channel_id, job_id) REFERENCES jobs(workspace_id, channel_id, id)
) STRICT;

CREATE TABLE checkpoints (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_digest TEXT NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('DISPATCHED','ADOPTED','TERMINAL')),
  terminal_status TEXT,
  terminal_reason TEXT,
  adopted_json TEXT,
  job_fence INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, task_id),
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id)
) STRICT;

CREATE TABLE agent_attempts (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  provider TEXT NOT NULL,
  job_fence INTEGER NOT NULL,
  error_class TEXT,
  outcome TEXT NOT NULL,
  usage_json TEXT NOT NULL,
  exit_code INTEGER,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, task_id, seq),
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id)
) STRICT;
${appendOnly('agent_attempts')}

CREATE TABLE provider_state (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  provider TEXT NOT NULL CHECK (provider IN ('claude','antigravity','codex')),
  circuit TEXT NOT NULL CHECK (circuit IN ('CLOSED','OPEN')),
  reason TEXT,
  opened_at TEXT,
  cooldown_until TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, provider)
) STRICT;

CREATE TABLE artifacts (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  id TEXT NOT NULL,
  content_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  kind TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  label TEXT NOT NULL CHECK (label IN ('SIMULATED','FIXTURE','REAL')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id),
  UNIQUE (workspace_id, channel_id, rel_path),
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id)
) STRICT;
${appendOnly('artifacts')}

CREATE TABLE releases (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  content_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  body_json TEXT NOT NULL,
  digest TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, content_id, version),
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id)
) STRICT;
${appendOnly('releases')}

CREATE TABLE publish_intents (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  id TEXT NOT NULL,
  content_id TEXT NOT NULL,
  destination TEXT NOT NULL CHECK (destination IN ('youtube','facebook','tiktok')),
  account_id TEXT NOT NULL,
  slot_id TEXT NOT NULL,
  version_hash TEXT NOT NULL,
  version_rev INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL,
  marker TEXT,
  remote_id TEXT,
  remote_scheduled_for TEXT,
  attempt_fence INTEGER,
  reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id),
  UNIQUE (workspace_id, channel_id, destination, account_id, content_id, slot_id),
  FOREIGN KEY (workspace_id, channel_id, account_id) REFERENCES accounts(workspace_id, channel_id, id)
) STRICT;
CREATE TRIGGER intents_identity_immutable BEFORE UPDATE OF workspace_id, channel_id, id, content_id, destination, account_id, slot_id ON publish_intents
BEGIN SELECT RAISE(ABORT, 'publish identity is immutable'); END;
-- F-11: the version hash changes only through an explicit re-gate (rev + 1) and never after a remote effect may exist.
CREATE TRIGGER intents_version_regate BEFORE UPDATE OF version_hash, version_rev ON publish_intents
WHEN NOT (NEW.version_rev = OLD.version_rev + 1 AND NEW.version_hash <> OLD.version_hash AND OLD.state IN ('LOCAL_QUEUED','BLOCKED','MISSED_SCHEDULE') AND OLD.remote_id IS NULL)
BEGIN SELECT RAISE(ABORT, 'version change requires an explicit re-gate before any remote effect'); END;

CREATE TABLE receipts (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  id TEXT NOT NULL,
  effect_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  job_id TEXT,
  intent_id TEXT,
  body_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id),
  FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id),
  FOREIGN KEY (workspace_id, channel_id, job_id) REFERENCES jobs(workspace_id, channel_id, id),
  FOREIGN KEY (workspace_id, channel_id, intent_id) REFERENCES publish_intents(workspace_id, channel_id, id)
) STRICT;
${appendOnly('receipts')}

-- SIMULATED remote platform state. Deliberately NON-idempotent: every upload call inserts a new object (CR-07).
CREATE TABLE sim_remote_objects (
  remote_id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  marker TEXT,
  scheduled_for TEXT,
  status TEXT NOT NULL,
  visible_at TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE audit_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL,
  channel_id TEXT,
  actor TEXT NOT NULL CHECK (actor IN ('owner','agent','mcp','worker','system')),
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  detail_json TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
${appendOnly('audit_events')}

CREATE TABLE budget_ledger (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  provider TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('RESERVATION','REPORTED','VIOLATION')),
  usage_status TEXT NOT NULL CHECK (usage_status IN ('REPORTED','UNKNOWN')),
  amount_usd REAL,
  task_id TEXT,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, id)
) STRICT;
${appendOnly('budget_ledger')}

CREATE TABLE metric_snapshots (
  workspace_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  id TEXT NOT NULL,
  identity_key TEXT NOT NULL,
  platform TEXT NOT NULL,
  account_id TEXT NOT NULL,
  content_id TEXT,
  metric TEXT NOT NULL,
  definition TEXT NOT NULL,
  value REAL,
  reason TEXT,
  dimension TEXT NOT NULL CHECK (dimension IN ('total','country','ageGender')),
  dimension_value TEXT,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  source TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  CHECK ((value IS NULL) <> (reason IS NULL)),
  PRIMARY KEY (workspace_id, channel_id, id),
  UNIQUE (workspace_id, channel_id, identity_key),
  FOREIGN KEY (workspace_id, channel_id, account_id) REFERENCES accounts(workspace_id, channel_id, id)
) STRICT;
`;

/** v2: operational tables added after v1 (lets A1-T04 prove migration of an existing v1 fixture DB). */
const M0002 = `
ALTER TABLE channels ADD COLUMN paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0,1));
CREATE TABLE alerts (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  acknowledged_at TEXT,
  PRIMARY KEY (workspace_id, id)
) STRICT;
CREATE TABLE settings (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, key)
) STRICT;
CREATE TABLE sim_calls (
  platform TEXT NOT NULL,
  marker TEXT NOT NULL,
  calls INTEGER NOT NULL,
  PRIMARY KEY (platform, marker)
) STRICT;
CREATE TABLE capability_snapshots (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  provider TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, provider, created_at)
) STRICT;
`;

/**
 * v3 (WR-01.A2): market intelligence. Every table is channel-scoped with a composite FK to channels (F-18).
 * Observations, evidence, runs, candidates and reviews are append-only (corrections = new row with `supersedes`).
 * Import receipts allow only forward status transitions; a payload (schema+sha256) can be COMMITTED once per channel.
 */
const CH_FK = 'FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id)';
const M0003 = `
CREATE TABLE research_profiles (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision > 0),
  body_json TEXT NOT NULL, digest TEXT NOT NULL, data_class TEXT NOT NULL CHECK (data_class IN ('FIXTURE','REAL')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, revision), ${CH_FK}
) STRICT;
${appendOnly('research_profiles')}
CREATE TABLE research_imports (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL,
  schema_id TEXT NOT NULL, source_id TEXT NOT NULL, evidence_class TEXT NOT NULL, content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64),
  bytes INTEGER NOT NULL CHECK (bytes >= 0), staged_rel TEXT NOT NULL,
  rows_total INTEGER NOT NULL, rows_valid INTEGER NOT NULL, rows_rejected INTEGER NOT NULL, errors_json TEXT NOT NULL,
  partial_policy TEXT NOT NULL CHECK (partial_policy IN ('REJECT_BATCH','VALID_ROWS_ONLY')), meta_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PREVIEWED','COMMIT_QUEUED','COMMITTED','REJECTED')),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, committed_at TEXT, observations_added INTEGER, duplicate_of TEXT, reason TEXT,
  PRIMARY KEY (workspace_id, channel_id, id), ${CH_FK}
) STRICT;
CREATE UNIQUE INDEX research_imports_committed_once ON research_imports(workspace_id, channel_id, schema_id, content_sha256) WHERE status = 'COMMITTED';
CREATE TRIGGER research_imports_identity BEFORE UPDATE OF workspace_id, channel_id, id, schema_id, source_id, evidence_class, content_sha256, bytes, staged_rel, rows_total, rows_valid, rows_rejected, errors_json, partial_policy, meta_json, created_by, created_at ON research_imports
BEGIN SELECT RAISE(ABORT, 'import receipt identity is immutable'); END;
CREATE TRIGGER research_imports_status BEFORE UPDATE OF status ON research_imports
WHEN NOT ((OLD.status = 'PREVIEWED' AND NEW.status IN ('COMMIT_QUEUED','REJECTED')) OR (OLD.status = 'COMMIT_QUEUED' AND NEW.status IN ('COMMITTED','REJECTED','PREVIEWED')))
BEGIN SELECT RAISE(ABORT, 'illegal import status transition'); END;
CREATE TRIGGER research_imports_no_delete BEFORE DELETE ON research_imports BEGIN SELECT RAISE(ABORT, 'research_imports is append-only'); END;
CREATE TABLE research_evidence (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL,
  source_id TEXT NOT NULL, evidence_class TEXT NOT NULL, url TEXT, import_id TEXT, content_hash TEXT NOT NULL,
  published_at TEXT, published_reason TEXT, retrieved_at TEXT NOT NULL, observed_at TEXT NOT NULL,
  region TEXT NOT NULL, region_meaning TEXT NOT NULL, kind TEXT NOT NULL, claim_key TEXT, body_json TEXT NOT NULL,
  dedup_key TEXT NOT NULL, supersedes TEXT, created_at TEXT NOT NULL,
  CHECK (published_at IS NOT NULL OR published_reason IS NOT NULL),
  PRIMARY KEY (workspace_id, channel_id, id), UNIQUE (workspace_id, channel_id, dedup_key), ${CH_FK}
) STRICT;
${appendOnly('research_evidence')}
CREATE TABLE research_competitors (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL, competitor_id TEXT NOT NULL,
  observed_at TEXT NOT NULL, import_id TEXT NOT NULL, evidence_class TEXT NOT NULL, body_json TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id), UNIQUE (workspace_id, channel_id, competitor_id, observed_at), ${CH_FK}
) STRICT;
${appendOnly('research_competitors')}
CREATE TABLE research_videos (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL, video_id TEXT NOT NULL, competitor_id TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('short','long','unknown')), published_at TEXT NOT NULL, observed_at TEXT NOT NULL,
  views INTEGER CHECK (views IS NULL OR views >= 0), views_status TEXT NOT NULL CHECK (views_status IN ('VISIBLE','ROUNDED','HIDDEN','UNKNOWN')),
  import_id TEXT NOT NULL, evidence_class TEXT NOT NULL, supersedes TEXT, body_json TEXT NOT NULL, created_at TEXT NOT NULL,
  CHECK ((views IS NULL) = (views_status IN ('HIDDEN','UNKNOWN'))),
  PRIMARY KEY (workspace_id, channel_id, id), ${CH_FK}
) STRICT;
CREATE UNIQUE INDEX research_videos_snapshot ON research_videos(workspace_id, channel_id, video_id, observed_at, coalesce(supersedes, ''));
CREATE INDEX research_videos_by_comp ON research_videos(workspace_id, channel_id, competitor_id, format);
${appendOnly('research_videos')}
CREATE TABLE research_trend_points (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, import_id TEXT NOT NULL, series_key TEXT NOT NULL, term TEXT NOT NULL, geo TEXT NOT NULL,
  property TEXT NOT NULL, category TEXT NOT NULL, period_start TEXT NOT NULL, granularity TEXT NOT NULL,
  value INTEGER CHECK (value IS NULL OR (value BETWEEN 0 AND 100)), flag TEXT NOT NULL CHECK (flag IN ('VALUE','LT1','MISSING')),
  CHECK ((flag = 'VALUE') = (value IS NOT NULL)),
  PRIMARY KEY (workspace_id, channel_id, import_id, series_key, term, period_start), ${CH_FK}
) STRICT;
${appendOnly('research_trend_points')}
CREATE TABLE research_runs (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('OUTLIERS','TRENDS','SCORE','EXPORT','COLLECT')),
  config_json TEXT NOT NULL, cutoff TEXT NOT NULL, input_digest TEXT NOT NULL, output_json TEXT NOT NULL, output_digest TEXT NOT NULL,
  data_class TEXT NOT NULL CHECK (data_class IN ('FIXTURE','REAL','MIXED')), job_id TEXT, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id), ${CH_FK}
) STRICT;
${appendOnly('research_runs')}
CREATE TABLE research_candidates (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, candidate_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision > 0),
  profile_revision INTEGER NOT NULL, body_json TEXT NOT NULL, digest TEXT NOT NULL,
  data_class TEXT NOT NULL CHECK (data_class IN ('FIXTURE','REAL')), created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, candidate_id, revision),
  FOREIGN KEY (workspace_id, channel_id, profile_revision) REFERENCES research_profiles(workspace_id, channel_id, revision)
) STRICT;
${appendOnly('research_candidates')}
CREATE TABLE research_candidate_reviews (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, seq INTEGER NOT NULL, candidate_id TEXT NOT NULL, revision INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('UNREVIEWED','OWNER_LIKED','OWNER_REJECTED','OWNER_HOLD')), note TEXT, actor TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, seq),
  FOREIGN KEY (workspace_id, channel_id, candidate_id, revision) REFERENCES research_candidates(workspace_id, channel_id, candidate_id, revision)
) STRICT;
${appendOnly('research_candidate_reviews')}
CREATE TABLE research_source_checks (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, source_id TEXT NOT NULL, checked_at TEXT NOT NULL,
  status TEXT NOT NULL, reason TEXT NOT NULL, detail_json TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, source_id, checked_at), ${CH_FK}
) STRICT;
${appendOnly('research_source_checks')}
CREATE TABLE research_jobs (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('IMPORT_COMMIT','OUTLIERS','TRENDS','SCORE','EXPORT','COLLECT')),
  payload_json TEXT NOT NULL, idem_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('QUEUED','RUNNING','RETRYABLE','SUCCEEDED','FAILED_FINAL','CANCELLED','BLOCKED')),
  reason TEXT, attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0), max_attempts INTEGER NOT NULL CHECK (max_attempts BETWEEN 1 AND 20),
  fence INTEGER NOT NULL DEFAULT 0, lease_owner TEXT, lease_expires_at TEXT, next_run_at TEXT NOT NULL,
  cancel_requested INTEGER NOT NULL DEFAULT 0 CHECK (cancel_requested IN (0,1)), result_json TEXT, created_by TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id), UNIQUE (workspace_id, channel_id, idem_key), ${CH_FK}
) STRICT;
CREATE INDEX research_jobs_claim ON research_jobs(state, next_run_at);
CREATE TABLE research_job_attempts (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, job_id TEXT NOT NULL, fence INTEGER NOT NULL, worker TEXT NOT NULL,
  started_at TEXT NOT NULL, ended_at TEXT, outcome TEXT, detail TEXT,
  PRIMARY KEY (workspace_id, channel_id, job_id, fence),
  FOREIGN KEY (workspace_id, channel_id, job_id) REFERENCES research_jobs(workspace_id, channel_id, id)
) STRICT;
CREATE TABLE research_effects (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, effect_key TEXT NOT NULL, job_id TEXT NOT NULL, fence INTEGER NOT NULL,
  kind TEXT NOT NULL, detail_json TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, effect_key), ${CH_FK}
) STRICT;
${appendOnly('research_effects')}
`;

/**
 * v4 (WR-01.A3): immutable research snapshots (exact export bytes + SHA-256), owner plan rejections and the planner
 * strategy-call ledger (bounded optional AI advice; cache key per channel + input digest). Additive only.
 */
const M0004 = `
CREATE TABLE research_snapshots (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL, export_run_id TEXT NOT NULL,
  export_digest TEXT NOT NULL, content_sha256 TEXT NOT NULL, content BLOB NOT NULL, bytes INTEGER NOT NULL CHECK (bytes > 0),
  as_of TEXT NOT NULL, export_built_at TEXT NOT NULL, cutoff_semantics TEXT NOT NULL, profile_revision INTEGER NOT NULL, profile_digest TEXT NOT NULL,
  data_class TEXT NOT NULL CHECK (data_class IN ('FIXTURE','REAL','MIXED')), created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id),
  UNIQUE (workspace_id, channel_id, content_sha256),
  FOREIGN KEY (workspace_id, channel_id, export_run_id) REFERENCES research_runs(workspace_id, channel_id, id)
) STRICT;
${appendOnly('research_snapshots')}
CREATE TABLE plan_rejections (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, plan_id TEXT NOT NULL, version INTEGER NOT NULL, reason TEXT NOT NULL,
  actor TEXT NOT NULL CHECK (actor = 'owner'), created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, plan_id, version),
  FOREIGN KEY (workspace_id, channel_id, plan_id, version) REFERENCES plans(workspace_id, channel_id, plan_id, version)
) STRICT;
${appendOnly('plan_rejections')}
CREATE TABLE planner_strategy_calls (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL, cache_key TEXT NOT NULL, input_digest TEXT NOT NULL,
  provider TEXT NOT NULL, mode TEXT NOT NULL CHECK (mode IN ('FIXTURE','LIVE')), attempt INTEGER NOT NULL CHECK (attempt >= 1),
  outcome TEXT NOT NULL CHECK (outcome IN ('OK','INVALID_OUTPUT','POLICY_REFUSAL','QUOTA','TRANSIENT','BLOCKED')),
  input_chars INTEGER NOT NULL, output_chars INTEGER NOT NULL, tokens_in INTEGER, tokens_out INTEGER, tokens_basis TEXT NOT NULL CHECK (tokens_basis IN ('REPORTED','ESTIMATED','UNKNOWN')),
  duration_ms INTEGER NOT NULL, output_json TEXT, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id), ${CH_FK}
) STRICT;
${appendOnly('planner_strategy_calls')}
CREATE INDEX planner_strategy_calls_key ON planner_strategy_calls(workspace_id, channel_id, cache_key);
`;

/**
 * v5 (WR-01.A4): production requests, stage receipts and asset/rights receipts (docs/wr-01/a4/PRODUCTION_CONTRACTS.md).
 * Additive only. Stage execution reuses runs/jobs; a request's identity (JSON + digest) is immutable; at most ONE accepted
 * stage receipt per (request, stage) (partial unique index); a receipt may only go accepted 1 -> 0 once (superseded or
 * invalidated by an upstream change); asset receipts are append-only.
 */
const M0005 = `
CREATE TABLE production_requests (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('PLANNER','ISOLATED_PILOT')), content_key TEXT NOT NULL,
  request_json TEXT NOT NULL, digest TEXT NOT NULL CHECK (length(digest) = 64),
  status TEXT NOT NULL CHECK (status IN ('CREATED','ACTIVE','HELD','CANCELLED')), held_reasons_json TEXT NOT NULL DEFAULT '[]',
  run_id TEXT, redo_json TEXT NOT NULL DEFAULT '{}', created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id), ${CH_FK},
  FOREIGN KEY (workspace_id, channel_id, run_id) REFERENCES runs(workspace_id, channel_id, id)
) STRICT;
CREATE TRIGGER production_requests_identity BEFORE UPDATE OF workspace_id, channel_id, id, mode, content_key, request_json, digest, created_by, created_at ON production_requests
BEGIN SELECT RAISE(ABORT, 'production request identity is immutable'); END;
CREATE TRIGGER production_requests_no_delete BEFORE DELETE ON production_requests BEGIN SELECT RAISE(ABORT, 'production_requests is append-only'); END;
CREATE TABLE production_stage_receipts (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL, request_id TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('PREPARE','SCRIPT','STORYBOARD','ASSETS','VALIDATE','RENDER','TECH_QA','CONTENT_QA','REVIEW_READY')),
  job_id TEXT NOT NULL, attempt_fence INTEGER NOT NULL CHECK (attempt_fence >= 1),
  input_digest TEXT NOT NULL CHECK (length(input_digest) = 64), output_digest TEXT NOT NULL CHECK (length(output_digest) = 64),
  artifact_ids_json TEXT NOT NULL, engine_version TEXT NOT NULL, detail_json TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ACCEPTED','STALE_REFUSED','CANCELLED','SUPERSEDED')),
  accepted INTEGER NOT NULL CHECK (accepted IN (0,1)), started_at TEXT NOT NULL, ended_at TEXT NOT NULL,
  invalidated_at TEXT, invalidated_reason TEXT,
  CHECK (accepted = 0 OR outcome = 'ACCEPTED'),
  PRIMARY KEY (workspace_id, channel_id, id),
  FOREIGN KEY (workspace_id, channel_id, request_id) REFERENCES production_requests(workspace_id, channel_id, id),
  FOREIGN KEY (workspace_id, channel_id, job_id) REFERENCES jobs(workspace_id, channel_id, id)
) STRICT;
CREATE UNIQUE INDEX production_stage_accepted_once ON production_stage_receipts(workspace_id, channel_id, request_id, stage) WHERE accepted = 1;
CREATE INDEX production_stage_by_request ON production_stage_receipts(workspace_id, channel_id, request_id, stage);
CREATE TRIGGER production_stage_receipts_identity BEFORE UPDATE OF workspace_id, channel_id, id, request_id, stage, job_id, attempt_fence, input_digest, output_digest, artifact_ids_json, engine_version, detail_json, outcome, started_at, ended_at ON production_stage_receipts
BEGIN SELECT RAISE(ABORT, 'stage receipts are immutable'); END;
CREATE TRIGGER production_stage_receipts_unaccept_only BEFORE UPDATE OF accepted, invalidated_at, invalidated_reason ON production_stage_receipts
WHEN NOT (OLD.accepted = 1 AND NEW.accepted = 0 AND NEW.invalidated_at IS NOT NULL AND OLD.invalidated_at IS NULL)
BEGIN SELECT RAISE(ABORT, 'a stage receipt may only go accepted 1 -> 0 (once, with a reason)'); END;
CREATE TRIGGER production_stage_receipts_no_delete BEFORE DELETE ON production_stage_receipts BEGIN SELECT RAISE(ABORT, 'production_stage_receipts is append-only'); END;
CREATE TABLE production_asset_receipts (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('VOICE','MUSIC','SFX','FONT','IMAGE','FOOTAGE','DEMO_CAPTURE','CODE_ENGINE')),
  source TEXT NOT NULL, license TEXT NOT NULL, license_url TEXT, attribution TEXT NOT NULL, restrictions TEXT NOT NULL,
  file_sha256 TEXT CHECK (file_sha256 IS NULL OR length(file_sha256) = 64),
  verified_by TEXT NOT NULL CHECK (verified_by IN ('FILE_LICENSE','OWNER_ATTESTATION','GENERATED_ORIGINAL')),
  status TEXT NOT NULL CHECK (status IN ('CLEARED','UNKNOWN','RESTRICTED')), created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id), ${CH_FK}
) STRICT;
${appendOnly('production_asset_receipts')}
`;

export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: 'base_schema', sql: M0001 },
  { version: 2, name: 'ops_tables', sql: M0002 },
  { version: 3, name: 'research_tables', sql: M0003 },
  { version: 4, name: 'planner_tables', sql: M0004 },
  { version: 5, name: 'production_tables', sql: M0005 },
];
export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

export function currentVersion(db: Db): number {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, checksum TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT`);
  const r = db.get<{ v: number | null }>('SELECT max(version) AS v FROM schema_migrations');
  return r?.v ?? 0;
}

/**
 * Forward-only, non-destructive migrations. Each migration runs in its own IMMEDIATE transaction; a failure rolls
 * back that migration and leaves the previous schema and data intact. Checksums of applied migrations are verified.
 * A database newer than this build is refused (no downgrade, no reset).
 */
export function migrate(db: Db, migrations: readonly Migration[] = MIGRATIONS, now: () => string = () => new Date().toISOString()): { from: number; to: number; applied: number[] } {
  const from = currentVersion(db);
  const known = migrations[migrations.length - 1]?.version ?? 0;
  if (from > known) throw new AppError('SCHEMA_TOO_NEW', `Database schema v${from} is newer than this build (v${known}); refusing to open`);
  const applied = db.all<{ version: number; checksum: string }>('SELECT version, checksum FROM schema_migrations');
  for (const a of applied) {
    const m = migrations.find((x) => x.version === a.version);
    if (!m || sha256Hex(m.sql) !== a.checksum) throw new AppError('MIGRATION_FAILED', `Applied migration v${a.version} does not match this build (checksum)`);
  }
  const done: number[] = [];
  for (const m of migrations) {
    if (m.version <= from) continue;
    try {
      db.tx(() => {
        db.exec(m.sql);
        db.run('INSERT INTO schema_migrations(version, name, checksum, applied_at) VALUES (?,?,?,?)', [m.version, m.name, sha256Hex(m.sql), now()]);
        const bad = db.all('PRAGMA foreign_key_check');
        if (bad.length) throw new Error(`foreign_key_check failed (${bad.length} rows)`);
      });
    } catch (e) {
      throw new AppError('MIGRATION_FAILED', `Migration v${m.version} (${m.name}) failed and was rolled back: ${(e as Error).message}`, { retryable: false });
    }
    done.push(m.version);
  }
  return { from, to: currentVersion(db), applied: done };
}
