import { z } from 'zod';

export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'SCOPE_VIOLATION',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'CSRF_FAILED',
  'ORIGIN_REJECTED',
  'CONFLICT',
  'ILLEGAL_TRANSITION',
  'STALE_FENCE',
  'VERSION_MISMATCH',
  'APPROVAL_REQUIRED',
  'GATE_BLOCKED',
  'EMERGENCY_STOP',
  'PAUSED',
  'LIVE_DISABLED',
  'COST_NOT_AUTHORIZED',
  'PATH_ESCAPE',
  'UNSAFE_DB_LOCATION',
  'SCHEMA_TOO_NEW',
  'SCHEMA_UPGRADE_REQUIRED',
  'MIGRATION_FAILED',
  'TRANSFER_REJECTED',
  'HOST_INACTIVE',
  'RECONCILE_REQUIRED',
  'NOT_IMPLEMENTED',
  'SOURCE_BLOCKED',
  'NETWORK_BLOCKED',
  'RATE_LIMITED',
  'SOURCE_UNAVAILABLE',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ApiErrorSchema = z
  .object({
    code: z.enum(ERROR_CODES),
    message: z.string().max(2000),
    retryable: z.boolean(),
    correlationId: z.string().max(64),
    evidenceId: z.string().max(128).nullable(),
    state: z.string().max(64).nullable(),
    details: z.array(z.string().max(500)).max(50).optional(),
  })
  .strict();
export type ApiError = z.infer<typeof ApiErrorSchema>;

const NON_RETRYABLE: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'VALIDATION_FAILED', 'SCOPE_VIOLATION', 'FORBIDDEN', 'CSRF_FAILED', 'ORIGIN_REJECTED', 'VERSION_MISMATCH',
  'APPROVAL_REQUIRED', 'GATE_BLOCKED', 'LIVE_DISABLED', 'COST_NOT_AUTHORIZED', 'PATH_ESCAPE', 'UNSAFE_DB_LOCATION',
  'SCHEMA_TOO_NEW', 'SCHEMA_UPGRADE_REQUIRED', 'TRANSFER_REJECTED', 'ILLEGAL_TRANSITION', 'NOT_IMPLEMENTED', 'SOURCE_BLOCKED', 'NETWORK_BLOCKED',
]);

/** Structured application error. `message` must already be safe to show (no secrets, no raw paths of other scopes). */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly retryable: boolean;
  readonly evidenceId: string | null;
  readonly state: string | null;
  readonly details: string[] | undefined;
  constructor(code: ErrorCode, message: string, opts: { retryable?: boolean; evidenceId?: string | null; state?: string | null; details?: string[] } = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.retryable = opts.retryable ?? !NON_RETRYABLE.has(code);
    this.evidenceId = opts.evidenceId ?? null;
    this.state = opts.state ?? null;
    this.details = opts.details;
  }
  toApi(correlationId: string): ApiError {
    const e: ApiError = {
      code: this.code,
      message: redact(this.message),
      retryable: this.retryable,
      correlationId,
      evidenceId: this.evidenceId,
      state: this.state,
    };
    if (this.details) e.details = this.details.map(redact).slice(0, 50);
    return e;
  }
}

export function toApiError(err: unknown, correlationId: string): ApiError {
  if (err instanceof AppError) return err.toApi(correlationId);
  // Schema failures from any layer are client errors with the same code on HTTP, CLI and MCP (never INTERNAL).
  if (err instanceof z.ZodError) {
    return { code: 'VALIDATION_FAILED', message: 'validation failed', retryable: false, correlationId, evidenceId: null, state: null, details: err.issues.slice(0, 10).map((i) => redact(`${i.path.join('.')}: ${i.message}`).slice(0, 300)) };
  }
  return { code: 'INTERNAL', message: 'Internal error (see server audit log)', retryable: false, correlationId, evidenceId: null, state: null };
}

const REDACTIONS: Array<[RegExp, string]> = [
  [/\b(sk|pk|rk)-[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]'],
  [/\b(access_token|refresh_token|id_token|api[_-]?key|client_secret|password|secret|token|cookie|authorization)(["']?\s*[:=]\s*["']?)[^\s"'&,;}]{4,}/gi, '$1$2[REDACTED]'],
  [/([?&](?:sig|signature|token|key|X-Amz-Signature|X-Goog-Signature)=)[^&\s"']+/gi, '$1[REDACTED]'],
  [/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]'],
  [/[A-Za-z]:\\Users\\[^\\\s"']+/g, 'C:\\Users\\<user>'],
  [/\/(Users|home)\/[^/\s"']+/g, '/$1/<user>'],
];

/** Best-effort redaction of credentials, signed URLs, JWTs and user-profile paths. */
export function redact(text: string): string {
  let out = text;
  for (const [re, rep] of REDACTIONS) out = out.replace(re, rep);
  return out;
}
