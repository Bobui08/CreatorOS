import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError, canonicalJson, sha256Hex, type MetadataManifest } from '@wr/contracts';
import { INBOX_LIMITS, isSafeInboxName } from './native/inbox.ts';
import { SLOT_RELEASE_SCHEMA, SlotReleaseSubmissionSchema } from './native/slot-release.ts';
import type { A5RightsSnapshot } from './rights.ts';

/**
 * WR-01.A7 S5 (studio side): builds the UNTRUSTED `SLOT_RELEASE` inbox request for one plan slot from a stored manifest,
 * the A4 rights snapshot and the rendered master. Nothing here is signed or approved: the protected publisher re-hashes
 * the master in its own spool, re-derives the plan scope and asks the owner for the playback and bind phrases.
 */
export type SlotReleaseInput = {
  workspaceId: string; channelId: string;
  /** publisher-side authorization id printed by `Invoke-Pub import-plan` */
  authorizationId: string;
  planId: string; planVersion: number; planDigest: string; slotId: string;
  manifest: MetadataManifest; rights: A5RightsSnapshot;
};

export function buildSlotReleaseSubmission(x: SlotReleaseInput) {
  const m = x.manifest;
  if (m.workspaceId !== x.workspaceId || m.channelId !== x.channelId) throw new AppError('SCOPE_VIOLATION', 'manifest is for another channel');
  if (x.rights.contentId !== m.master.contentId || x.rights.masterSha256 !== m.master.sha256) throw new AppError('VALIDATION_FAILED', 'rights snapshot is for another content/master');
  const sub = {
    schema: SLOT_RELEASE_SCHEMA, workspaceId: x.workspaceId, channelId: x.channelId, authorizationId: x.authorizationId,
    planId: x.planId, planVersion: x.planVersion, planDigest: x.planDigest, slotId: x.slotId,
    contentId: m.master.contentId, contentRevision: m.master.revision, manifest: m, rights: x.rights,
  };
  return SlotReleaseSubmissionSchema.parse(sub);
}

const hashFile = (p: string) => {
  const h = createHash('sha256');
  const fd = fs.openSync(p, 'r');
  try {
    const buf = Buffer.alloc(1 << 20);
    let bytes = 0;
    for (let n = fs.readSync(fd, buf, 0, buf.length, null); n > 0; n = fs.readSync(fd, buf, 0, buf.length, null)) {
      h.update(buf.subarray(0, n));
      bytes += n;
    }
    return { sha256: h.digest('hex'), bytes };
  } finally {
    fs.closeSync(fd);
  }
};

/**
 * Writes `<id>.mp4` + `<id>.request.json` into the inbox (never overwrites). The master file must hash to the manifest's
 * master sha256/bytes; the request must fit the publisher's inbox limits (checked here too, so the owner is not sent a
 * request the publisher will reject).
 */
export function writeSlotReleaseRequest(inboxDir: string, x: SlotReleaseInput, masterPath: string, nowIso: string) {
  const sub = buildSlotReleaseSubmission(x);
  const st = fs.lstatSync(masterPath);
  if (!st.isFile()) throw new AppError('VALIDATION_FAILED', 'master is not a regular file');
  const got = hashFile(masterPath);
  if (got.sha256 !== x.manifest.master.sha256 || got.bytes !== x.manifest.master.bytes) throw new AppError('VALIDATION_FAILED', `master file does not match the manifest (sha ${got.sha256.slice(0, 16)}, ${got.bytes} bytes)`);
  if (got.bytes > INBOX_LIMITS.maxMediaBytes) throw new AppError('VALIDATION_FAILED', 'master exceeds the inbox media limit');
  const requestId = `slot-${randomBytes(8).toString('hex')}`;
  const media = `${requestId}.mp4`;
  const name = `${requestId}.request.json`;
  if (!isSafeInboxName(media, /^[A-Za-z0-9._-]{1,128}\.mp4$/) || !isSafeInboxName(name, /^[A-Za-z0-9._-]{1,128}\.request\.json$/)) throw new AppError('VALIDATION_FAILED', 'unsafe inbox name');
  const req = {
    schema: 'wr.inbox.request/1', requestId, kind: 'SLOT_RELEASE', workspaceId: x.workspaceId, channelId: x.channelId, createdAt: nowIso,
    payload: { submission: sub, submissionSha256: sha256Hex(canonicalJson(sub)), media: { file: media, sha256: got.sha256, bytes: got.bytes } },
  };
  const json = JSON.stringify(req);
  if (Buffer.byteLength(json) > INBOX_LIMITS.maxRequestBytes) throw new AppError('VALIDATION_FAILED', `request is ${Buffer.byteLength(json)} bytes (inbox limit ${INBOX_LIMITS.maxRequestBytes})`);
  const dir = fs.realpathSync(inboxDir);
  if (!fs.statSync(dir).isDirectory()) throw new AppError('VALIDATION_FAILED', 'inbox is not a directory');
  fs.copyFileSync(masterPath, path.join(dir, media), fs.constants.COPYFILE_EXCL);
  try {
    fs.writeFileSync(path.join(dir, name), json, { flag: 'wx' });
  } catch (e) {
    fs.rmSync(path.join(dir, media), { force: true }); // our own just-copied file; never leave an orphan master behind
    throw e;
  }
  return { requestId, request: name, media, masterSha256: got.sha256, bytes: got.bytes, submissionSha256: req.payload.submissionSha256, authorizesUpload: false, next: `Invoke-Pub slot-bind ${x.workspaceId} ${x.channelId} ${x.planId} ${x.slotId} ${got.sha256}` };
}
