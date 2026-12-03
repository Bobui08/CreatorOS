import { AppError, ID_RE } from '@wr/contracts';

declare const scopeBrand: unique symbol;
/** Mandatory (workspace, channel) scope for every content-scoped query (F-18). There is no default channel. */
export type Scope = { readonly ws: string; readonly ch: string; readonly [scopeBrand]: true };

export function scope(ws: string, ch: string): Scope {
  if (typeof ws !== 'string' || !ID_RE.test(ws)) throw new AppError('SCOPE_VIOLATION', 'invalid workspace id');
  if (typeof ch !== 'string' || !ID_RE.test(ch)) throw new AppError('SCOPE_VIOLATION', 'invalid channel id');
  return Object.freeze({ ws, ch }) as Scope;
}

/** Named SQL params for a scope; every scoped statement uses `workspace_id = :ws AND channel_id = :ch`. */
export function sp(s: Scope, extra: Record<string, string | number | null> = {}): Record<string, string | number | null> {
  return { ws: s.ws, ch: s.ch, ...extra };
}
