// Provider-neutral task/result contracts (spec §4). SPIKE: hand-written validation stands in for Zod in A1.
export const TASK_SCHEMA = 'wr.agent-task/0.1';
export const RESULT_SCHEMA = 'wr.agent-result/0.1';

export type ErrorClass =
  | 'QUOTA_EXHAUSTED' | 'RATE_LIMIT' | 'AUTH_REQUIRED' | 'UNSUPPORTED_CAPABILITY'
  | 'TRANSIENT_NETWORK' | 'TIMEOUT' | 'INVALID_OUTPUT' | 'POLICY_REFUSAL'
  | 'PERMISSION_DENIED' | 'UNKNOWN';

export type Role = 'researcher' | 'script_director' | 'visual_director' | 'metadata_writer' | 'critic';
export type Billing = 'subscription_verified' | 'metered' | 'unknown';

export interface InputRef { path: string; sha256: string }

export interface TaskEnvelope {
  schemaVersion: typeof TASK_SCHEMA;
  workspaceId: string;
  channelId: string;
  runId: string;
  taskId: string;
  stage: string;
  role: Role;
  inputs: InputRef[];              // immutable, hash-pinned
  expectedOutput: { schemaId: string; file: string }; // file is relative to the task workdir
  permittedTools: string[];        // never includes publishing tools
  network: 'none' | 'read-only';
  providerPreferences: string[];   // e.g. ['claude','antigravity','codex']
  deadlineMs: number;              // per attempt
  maxAttempts: number;             // global ceiling across providers
  budget: { maxIncrementalUsd: number };
  dependencies: string[];
}

export interface AttemptRecord {
  attemptId: string;
  fence: number;
  provider: string;
  startedAt: string;
  endedAt: string;
  exitCode: number | null;
  errorClass: ErrorClass | null;
  usage: { status: 'REPORTED' | 'UNKNOWN'; costUsd?: number };
}

export type ResultStatus = 'SUCCEEDED' | 'WAITING_AGENT' | 'WAITING_HUMAN' | 'BLOCKED';

export interface ResultEnvelope {
  schemaVersion: typeof RESULT_SCHEMA;
  taskId: string;
  channelId: string;
  status: ResultStatus;
  reason?: string;
  outputs: InputRef[];             // adopted artifacts with hashes
  provider?: string;
  attempts: AttemptRecord[];
  resumedFromCheckpoint: boolean;
}

const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const HEX64 = /^[0-9a-f]{64}$/;
const FORBIDDEN_TOOLS = /publish|upload|composio|oauth|secret|credential/i;

export function validateTask(t: unknown): string[] {
  const e: string[] = [];
  const x = t as Partial<TaskEnvelope>;
  if (!x || typeof x !== 'object') return ['task not an object'];
  if (x.schemaVersion !== TASK_SCHEMA) e.push('schemaVersion');
  for (const k of ['workspaceId', 'channelId', 'runId', 'taskId'] as const) if (typeof x[k] !== 'string' || !ID.test(x[k] as string)) e.push(k);
  if (!Array.isArray(x.inputs) || x.inputs.some((i) => typeof i?.path !== 'string' || !HEX64.test(i?.sha256 ?? ''))) e.push('inputs');
  if (!x.expectedOutput || typeof x.expectedOutput.file !== 'string' || x.expectedOutput.file.includes('..') || /^([a-z]:|[\\/])/i.test(x.expectedOutput.file)) e.push('expectedOutput.file');
  if (!Array.isArray(x.permittedTools) || x.permittedTools.some((s) => FORBIDDEN_TOOLS.test(s))) e.push('permittedTools (publishing/secret tools are never granted to agents)');
  if (!Array.isArray(x.providerPreferences) || x.providerPreferences.length === 0) e.push('providerPreferences');
  if (!(Number.isInteger(x.maxAttempts) && (x.maxAttempts as number) >= 1 && (x.maxAttempts as number) <= 12)) e.push('maxAttempts (1..12)');
  if (!(typeof x.deadlineMs === 'number' && x.deadlineMs > 0)) e.push('deadlineMs');
  if (!x.budget || typeof x.budget.maxIncrementalUsd !== 'number' || x.budget.maxIncrementalUsd < 0) e.push('budget');
  return e;
}

/** Output schema for the spike's "script" task. The independent checker validates this; model claims are ignored. */
export interface ScriptOutput {
  schemaId: 'wr.script/0.1';
  taskId: string;
  channelId: string;
  title: string;
  scenes: { text: string; seconds: number }[];
}

export function validateScriptOutput(o: unknown, task: TaskEnvelope): string[] {
  const e: string[] = [];
  const x = o as Partial<ScriptOutput>;
  if (!x || typeof x !== 'object') return ['output not an object'];
  if (x.schemaId !== 'wr.script/0.1') e.push('schemaId');
  if (x.taskId !== task.taskId) e.push('taskId identity mismatch');
  if (x.channelId !== task.channelId) e.push('channelId identity mismatch (cross-channel output)');
  if (typeof x.title !== 'string' || x.title.length < 3 || x.title.length > 100) e.push('title');
  if (!Array.isArray(x.scenes) || x.scenes.length === 0 || x.scenes.some((s) => typeof s?.text !== 'string' || !(s.seconds > 0))) e.push('scenes');
  return e;
}
