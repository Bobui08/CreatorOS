import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, canonicalJson } from '@wr/contracts';
import { OwnerAuthority } from './auth.ts';
import { renameRetry } from './fs-atomic.ts';
import type { SecretCodec } from './keychain.ts';

/**
 * WR-01.A5.R1.CP-C S4: the trusted publisher authorization key.
 *
 * - Generated INSIDE the publisher process (wr-publisher identity) from crypto.randomBytes, never by the agent.
 * - Stored only DPAPI-sealed (`owner-key.v2.json`, purpose `owner-key/2`) in the publisher's `data\`, which the agent
 *   cannot read (CP-A ACL); a copied file is useless to another Windows user (DPAPI CurrentUser).
 * - The CP-A legacy plain-hex `owner.key` is TEST_ONLY: never loaded here, retired (renamed) at initialization, and its
 *   approvals stop verifying because every seal is an HMAC under the new key. There is no fallback to it.
 * - Initialization and rotation are crash-safe: the new file is written to an exclusive temp file, fsynced, then
 *   published with link() (fails if the target exists, so two initializers cannot both win) or rename() for rotation.
 *   Events go to `key-events.jsonl` with key ids only, never key material.
 * - Rotation needs the exact current key id as confirmation; the previous id is listed as revoked.
 */
export const KEY_FILE_V2 = 'owner-key.v2.json';
export const LEGACY_KEY_FILE = 'owner.key';
const EVENTS = 'key-events.jsonl';
const PURPOSE = 'owner-key/2';

export interface PublisherKeyFile {
  schema: 'wr.publisher-owner-key/2';
  keyId: string;
  createdAt: string;
  purpose: 'LIVE_AUTHORIZATION';
  protection: 'dpapi-current-user';
  revokedKeyIds: string[];
  sealedKeyB64: string;
}
export const keyIdOf = (key: Buffer) => `pk-${createHash('sha256').update('wr-publisher-key-id/1\0').update(key).digest('hex').slice(0, 16)}`;

function noLink(p: string) {
  try {
    if (fs.lstatSync(p).isSymbolicLink()) throw new AppError('PATH_ESCAPE', `link refused: ${path.basename(p)}`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
}
function writeTmp(dir: string, body: string): string {
  const tmp = path.join(dir, `.key-${randomBytes(6).toString('hex')}.tmp`);
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    fs.writeSync(fd, body);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  return tmp;
}
function event(dir: string, e: Record<string, unknown>) {
  noLink(path.join(dir, EVENTS));
  fs.appendFileSync(path.join(dir, EVENTS), canonicalJson(e) + '\n', { mode: 0o600 });
}
function readFile(dir: string): PublisherKeyFile | null {
  const f = path.join(dir, KEY_FILE_V2);
  noLink(f);
  let raw: string;
  try {
    raw = fs.readFileSync(f, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
  if (raw.length > 8192) throw new AppError('VALIDATION_FAILED', 'KEY_FILE_INVALID');
  const o = JSON.parse(raw) as PublisherKeyFile;
  const keys = Object.keys(o).sort().join(',');
  if (keys !== 'createdAt,keyId,protection,purpose,revokedKeyIds,schema,sealedKeyB64' || o.schema !== 'wr.publisher-owner-key/2' || o.purpose !== 'LIVE_AUTHORIZATION' || o.protection !== 'dpapi-current-user' || !/^pk-[a-f0-9]{16}$/.test(o.keyId) || !Array.isArray(o.revokedKeyIds) || typeof o.sealedKeyB64 !== 'string') {
    throw new AppError('VALIDATION_FAILED', 'KEY_FILE_INVALID');
  }
  return o;
}
function seal(codec: SecretCodec, key: Buffer, createdAt: string, revokedKeyIds: string[]): PublisherKeyFile {
  if (codec.kind !== 'dpapi-current-user') throw new AppError('LIVE_DISABLED', 'the trusted key requires the DPAPI codec');
  return { schema: 'wr.publisher-owner-key/2', keyId: keyIdOf(key), createdAt, purpose: 'LIVE_AUTHORIZATION', protection: 'dpapi-current-user', revokedKeyIds, sealedKeyB64: codec.protect(key).toString('base64') };
}

export interface KeyState {
  state: 'ABSENT' | 'PRESENT' | 'INVALID';
  keyId: string | null;
  legacyTestOnlyKeyPresent: boolean;
  reason?: string;
}
export function publisherKeyState(dataDir: string): KeyState {
  const legacy = fs.existsSync(path.join(dataDir, LEGACY_KEY_FILE));
  try {
    const f = readFile(dataDir);
    return { state: f ? 'PRESENT' : 'ABSENT', keyId: f?.keyId ?? null, legacyTestOnlyKeyPresent: legacy };
  } catch (e) {
    return { state: 'INVALID', keyId: null, legacyTestOnlyKeyPresent: legacy, reason: (e as AppError).code ?? 'ERROR' };
  }
}

/** First initialization. Refuses if a v2 key exists (use rotate). Retires the legacy TEST_ONLY key file. */
export function initPublisherKey(dataDir: string, codec: SecretCodec, nowIso: string): { keyId: string; retiredLegacy: boolean } {
  noLink(dataDir);
  if (readFile(dataDir)) throw new AppError('CONFLICT', 'trusted key already initialized (use rotation)');
  const key = randomBytes(32);
  const file = seal(codec, key, nowIso, []);
  const tmp = writeTmp(dataDir, JSON.stringify(file));
  try {
    fs.linkSync(tmp, path.join(dataDir, KEY_FILE_V2)); // atomic and no-overwrite
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new AppError('CONFLICT', 'trusted key initialized concurrently');
    throw e;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  let retiredLegacy = false;
  const legacy = path.join(dataDir, LEGACY_KEY_FILE);
  if (fs.existsSync(legacy)) {
    noLink(legacy);
    renameRetry(legacy, path.join(dataDir, `owner.key.TEST_ONLY.retired-${nowIso.replace(/[:.]/g, '')}`));
    retiredLegacy = true;
  }
  event(dataDir, { at: nowIso, event: 'KEY_INITIALIZED', keyId: file.keyId, retiredLegacyTestOnlyKey: retiredLegacy });
  return { keyId: file.keyId, retiredLegacy };
}

/** Rotation: `confirmCurrentKeyId` must equal the installed key id. The old id becomes revoked (its seals stop verifying). */
export function rotatePublisherKey(dataDir: string, codec: SecretCodec, nowIso: string, confirmCurrentKeyId: string): { keyId: string; revoked: string } {
  const cur = readFile(dataDir);
  if (!cur) throw new AppError('NOT_FOUND', 'no trusted key to rotate');
  if (confirmCurrentKeyId !== cur.keyId) throw new AppError('VALIDATION_FAILED', 'rotation confirmation does not match the installed key id');
  const key = randomBytes(32);
  const file = seal(codec, key, nowIso, [...cur.revokedKeyIds, cur.keyId].slice(-32));
  const tmp = writeTmp(dataDir, JSON.stringify(file));
  renameRetry(tmp, path.join(dataDir, KEY_FILE_V2)); // atomic replace: old or new, never torn
  event(dataDir, { at: nowIso, event: 'KEY_ROTATED', keyId: file.keyId, revokedKeyId: cur.keyId });
  return { keyId: file.keyId, revoked: cur.keyId };
}

/** Loads the trusted authority. Fails closed: no file, a bad file, a failed unseal or a key/id mismatch all throw. */
export function loadPublisherAuthority(dataDir: string, codec: SecretCodec): OwnerAuthority {
  const f = readFile(dataDir);
  if (!f) throw new AppError('APPROVAL_REQUIRED', 'TRUSTED_KEY_NOT_INITIALIZED');
  if (codec.kind !== 'dpapi-current-user') throw new AppError('LIVE_DISABLED', 'the trusted key requires the DPAPI codec');
  if (f.revokedKeyIds.includes(f.keyId)) throw new AppError('VALIDATION_FAILED', 'KEY_REVOKED');
  const key = codec.unprotect(Buffer.from(f.sealedKeyB64, 'base64'));
  if (key.length !== 32 || keyIdOf(key) !== f.keyId) throw new AppError('VALIDATION_FAILED', 'KEY_FILE_INVALID');
  return OwnerAuthority.fromTrustedKey(key, f.keyId);
}
export const PUBLISHER_KEY_PURPOSE = PURPOSE;
