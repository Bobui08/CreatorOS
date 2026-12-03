import { AppError } from '@wr/contracts';

/**
 * Secret storage interface (CR-10). The DB stores only opaque refs (`wr/<ws>/<ch>/<platform>/<account>`), never values.
 * A1 ships only the in-memory FakeKeychain for tests; the OS keychain backend is intentionally NOT implemented and
 * refuses use until a later phase is authorized (no real credentials exist in A1).
 */
export interface Keychain {
  readonly kind: 'fake' | 'os';
  set(ref: string, value: string): void;
  get(ref: string): string | null;
  delete(ref: string): void;
  listRefs(): string[];
}
const REF_RE = /^wr\/[a-z0-9_-]+\/[a-z0-9_-]+\/(youtube|facebook|tiktok|composio)\/[a-z0-9_-]+$/;

export class FakeKeychain implements Keychain {
  readonly kind = 'fake' as const;
  private readonly m = new Map<string, string>();
  set(ref: string, value: string) {
    if (!REF_RE.test(ref)) throw new AppError('VALIDATION_FAILED', 'invalid secret ref');
    this.m.set(ref, value);
  }
  get(ref: string) {
    return this.m.get(ref) ?? null;
  }
  delete(ref: string) {
    this.m.delete(ref);
  }
  listRefs() {
    return [...this.m.keys()].sort();
  }
  /** Secrets never serialize. */
  toJSON() {
    return { kind: this.kind, refs: this.listRefs().length };
  }
}

export class OsKeychainNotEnabled implements Keychain {
  readonly kind = 'os' as const;
  private no(): never {
    throw new AppError('LIVE_DISABLED', 'OS keychain integration is not enabled in A1 (no real credentials are handled)');
  }
  set(_ref: string, _value: string): void {
    this.no();
  }
  get(_ref: string): string | null {
    return this.no();
  }
  delete(_ref: string): void {
    this.no();
  }
  listRefs(): string[] {
    return this.no();
  }
}
