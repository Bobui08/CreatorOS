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

export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: 'base_schema', sql: M0001 },
  { version: 2, name: 'ops_tables', sql: M0002 },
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
