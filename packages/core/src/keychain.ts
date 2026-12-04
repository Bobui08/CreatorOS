import { createHash } from 'node:crypto';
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

/**
 * A5.R1 CR-A5-11: secret store for the publisher identity. Values are sealed by an injected codec: on Windows the codec is
 * DPAPI CurrentUser (bound to the wr-publisher account, so the agent account cannot unseal them; losing that profile loses
 * the secrets, re-consent is then required). Only sealed bytes reach disk, one file per ref (sha256 name), written
 * exclusively. The OS codec binding is NOT_RUN in A5.R1 (needs the native boundary, S2); tests use a sentinel codec.
 */
export interface SecretCodec {
  readonly kind: 'dpapi-current-user' | 'test-sentinel';
  protect(plain: Buffer): Buffer;
  unprotect(sealed: Buffer): Buffer;
}
export interface SealedFs {
  mkdir(d: string): void;
  write(p: string, b: Buffer): void;
  read(p: string): Buffer | null;
  remove(p: string): void;
  list(d: string): string[];
}
export class SealedFileKeychain implements Keychain {
  /** 'os' only with the real DPAPI codec; a test codec never presents itself as an OS store (review P2-13). */
  readonly kind: 'fake' | 'os';
  private readonly dir: string;
  private readonly codec: SecretCodec;
  private readonly fsx: SealedFs;
  constructor(dir: string, codec: SecretCodec, fsx: SealedFs) {
    this.dir = dir;
    this.codec = codec;
    this.fsx = fsx;
    this.kind = codec.kind === 'dpapi-current-user' ? 'os' : 'fake';
    fsx.mkdir(dir);
  }
  private file(ref: string) {
    if (!REF_RE.test(ref)) throw new AppError('VALIDATION_FAILED', 'invalid secret ref');
    return `${this.dir}/${createHash('sha256').update(ref).digest('hex')}.sealed`;
  }
  set(ref: string, value: string) {
    if (value.length === 0 || value.length > 8192) throw new AppError('VALIDATION_FAILED', 'secret length out of bounds');
    const body = Buffer.from(JSON.stringify({ ref, value }), 'utf8');
    this.fsx.write(this.file(ref), this.codec.protect(body));
  }
  get(ref: string) {
    const b = this.fsx.read(this.file(ref));
    if (!b) return null;
    const o = JSON.parse(this.codec.unprotect(b).toString('utf8')) as { ref: string; value: string };
    if (o.ref !== ref) throw new AppError('VALIDATION_FAILED', 'sealed secret is bound to another ref');
    return o.value;
  }
  delete(ref: string) {
    this.fsx.remove(this.file(ref));
  }
  /** Sealed files are named by sha256(ref); without unsealing, only those ids are listable (`sealed:<sha256>`). */
  listRefs(): string[] {
    return this.fsx
      .list(this.dir)
      .map((n) => n.split(/[\/]/).pop() ?? '')
      .filter((n) => /^[0-9a-f]{64}\.sealed$/.test(n))
      .map((n) => `sealed:${n.slice(0, 64)}`)
      .sort();
  }
  toJSON() {
    return { kind: this.kind, codec: this.codec.kind };
  }
}
