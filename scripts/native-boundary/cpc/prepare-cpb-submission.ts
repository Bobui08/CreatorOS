// WR-01.A5.R1.CP-C: writes the CP-B BINDING_SUBMISSION (receipt + asset rights + approved master) into an inbox dir.
// Run in a NORMAL (non-elevated) shell: node scripts\native-boundary\cpc\prepare-cpb-submission.ts <inboxDir>
// The publisher treats all of it as untrusted: bind-canary re-hashes the master in its own spool, re-hashes the rights
// document and compares both, plus the ids, with the values the owner types. Nothing here is signed.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson, sha256Hex } from '../../../packages/contracts/src/index.ts';

const inbox = process.argv[2];
if (!inbox || !fs.statSync(inbox).isDirectory()) throw new Error('usage: prepare-cpb-submission.ts <inboxDir>');
const repo = path.resolve(import.meta.dirname, '..', '..', '..');
const cpb = path.join(repo, 'docs', 'wr-01', 'a5-r1', 'cp-b');
const receipt = JSON.parse(fs.readFileSync(path.join(cpb, 'OWNER_PLAYBACK_RECEIPT.json'), 'utf8')) as Record<string, any>;
const assetRights = JSON.parse(fs.readFileSync(path.join(cpb, 'asset-rights.json'), 'utf8')) as Record<string, unknown>;
const src: string = receipt.artifact.path;
const want: string = receipt.artifact.artifactSha256;
const bytes = fs.readFileSync(src);
const got = createHash('sha256').update(bytes).digest('hex');
if (got !== want || bytes.length !== receipt.artifact.sizeBytes) throw new Error(`master does not match the receipt (${got})`);
const media = 'cpb-master.mp4';
const reqName = 'cpb-binding.request.json';
for (const n of [media, reqName]) if (fs.existsSync(path.join(inbox, n))) throw new Error(`${n} already exists in the inbox: refuse to overwrite`);
fs.writeFileSync(path.join(inbox, media), bytes, { flag: 'wx' });
const req = {
  schema: 'wr.inbox.request/1',
  requestId: `cpb-bind-${randomBytes(6).toString('hex')}`,
  kind: 'BINDING_SUBMISSION',
  workspaceId: 'wr01',
  channelId: 'yt-canary',
  createdAt: new Date().toISOString(),
  payload: { receipt, receiptSha256: sha256Hex(canonicalJson(receipt)), assetRights, assetRightsDigest: sha256Hex(canonicalJson(assetRights)), media: { file: media, sha256: got, bytes: bytes.length } },
};
fs.writeFileSync(path.join(inbox, reqName), JSON.stringify(req), { flag: 'wx' });
process.stdout.write(JSON.stringify({ ok: true, requestId: req.requestId, masterSha256: got, bytes: bytes.length, assetRightsDigest: req.payload.assetRightsDigest }) + '\n');
