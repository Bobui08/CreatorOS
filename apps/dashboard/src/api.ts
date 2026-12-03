/**
 * Tiny same-origin client for the WR Studio HTTP API (apps/server/src/http.ts).
 * - Every response is `{ data }` or `{ error }`; errors become ApiError (never swallowed).
 * - Mutations send JSON (always a body, `{}` when empty) plus the `x-wr-csrf` header.
 * - The session cookie is HttpOnly; we only keep the CSRF token in memory.
 */

export interface ApiErrorBody {
  code: string;
  message: string;
  retryable: boolean;
  correlationId: string | null;
  evidenceId: string | null;
  state: string | null;
  details?: string[];
}

export class ApiError extends Error {
  readonly body: ApiErrorBody;
  readonly status: number;
  constructor(body: ApiErrorBody, status: number) {
    super(`${body.code}: ${body.message}`);
    this.body = body;
    this.status = status;
  }
  get code() {
    return this.body.code;
  }
}

let csrfToken: string | null = null;
let onUnauthenticated: (() => void) | null = null;

export function setCsrf(token: string | null) {
  csrfToken = token;
}
export function setUnauthenticatedHandler(fn: (() => void) | null) {
  onUnauthenticated = fn;
}

/** Convert anything thrown into an ApiError so the UI can always show code + message + correlationId. */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  const message = e instanceof Error ? e.message : String(e);
  return new ApiError({ code: 'NETWORK_ERROR', message: message || 'request failed', retryable: true, correlationId: null, evidenceId: null, state: null }, 0);
}

async function request<T>(method: 'GET' | 'POST' | 'PATCH' | 'PUT', path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  const init: RequestInit = { method, credentials: 'same-origin', headers, cache: 'no-store' };
  if (method !== 'GET') {
    headers['content-type'] = 'application/json';
    headers['x-wr-csrf'] = csrfToken ?? '';
    init.body = JSON.stringify(body ?? {});
  }
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch (e) {
    throw toApiError(e);
  }
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new ApiError({ code: 'BAD_RESPONSE', message: `HTTP ${res.status}: response was not JSON`, retryable: false, correlationId: null, evidenceId: null, state: null }, res.status);
  }
  const env = json as { data?: T; error?: ApiErrorBody };
  if (env && env.error) {
    const err = new ApiError(env.error, res.status);
    if (err.code === 'UNAUTHENTICATED' && path !== '/api/session') onUnauthenticated?.();
    throw err;
  }
  if (!res.ok || !env || !('data' in env)) {
    throw new ApiError({ code: 'BAD_RESPONSE', message: `HTTP ${res.status}: unexpected response shape`, retryable: false, correlationId: null, evidenceId: null, state: null }, res.status);
  }
  return env.data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown = {}) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown = {}) => request<T>('PUT', path, body),
};

/** Encode a path segment (ids are already constrained server-side, but never trust that here). */
export const seg = (s: string) => encodeURIComponent(s);
export const chPath = (ch: string, rest = '') => `/api/channels/${seg(ch)}${rest}`;
