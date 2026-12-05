import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, canonicalJson } from '@wr/contracts';

/**
 * Principals (CR-01 / F-09). The owner principal can only be minted by an OwnerAuthority instance, which holds the
 * owner key read from the trusted data directory. A plain object `{kind:'owner'}` (e.g. built from an `--by owner`
 * flag, an MCP argument or an HTTP body) is NOT an owner: membership in a module-private WeakSet is checked.
 *
 * LIMITATION (documented in ARCHITECTURE_AND_SCHEMA §Threat model): any process running as the same OS user can read
 * the key file and the DB. This boundary is an API/transport boundary, not OS isolation.
 */
export type PrincipalKind = 'owner' | 'agent' | 'mcp' | 'worker' | 'system';
export interface Principal {
  readonly kind: PrincipalKind;
  readonly id: string;
}
const OWNER_PRINCIPALS = new WeakSet<object>();

export function isOwner(p: Principal | null | undefined): boolean {
  return !!p && p.kind === 'owner' && OWNER_PRINCIPALS.has(p);
}
export function requireOwner(p: Principal | null | undefined, action: string): void {
  if (!isOwner(p)) throw new AppError('FORBIDDEN', `${action} requires the authenticated owner`);
}
export const agentPrincipal = (id = 'agent'): Principal => Object.freeze({ kind: 'agent' as const, id });
export const mcpPrincipal = (id = 'mcp-stdio'): Principal => Object.freeze({ kind: 'mcp' as const, id });
export const workerPrincipal = (id: string): Principal => Object.freeze({ kind: 'worker' as const, id });
export const systemPrincipal = (id = 'system'): Principal => Object.freeze({ kind: 'system' as const, id });

const KEY_FILE = 'owner.key';

export class OwnerAuthority {
  private readonly key: Buffer;
  /** CP-C: id of the trusted publisher key (null for legacy/ephemeral/test authorities). Never the key itself. */
  readonly keyId: string | null;
  private constructor(key: Buffer, keyId: string | null = null) {
    this.key = key;
    this.keyId = keyId;
  }
  /**
   * CP-C S4: authority over the trusted publisher key (loaded and unsealed by publisher-key.ts only). The legacy
   * plain-hex `owner.key` (CP-A dummy, TEST_ONLY) never goes through here.
   */
  static fromTrustedKey(key: Buffer, keyId: string): OwnerAuthority {
    if (key.length !== 32 || !/^pk-[a-f0-9]{16}$/.test(keyId)) throw new AppError('INTERNAL', 'trusted key shape');
    return new OwnerAuthority(Buffer.from(key), keyId);
  }
  /** Create the key on first use (mode 0600 where supported). Only trusted owner entrypoints call this. */
  static loadOrCreate(dataDir: string): OwnerAuthority {
    fs.mkdirSync(dataDir, { recursive: true });
    const f = path.join(dataDir, KEY_FILE);
    if (!fs.existsSync(f)) {
      const k = randomBytes(32);
      try {
        fs.writeFileSync(f, k.toString('hex'), { mode: 0o600, flag: 'wx' });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
    }
    const hex = fs.readFileSync(f, 'utf8').trim();
    if (!/^[a-f0-9]{64}$/.test(hex)) throw new AppError('INTERNAL', 'owner key file is malformed');
    return new OwnerAuthority(Buffer.from(hex, 'hex'));
  }
  /**
   * In-memory authority with a random key that is never written to disk. Used by the CLI import command, which must act
   * as the owner before the target data dir exists (writing owner.key there first made every import fail, review R-01).
   * Seals made with it are useless after the process exits, which is intended: import creates no approvals.
   */
  static ephemeral(): OwnerAuthority {
    return new OwnerAuthority(randomBytes(32));
  }
  /** Test helper: an authority with an explicit key (never persisted). */
  static forTest(seed = 'test'): OwnerAuthority {
    return new OwnerAuthority(createHmac('sha256', 'wr-test').update(seed).digest());
  }
  private readonly minted = new WeakSet<object>();
  mintOwner(sessionId = 'owner'): Principal {
    const p = Object.freeze({ kind: 'owner' as const, id: sessionId });
    OWNER_PRINCIPALS.add(p);
    this.minted.add(p);
    return p;
  }
  /** CP-C: true only for an owner principal minted by THIS authority (a dummy-key session cannot act for the trusted key). */
  owns(p: Principal | null | undefined): boolean {
    return !!p && isOwner(p) && this.minted.has(p);
  }
  seal(input: unknown): string {
    return createHmac('sha256', this.key).update(canonicalJson(input)).digest('hex');
  }
  verify(input: unknown, seal: string): boolean {
    if (!/^[a-f0-9]{64}$/.test(seal)) return false;
    const a = Buffer.from(this.seal(input), 'hex');
    const b = Buffer.from(seal, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }
  /** Random secrets for HTTP sessions / CSRF. */
  static token(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }
}
