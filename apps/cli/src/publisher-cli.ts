// WR-01.A5.R1.CP-C owner-facing publisher commands (run as wr-publisher from the sealed release; see publisher-entry.ts).
// Output is one JSON line per step on stdout (the owner's elevated window reads it). No secret, key or token is ever
// printed. Commands that change state re-check the startup invariants first and refuse on any hard problem.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AtomicSealedFs, DpapiCodec, initPublisherKey, loadPublisherAuthority, publisherKeyState, rotatePublisherKey, SealedFileKeychain, systemClock, renameRetry, type Keychain, type OwnerAuthority, type Principal } from '@wr/core';
import { ANALYTICS_PROFILE, analyticsConnectionRef, ownUploadedVideoIds, readMyChannel, runAnalyticsSync, UPLOAD_PROFILE, YOUTUBE_ANALYTICS_SCOPES, anchorPublisherScope, preparePublisherCanaryDb, refreshAccess, runCanaryStatus, runCanaryUpload, SyncLiveTransport, connectionRef, connectionSummary, getCanaryBinding, nodeFetch, parseConnection, ytConnect, ytDisconnect, ytVerify, oauthLifecycle, type OauthIo, InboxLedger, PublisherSpool, hardProblems, humanPlaybackProblems, nodeGlobalPaths, prepareCanaryBinding, preparePlanImport, readInboxJsonFile, sealPlanImport, type PlanImportPrep, publisherScopeExists, recordHumanPlayback, scanInbox, sealCanaryBinding, startupProblems, windowsProbes, type StartupReport, getActiveSlotBinding, prepareSlotBatch, prepareSlotBinding, revokeSlotBatch, revokeSlotBinding, runSlotStatus, runSlotUpload, slotVideoRecord, observeSlotPublicState, persistSlotVideoRecord, sealSlotBatch, sealSlotBinding, slotCredentialRef, type SlotBindingPrep } from '@wr/publishing';
import { createLineReader } from './line-reader.ts';
import { redactDeep, redactSecrets } from './redact.ts';
export { redactSecrets };
import { migrate, openDb, scope, type Db, type Scope } from '@wr/storage';

// CR-A6-08: every line the publisher prints passes the secret mask (errors can echo tokens, codes or upload ids)
const out = (o: unknown) => process.stdout.write(JSON.stringify(redactDeep(o)) + '\n');
const ID = /^[a-z0-9_-]{1,64}$/;

function readRecord(root: string): { pubSid: string; agentSid: string; digest: string } {
  const f = path.join(root, 'deploy-record.json');
  if (fs.lstatSync(f).isSymbolicLink()) throw new Error('DEPLOY_RECORD_LINK');
  const r = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')) as Record<string, unknown>;
  if (typeof r['pubSid'] !== 'string' || typeof r['agentSid'] !== 'string' || typeof r['digest'] !== 'string') throw new Error('DEPLOY_RECORD_INVALID');
  return { pubSid: r['pubSid'], agentSid: r['agentSid'], digest: r['digest'] };
}
function check(root: string): StartupReport {
  return startupProblems(
    { root, record: readRecord(root), env: { ...process.env }, execPath: process.execPath, cwd: process.cwd(), globalPaths: nodeGlobalPaths(), keyState: publisherKeyState(path.join(root, 'data')) },
    windowsProbes(process.env['SystemRoot'] ?? 'C:\\Windows'),
  );
}
/** A7 re-review: the connection status for the studio, without the OAuth client's project number. */
function outboxConnection(c: Parameters<typeof connectionSummary>[0]) {
  const { googleProjectNumber: _omit, ...rest } = connectionSummary(c);
  return rest;
}
function writeOutbox(root: string, name: string, body: unknown) {
  const f = path.join(root, 'outbox', name);
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(body, null, 2), { flag: 'wx' });
  renameRetry(tmp, f);
}
// one shared reader: a second readline on the same stdin could lose lines the first one already buffered.
// A6 S0: reads time out after OWNER_READ_TIMEOUT_MS (returns '', fails closed) so a stuck launcher never hangs forever.
const readLine = createLineReader(process.stdin);

/** Human playback is a SEPARATE explicit owner statement (review P2-3), never implied by the binding phrase. */
async function confirmPlayback(db: Db, authority: OwnerAuthority, owner: Principal, s: Scope, approvalId: string, sha: string): Promise<string> {
  const pPhrase = `PLAYBACK ${approvalId} ${sha.slice(0, 16)} ${randomBytes(4).toString('hex')}`;
  out({ step: 'playback', statement: `I watched and listened to the whole master ${sha} (CP-B ${approvalId}).`, typeExactly: pPhrase, skip: 'type anything else to skip; run record-playback later' });
  if ((await readLine()).trim() !== pPhrase) return 'NOT_RECORDED';
  const rec = recordHumanPlayback(db, systemClock, authority, owner, s, sha, `CP-B ${approvalId}: owner typed the playback confirmation in the elevated window at ${systemClock.nowIso()}`);
  // a record already present for this key is returned unchanged: report it only if it verifies under the current key
  return humanPlaybackProblems(authority, s, rec, sha).length ? 'EXISTING_RECORD_INVALID' : 'RECORDED';
}

/** A7 S5: the upload connection of one scope (DPAPI vault) as a pinned live transport plus a keychain view for one plan account. */
async function openYouTubeUpload(root: string, ws: string, ch: string, accountId: string | null): Promise<{ ok: false; reason: string; fix: string } | { ok: true; channelId: string; transport: SyncLiveTransport; keychain: Keychain; freshenToken: () => Promise<string | null>; lifecycle: ReturnType<typeof oauthLifecycle> }> {
  const vault = new SealedFileKeychain(path.join(root, 'vault', 'youtube'), new DpapiCodec('vault/1'), new AtomicSealedFs());
  const credRef = connectionRef(ws, ch);
  const raw = vault.get(credRef);
  if (!raw) return { ok: false, reason: 'YOUTUBE_NOT_CONNECTED', fix: `yt-connect ${ws} ${ch}` };
  const conn = parseConnection(raw);
  // A7 S6: a Testing-status refresh token past its 7-day life is refused locally (no network call, no retry storm)
  const lifecycle = oauthLifecycle(conn.connectedAt, systemClock.nowIso());
  const renew = `yt-connect ${ws} ${ch} --renew`;
  if (lifecycle.state === 'RECONNECT_REQUIRED') return { ok: false, reason: `RECONNECT_REQUIRED: ${lifecycle.reason}`, fix: renew };
  let accessToken: string;
  try {
    accessToken = (await refreshAccess(nodeFetch, conn)).accessToken;
  } catch (e) {
    const m = (e as Error).message.slice(0, 160);
    return { ok: false, reason: m, fix: m === 'REFRESH_REVOKED_OR_EXPIRED' ? renew : `yt-verify ${ws} ${ch}` };
  }
  // the plan account's credential ref maps onto the ONE vault connection of this scope; any other ref has no token
  const planRef = accountId ? slotCredentialRef(scope(ws, ch), accountId) : null;
  const tokenFor = (ref: string) => (ref === planRef || ref === credRef ? accessToken : null);
  const transport = new SyncLiveTransport({ mode: 'live', tokenFor, appRoot: path.join(root, 'app') });
  const keychain: Keychain = {
    kind: 'os',
    listRefs: () => (planRef ? [planRef] : []),
    get: (ref: string) => (ref === planRef ? 'connected' : null),
    set: () => {
      throw new Error('READ_ONLY');
    },
    delete: () => {
      throw new Error('READ_ONLY');
    },
  };
  const freshenToken = async (): Promise<string | null> => {
    try {
      accessToken = (await refreshAccess(nodeFetch, conn)).accessToken;
      return null;
    } catch (e) {
      return (e as Error).message.slice(0, 120);
    }
  };
  return { ok: true, channelId: conn.channelId, transport, keychain, freshenToken, lifecycle };
}

export async function runPublisherCli(root: string, argv: string[]): Promise<number> {
  const [cmd, ...a] = argv;
  const data = path.join(root, 'data');
  let rep: StartupReport;
  try {
    rep = check(root);
  } catch (e) {
    out({ ok: false, step: 'startup', problems: [`STARTUP_CHECK_FAILED:${(e as Error).message}`.slice(0, 120)] });
    return 2;
  }
  out({ step: 'startup', publishing: rep.publishing, problems: rep.problems });
  if (cmd === 'status') return rep.problems.length ? 1 : 0;
  if (hardProblems(rep).length) {
    out({ ok: false, refused: cmd ?? null, reason: 'HARD_STARTUP_PROBLEMS' });
    return 2;
  }
  const keyCodec = new DpapiCodec('owner-key/2');
  switch (cmd) {
    case 'key-init': {
      const r = initPublisherKey(data, keyCodec, systemClock.nowIso());
      out({ ok: true, step: 'key-init', keyId: r.keyId, retiredLegacyTestOnlyKey: r.retiredLegacy });
      return 0;
    }
    case 'key-rotate': {
      const r = rotatePublisherKey(data, keyCodec, systemClock.nowIso(), a[0] ?? '');
      out({ ok: true, step: 'key-rotate', keyId: r.keyId, revokedKeyId: r.revoked });
      return 0;
    }
    case 'dpapi-probe': {
      // C06/C07 dummy round trip as wr-publisher, then a copy of the sealed blob for the agent-side cross-user test.
      const kc = new SealedFileKeychain(path.join(root, 'vault', 'probe'), new DpapiCodec('vault/1'), new AtomicSealedFs());
      const ref = 'wr/probe/probe/youtube/dummy';
      const dummy = `DUMMY-NOT-A-SECRET-${Date.now().toString(36)}`;
      kc.set(ref, dummy);
      const back = kc.get(ref) === dummy;
      kc.set(ref, dummy + '-2');
      const updated = kc.get(ref) === dummy + '-2';
      const blob = fs.readdirSync(path.join(root, 'vault', 'probe')).find((n) => n.endsWith('.sealed'))!;
      fs.copyFileSync(path.join(root, 'vault', 'probe', blob), path.join(root, 'outbox', 'dpapi-probe.sealed'));
      kc.delete(ref);
      out({ ok: back && updated && kc.get(ref) === null, step: 'dpapi-probe', roundTrip: back, update: updated, deleted: kc.get(ref) === null, blobForAgent: 'outbox\\dpapi-probe.sealed' });
      return back && updated ? 0 : 1;
    }
    case 'scope-init': {
      // publisher.db has no channel rows of its own, and receipts reference channels(workspace_id, id): the owner
      // anchors the scope once here before bind-canary. Only missing anchor rows are created, after the exact phrase.
      const [ws = '', ch = ''] = a;
      if (!ID.test(ws) || !ID.test(ch)) {
        out({ ok: false, step: 'scope-init', reason: 'ARGS_INVALID', usage: 'scope-init <ws> <ch>' });
        return 2;
      }
      if (rep.problems.length) {
        out({ ok: false, step: 'scope-init', reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const db = openDb(path.join(data, 'publisher.db'));
      try {
        migrate(db);
        const s = scope(ws, ch);
        if (publisherScopeExists(db, s)) {
          out({ ok: true, step: 'scope-init', workspaceId: ws, channelId: ch, created: false });
          return 0;
        }
        const phrase = `ANCHOR ${ws} ${ch} ${randomBytes(4).toString('hex')}`;
        out({ step: 'scope-init', workspaceId: ws, channelId: ch, typeExactly: phrase });
        if ((await readLine()).trim() !== phrase) {
          out({ ok: false, step: 'scope-init', reason: 'OWNER_CONFIRMATION_MISMATCH' });
          return 1;
        }
        const created = anchorPublisherScope(db, systemClock.nowIso(), s);
        out({ ok: true, step: 'scope-init', workspaceId: ws, channelId: ch, created: true, workspaceCreated: created.workspace, channelCreated: created.channel });
        return 0;
      } finally {
        db.close();
        process.stdin.pause();
      }
    }
    case 'bind-canary': {
      // a = [ws, ch, approvalId, artifactSha256, assetRightsDigest]: the owner types the ids from the GO; the receipt in
      // inbox is untrusted. Only the BINDING_SUBMISSION for exactly these ids is read (junk stays untouched; review P2-2).
      const [ws = '', ch = '', approvalId = '', sha = '', rightsDigest = ''] = a;
      if (!ID.test(ws) || !ID.test(ch) || !/^wr01-a5r1-cpb-[a-f0-9]{16}$/.test(approvalId) || !/^[a-f0-9]{64}$/.test(sha) || !/^[a-f0-9]{64}$/.test(rightsDigest)) {
        out({ ok: false, step: 'bind-canary', reason: 'ARGS_INVALID', usage: 'bind-canary <ws> <ch> <approvalId> <artifactSha256> <assetRightsDigest>' });
        return 2;
      }
      if (rep.problems.length) {
        out({ ok: false, step: 'bind-canary', reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const authority = loadPublisherAuthority(data, keyCodec);
      const db = openDb(path.join(data, 'publisher.db'));
      try {
        migrate(db);
        const s = scope(ws, ch);
        // checked before the inbox is read, so a missing scope never consumes or rejects a submission
        if (!publisherScopeExists(db, s)) {
          out({ ok: false, step: 'bind-canary', reason: 'SCOPE_NOT_INITIALIZED', fix: `scope-init ${ws} ${ch}` });
          return 2;
        }
        const spool = new PublisherSpool(path.join(data, 'spool'));
        const ledger = new InboxLedger(path.join(data, 'inbox-state'));
        const wanted = (pl: unknown) => {
          // the owner-typed rights digest is part of the selection (re-review P2): a decoy with another rights document,
          // or the real one after an owner typo, is never accepted and never takes a pending slot
          const r = (pl as { receipt?: { approvalId?: unknown; assetRightsDigest?: unknown; artifact?: { artifactSha256?: unknown } } }).receipt;
          return r?.approvalId === approvalId && r?.artifact?.artifactSha256 === sha && r?.assetRightsDigest === rightsDigest;
        };
        const scan = scanInbox({
          inboxDir: path.join(root, 'inbox'), ledger, spool, nowIso: systemClock.nowIso(), offerUnfinished: true,
          select: (r) => r.kind === 'BINDING_SUBMISSION' && r.workspaceId === ws && r.channelId === ch && wanted(r.payload),
        });
        out({ step: 'inbox', offered: scan.accepted.map((r) => r.requestId), rejected: scan.rejected, flooded: scan.flooded });
        let prep: ReturnType<typeof prepareCanaryBinding> | null = null;
        let reqId = '';
        for (const sub of scan.accepted) {
          if (sub.kind !== 'BINDING_SUBMISSION') continue;
          const r = sub.payload.receipt as { artifact?: { sizeBytes?: number } };
          let master: { sha256: string; bytes: number } | null = null;
          try {
            master = spool.refFor(sha, Number(r.artifact?.sizeBytes ?? 0));
          } catch {
            master = null;
          }
          try {
            prep = prepareCanaryBinding(s, sub.payload.receipt, { spoolMaster: master, assetRights: sub.payload.assetRights, expectedApprovalId: approvalId, expectedArtifactSha256: sha, expectedAssetRightsDigest: rightsDigest });
            reqId = sub.requestId;
            break;
          } catch (e) {
            const msg = (e as Error).message.slice(0, 200);
            // a decoy or tampered submission is finished as REJECTED, so it cannot block or shadow the real one
            ledger.markDone(sub.requestId, 'REJECTED', { reason: msg, nowIso: systemClock.nowIso() });
            out({ step: 'inbox', rejectedRequest: sub.requestId, reason: msg });
          }
        }
        if (!prep) {
          out({ ok: false, step: 'bind-canary', reason: 'NO_VALID_BINDING_SUBMISSION' });
          return 1;
        }
        out({ step: 'subject', subject: prep.subject, typeExactly: prep.phrase });
        const typed = await readLine();
        if (typed.trim() !== prep.phrase) {
          // the request stays ACCEPTED and is offered again on the next run (a typo never burns it)
          out({ ok: false, step: 'bind-canary', reason: 'OWNER_CONFIRMATION_MISMATCH', requestKeptForRetry: reqId });
          return 1;
        }
        const owner = authority.mintOwner('owner-console');
        const b = sealCanaryBinding(db, systemClock, authority, owner, s, prep, typed);
        ledger.markDone(reqId, 'DONE', { nowIso: systemClock.nowIso() });
        const playback = await confirmPlayback(db, authority, owner, s, approvalId, sha);
        const res = { ok: playback === 'RECORDED', step: 'bind-canary', approvalId, artifactSha256: sha, assetRightsDigest: b.assetRightsDigest, keyId: b.keyId, boundAt: b.boundAt, validUntil: b.validUntil, authorizesUpload: false, binding: 'TRUSTED_BOUND', humanPlayback: playback };
        writeOutbox(root, `canary-binding-${approvalId}.json`, res);
        out(res);
        return res.ok ? 0 : 1;
      } finally {
        db.close();
        process.stdin.pause();
      }
    }
    case 'record-playback': {
      // separate owner command (re-review P2-a): records human playback for a master that already has a valid trusted
      // binding under the CURRENT key (e.g. after a skipped/mistyped playback phrase, or after an approved rotation)
      const [ws = '', ch = '', approvalId = '', sha = ''] = a;
      if (!ID.test(ws) || !ID.test(ch) || !/^wr01-a5r1-cpb-[a-f0-9]{16}$/.test(approvalId) || !/^[a-f0-9]{64}$/.test(sha)) {
        out({ ok: false, step: 'record-playback', reason: 'ARGS_INVALID', usage: 'record-playback <ws> <ch> <approvalId> <artifactSha256>' });
        return 2;
      }
      if (rep.problems.length) {
        out({ ok: false, step: 'record-playback', reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const authority = loadPublisherAuthority(data, keyCodec);
      const db = openDb(path.join(data, 'publisher.db'));
      try {
        migrate(db);
        const s = scope(ws, ch);
        const b = getCanaryBinding(db, s, approvalId, authority.keyId!);
        if (!b || b.artifactSha256 !== sha) {
          out({ ok: false, step: 'record-playback', reason: 'NO_TRUSTED_BINDING_FOR_THIS_MASTER_UNDER_CURRENT_KEY' });
          return 1;
        }
        const playback = await confirmPlayback(db, authority, authority.mintOwner('owner-console'), s, approvalId, sha);
        out({ ok: playback === 'RECORDED', step: 'record-playback', approvalId, artifactSha256: sha, keyId: authority.keyId, humanPlayback: playback });
        return playback === 'RECORDED' ? 0 : 1;
      } finally {
        db.close();
        process.stdin.pause();
      }
    }
    case 'import-plan': {
      // A6 §5: trusted import of an owner plan authorization. The file is untrusted (studio export); the owner types the
      // plan digest here and the shown phrase; only then the publisher key seals a NEW authorization in publisher.db.
      // the launcher allows no path arguments: the agent drops the export as inbox\plan-authorization-<planDigest>.json
      const [ws = '', ch = '', planDigest = ''] = a;
      if (!ID.test(ws) || !ID.test(ch) || !/^[a-f0-9]{64}$/.test(planDigest) || a.length !== 3) {
        out({ ok: false, step: cmd, reason: 'ARGS_INVALID', usage: 'import-plan <ws> <ch> <planDigest>  (reads inbox\\plan-authorization-<planDigest>.json)' });
        return 2;
      }
      if (rep.problems.length) {
        out({ ok: false, step: cmd, reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const read = readInboxJsonFile(path.join(root, 'inbox'), `plan-authorization-${planDigest}.json`, 4_000_000);
      if (!read.ok) {
        out({ ok: false, step: cmd, reason: `FILE_REFUSED:${read.reason}` });
        return 1;
      }
      const raw = read.value;
      const authority = loadPublisherAuthority(data, keyCodec);
      const db = openDb(path.join(data, 'publisher.db'));
      try {
        migrate(db);
        const s = scope(ws, ch);
        let prep: PlanImportPrep;
        try {
          prep = preparePlanImport(db, s, raw, { planDigest }, systemClock.nowMs());
        } catch (e) {
          out({ ok: false, step: cmd, reason: (e as Error).message.slice(0, 400) });
          return 1;
        }
        if (prep.state === 'ALREADY_IMPORTED') {
          out({ ok: true, step: cmd, state: 'ALREADY_IMPORTED', authorizationId: prep.authorization.id, expiresAt: prep.authorization.expiresAt });
          return 0;
        }
        out({ step: 'subject', subject: prep.subject, typeExactly: prep.phrase });
        const typed = await readLine();
        const owner = authority.mintOwner('owner-console');
        let auth;
        try {
          auth = sealPlanImport(db, systemClock, authority, owner, s, prep, typed);
        } catch (e) {
          out({ ok: false, step: cmd, reason: (e as Error).message.slice(0, 200) });
          return 1;
        }
        const res = { ok: true, step: cmd, authorizationId: auth.id, planId: prep.subject.planId, version: prep.subject.version, planDigest: prep.subject.planDigest, expiresAt: auth.expiresAt, keyId: authority.keyId, authorizesUpload: false };
        writeOutbox(root, `plan-import-${ws}-${ch}-${auth.id}.json`, res);
        out(res);
        return 0;
      } finally {
        db.close();
        process.stdin.pause();
      }
    }
    case 'yt-connect':
    case 'yt-verify':
    case 'yt-disconnect':
    case 'yt-analytics-connect':
    case 'yt-analytics-verify':
    case 'yt-analytics-disconnect': {
      // CP-D: one YouTube channel per scope; tokens live only in the DPAPI vault of wr-publisher (vault\youtube)
      const [ws = '', ch = '', flag] = a;
      const renew = flag === '--renew' && cmd.endsWith('-connect');
      if (!ID.test(ws) || !ID.test(ch) || (flag !== undefined && !renew) || a.length > 3) {
        out({ ok: false, step: cmd, reason: 'ARGS_INVALID', usage: `${cmd} <ws> <ch>${cmd.endsWith('-connect') ? ' [--renew]' : ''}` });
        return 2;
      }
      if (rep.problems.length) {
        out({ ok: false, step: cmd, reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const db = openDb(path.join(data, 'publisher.db'));
      try {
        migrate(db);
        if (!publisherScopeExists(db, scope(ws, ch))) {
          out({ ok: false, step: cmd, reason: 'SCOPE_NOT_INITIALIZED', fix: `scope-init ${ws} ${ch}` });
          return 2;
        }
      } finally {
        db.close();
      }
      const io: OauthIo = {
        out,
        ask: async (name, secret) => {
          out({ step: cmd, ask: name, secret });
          return readLine();
        },
        readLine,
        fetch: nodeFetch,
        vault: new SealedFileKeychain(path.join(root, 'vault', 'youtube'), new DpapiCodec('vault/1'), new AtomicSealedFs()),
        nowIso: () => systemClock.nowIso(),
        nonce: () => randomBytes(4).toString('hex'),
      };
      try {
        // A6: the analytics grant is a separate sealed record with read-only scopes (ANALYTICS_PROFILE)
        const prof = cmd.startsWith('yt-analytics-') ? ANALYTICS_PROFILE : UPLOAD_PROFILE;
        const before = prof.kind === 'analytics' ? io.vault.get(prof.ref(ws, ch)) : null;
        const verb = cmd.endsWith('-connect') ? 'connect' : cmd.endsWith('-verify') ? 'verify' : 'disconnect';
        const code = verb === 'connect' ? await ytConnect(io, ws, ch, prof, { renew }) : verb === 'verify' ? await ytVerify(io, ws, ch, prof) : await ytDisconnect(io, ws, ch, prof);
        // non-secret status for the agent side (channel id/title, scopes, dates); never a token or the client secret
        const raw = io.vault.get(prof.ref(ws, ch));
        const name = prof.kind === 'analytics' ? `youtube-analytics-connection-${ws}-${ch}.json` : `youtube-connection-${ws}-${ch}.json`;
        writeOutbox(root, name, raw ? { connected: true, ...outboxConnection(parseConnection(raw)), scope: { workspaceId: ws, channelId: ch }, checkedAt: systemClock.nowIso(), lastCommand: cmd, lastExit: code } : { connected: false, scope: { workspaceId: ws, channelId: ch }, checkedAt: systemClock.nowIso(), lastCommand: cmd, lastExit: code });
        // Developer Policies III.D.2: revoked in our client => the agent side deletes API analytics data (within 7 days)
        if (prof.kind === 'analytics' && verb === 'disconnect' && before && !raw) {
          let yc = '';
          try { yc = parseConnection(before).channelId; } catch { yc = ''; }
          if (/^UC[A-Za-z0-9_-]{22}$/.test(yc)) writeOutbox(root, `youtube-analytics-revocation-${ws}-${ch}-${Date.now()}.json`, { schemaVersion: 'wr.yt-analytics-revocation/1', channelId: yc, revokedAt: systemClock.nowIso(), revoke: 'OWNER_DISCONNECT', workspaceId: ws, scopeChannelId: ch });
        }
        return code;
      } finally {
        process.stdin.pause();
      }
    }
    case 'yt-analytics-sync': {
      // A6 S1: read-only YouTube Analytics sync with the separate analytics grant; sanitized raw values to the outbox
      const [ws = '', ch = '', daysArg = '28'] = a;
      const days = Number(daysArg);
      if (!ID.test(ws) || !ID.test(ch) || !Number.isInteger(days) || days < 1 || days > 90) {
        out({ ok: false, step: cmd, reason: 'ARGS_INVALID', usage: `${cmd} <ws> <ch> [days 1-90]` });
        return 2;
      }
      if (rep.problems.length) {
        out({ ok: false, step: cmd, reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const vault = new SealedFileKeychain(path.join(root, 'vault', 'youtube'), new DpapiCodec('vault/1'), new AtomicSealedFs());
      const araw = vault.get(analyticsConnectionRef(ws, ch));
      if (!araw) {
        out({ ok: false, step: cmd, reason: 'ANALYTICS_NOT_CONNECTED', fix: `yt-analytics-connect ${ws} ${ch}` });
        return 2;
      }
      const conn = parseConnection(araw);
      const upRaw = vault.get(connectionRef(ws, ch));
      if (upRaw && parseConnection(upRaw).channelId !== conn.channelId) {
        out({ ok: false, step: cmd, reason: 'CHANNEL_MISMATCH_WITH_UPLOAD_CONNECTION' });
        return 1;
      }
      let token: string;
      try {
        token = (await refreshAccess(nodeFetch, conn, YOUTUBE_ANALYTICS_SCOPES)).accessToken;
        const me = await readMyChannel(nodeFetch, token);
        if (me.channelId !== conn.channelId) {
          out({ ok: false, step: cmd, reason: 'CHANNEL_MISMATCH', bound: conn.channelId, tokenChannel: me.channelId });
          return 1;
        }
      } catch (e) {
        const m = (e as Error).message;
        out({ ok: false, step: cmd, reason: m, fix: m === 'REFRESH_REVOKED_OR_EXPIRED' ? `yt-analytics-connect ${ws} ${ch} --renew (keeps stored analytics; disconnect only to stop analytics and purge)` : `yt-analytics-verify ${ws} ${ch}` });
        return 1;
      }
      const checkedAt = systemClock.nowIso();
      const db = openDb(path.join(data, 'publisher.db'));
      let videoIds: string[];
      try {
        migrate(db);
        videoIds = ownUploadedVideoIds(db, scope(ws, ch));
      } finally {
        db.close();
      }
      const doc = await runAnalyticsSync({ fetch: nodeFetch, accessToken: token, channelId: conn.channelId, nowIso: systemClock.nowIso(), videoIds, days, authorizationCheckedAt: checkedAt });
      writeOutbox(root, `youtube-analytics-${ws}-${ch}-${doc.syncedAt.replace(/[^0-9]/g, '').slice(0, 14)}.json`, doc);
      out({ ok: true, step: cmd, window: `${doc.startDate}..${doc.endDate}`, requests: doc.requests, stoppedEarly: doc.stoppedEarly, reports: doc.reports.map((r) => `${r.id}${r.videoId ? ':' + r.videoId : ''}=${r.status}${r.rows.length ? `(${r.rows.length})` : ''}`) });
      return doc.stoppedEarly ? 1 : 0;
    }
    case 'yt-canary-upload':
    case 'yt-canary-status': {
      // CP-E: the ONE private canary upload (narrow path, see private-canary.ts); status is read-only reconcile
      const [ws = '', ch = '', approvalId = ''] = a;
      if (!ID.test(ws) || !ID.test(ch) || !/^wr01-a5r1-cpb-[a-f0-9]{16}$/.test(approvalId)) {
        out({ ok: false, step: cmd, reason: 'ARGS_INVALID', usage: `${cmd} <ws> <ch> <approvalId>` });
        return 2;
      }
      if (rep.problems.length) {
        out({ ok: false, step: cmd, reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const s = scope(ws, ch);
      const vault = new SealedFileKeychain(path.join(root, 'vault', 'youtube'), new DpapiCodec('vault/1'), new AtomicSealedFs());
      const credRef = connectionRef(ws, ch);
      const raw = vault.get(credRef);
      if (!raw) {
        out({ ok: false, step: cmd, reason: 'YOUTUBE_NOT_CONNECTED', fix: `yt-connect ${ws} ${ch}` });
        return 2;
      }
      const conn = parseConnection(raw);
      let accessToken: string;
      try {
        accessToken = (await refreshAccess(nodeFetch, conn)).accessToken;
      } catch (e) {
        out({ ok: false, step: cmd, reason: (e as Error).message, fix: `yt-verify ${ws} ${ch}` });
        return 1;
      }
      const authority = loadPublisherAuthority(data, keyCodec);
      const db = openDb(path.join(data, 'publisher.db'));
      try {
        preparePublisherCanaryDb(db, systemClock);
        if (!publisherScopeExists(db, s)) {
          out({ ok: false, step: cmd, reason: 'SCOPE_NOT_INITIALIZED', fix: `scope-init ${ws} ${ch}` });
          return 2;
        }
        const transport = new SyncLiveTransport({ mode: 'live', tokenFor: (ref) => (ref === credRef ? accessToken : null), appRoot: path.join(root, 'app') });
        // review P2-a: a fresh access token right before the upload (the owner may have paused at the phrase)
        const freshenToken = async (): Promise<string | null> => {
          try {
            accessToken = (await refreshAccess(nodeFetch, conn)).accessToken;
            return null;
          } catch (e) {
            return (e as Error).message.slice(0, 120);
          }
        };
        const deps = { db, clock: systemClock, authority, spool: new PublisherSpool(path.join(data, 'spool')), transport, connectedChannelId: conn.channelId, credentialRef: credRef, out, readLine, freshenToken };
        return cmd === 'yt-canary-upload' ? await runCanaryUpload(deps, s, approvalId) : runCanaryStatus(deps, s, approvalId);
      } finally {
        db.close();
        process.stdin.pause();
      }
    }
    case 'slot-bind': {
      // A7 S5: bind ONE slot of an imported plan to ONE exact master (inbox SLOT_RELEASE, untrusted). The owner types the
      // plan id, slot id and master sha here; playback and binding are two separate typed phrases. Authorizes no upload.
      const [ws = '', ch = '', planId = '', slotId = '', sha = ''] = a;
      if (!ID.test(ws) || !ID.test(ch) || !ID.test(planId) || !ID.test(slotId) || !/^[a-f0-9]{64}$/.test(sha) || a.length !== 5) {
        out({ ok: false, step: cmd, reason: 'ARGS_INVALID', usage: 'slot-bind <ws> <ch> <planId> <slotId> <masterSha256>' });
        return 2;
      }
      if (rep.problems.length) {
        out({ ok: false, step: cmd, reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const s = scope(ws, ch);
      const authority = loadPublisherAuthority(data, keyCodec);
      const db = openDb(path.join(data, 'publisher.db'));
      try {
        preparePublisherCanaryDb(db, systemClock);
        if (!publisherScopeExists(db, s)) {
          out({ ok: false, step: cmd, reason: 'SCOPE_NOT_INITIALIZED', fix: `scope-init ${ws} ${ch}` });
          return 2;
        }
        const yt = await openYouTubeUpload(root, ws, ch, null);
        if (!yt.ok) {
          out({ ok: false, step: cmd, reason: yt.reason, fix: yt.fix });
          return 2;
        }
        const spool = new PublisherSpool(path.join(data, 'spool'));
        const ledger = new InboxLedger(path.join(data, 'inbox-state'));
        const scan = scanInbox({
          inboxDir: path.join(root, 'inbox'), ledger, spool, nowIso: systemClock.nowIso(), offerUnfinished: true,
          select: (r) => {
            const sub = (r.payload as { submission?: { planId?: unknown; slotId?: unknown; manifest?: { master?: { sha256?: unknown } } } }).submission;
            return r.kind === 'SLOT_RELEASE' && r.workspaceId === ws && r.channelId === ch && sub?.planId === planId && sub?.slotId === slotId && sub?.manifest?.master?.sha256 === sha;
          },
        });
        out({ step: 'inbox', offered: scan.accepted.map((r) => r.requestId), rejected: scan.rejected, flooded: scan.flooded });
        const owner = authority.mintOwner('owner-console');
        let prep: SlotBindingPrep | null = null;
        let reqId = '';
        let facts = { expected: { planId, slotId, artifactSha256: sha }, spoolMaster: null as { sha256: string; bytes: number } | null, connectedChannelId: yt.channelId };
        for (const sub of scan.accepted) {
          if (sub.kind !== 'SLOT_RELEASE') continue;
          facts = { ...facts, spoolMaster: sub.media.sha256 === sha ? { sha256: sub.media.sha256, bytes: sub.media.bytes } : null };
          const tryPrep = () => prepareSlotBinding(db, authority, systemClock, s, sub.payload.submission, facts);
          try {
            prep = tryPrep();
          } catch (e) {
            const details = ((e as { details?: unknown }).details as string[] | undefined) ?? [];
            if (details.length === 1 && details[0] === 'HUMAN_PLAYBACK_PENDING_OWNER') {
              // playback is a SEPARATE explicit statement about this exact master (never implied by the bind phrase)
              const pPhrase = `PLAYBACK ${slotId} ${sha.slice(0, 16)} ${randomBytes(4).toString('hex')}`;
              out({ step: 'playback', statement: `I watched and listened to the whole master ${sha} for slot ${slotId}.`, typeExactly: pPhrase });
              if ((await readLine()).trim() !== pPhrase) {
                out({ ok: false, step: cmd, reason: 'PLAYBACK_NOT_CONFIRMED', requestKeptForRetry: sub.requestId });
                return 1;
              }
              recordHumanPlayback(db, systemClock, authority, owner, s, sha, `slot ${planId}/${slotId}: owner typed the playback confirmation in the elevated window at ${systemClock.nowIso()}`);
              try {
                prep = tryPrep();
              } catch (e2) {
                out({ ok: false, step: cmd, reason: (e2 as Error).message.slice(0, 400), requestKeptForRetry: sub.requestId });
                return 1;
              }
            } else {
              const msg = (e as Error).message.slice(0, 400);
              ledger.markDone(sub.requestId, 'REJECTED', { reason: msg.slice(0, 200), nowIso: systemClock.nowIso() });
              out({ step: 'inbox', rejectedRequest: sub.requestId, reason: msg });
              continue;
            }
          }
          reqId = sub.requestId;
          break;
        }
        if (!prep) {
          out({ ok: false, step: cmd, reason: 'NO_VALID_SLOT_RELEASE_SUBMISSION' });
          return 1;
        }
        const { rights: _r, ...shown } = prep.subject;
        out({ step: 'subject', subject: { ...shown, rightsReceipts: prep.subject.rights.receipts.length }, typeExactly: prep.phrase });
        const typed = await readLine();
        if (typed.trim() !== prep.phrase) {
          out({ ok: false, step: cmd, reason: 'OWNER_CONFIRMATION_MISMATCH', requestKeptForRetry: reqId });
          return 1;
        }
        let b;
        try {
          b = sealSlotBinding(db, systemClock, authority, owner, s, prep, typed, facts);
        } catch (e) {
          out({ ok: false, step: cmd, reason: (e as Error).message.slice(0, 300) });
          return 1;
        }
        ledger.markDone(reqId, 'DONE', { nowIso: systemClock.nowIso() });
        const res = { ok: true, step: cmd, planId, slotId, artifactSha256: sha, metadataDigest: b.metadataDigest, rightsDigest: b.rightsDigest, channelId: b.destination.channelId, validUntil: b.validUntil, keyId: b.keyId, authorizesUpload: false, next: `Invoke-Pub slot-upload ${ws} ${ch} ${planId} ${slotId}` };
        writeOutbox(root, `slot-binding-${ws}-${ch}-${planId}-${slotId}.json`, res);
        out(res);
        return 0;
      } finally {
        db.close();
        process.stdin.pause();
      }
    }
    case 'slot-upload':
    case 'slot-status':
    case 'slot-revoke': {
      // slot-upload: ONE private upload of a bound slot through the general dispatcher (owner phrase, or a sealed batch id
      // as 5th argument); slot-status: read-only status + reconcile; slot-revoke: blocks the binding (fail-safe)
      const [ws = '', ch = '', planId = '', slotId = '', batchId] = a;
      const argsOk = ID.test(ws) && ID.test(ch) && ID.test(planId) && ID.test(slotId) && (cmd === 'slot-upload' ? a.length === 4 || (a.length === 5 && /^sb-[a-f0-9]{12}$/.test(batchId ?? '')) : a.length === 4);
      if (!argsOk) {
        out({ ok: false, step: cmd, reason: 'ARGS_INVALID', usage: `${cmd} <ws> <ch> <planId> <slotId>${cmd === 'slot-upload' ? ' [batchId]' : ''}` });
        return 2;
      }
      if (rep.problems.length) {
        out({ ok: false, step: cmd, reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const s = scope(ws, ch);
      const authority = loadPublisherAuthority(data, keyCodec);
      const db = openDb(path.join(data, 'publisher.db'));
      try {
        preparePublisherCanaryDb(db, systemClock);
        if (cmd === 'slot-revoke') {
          const done = revokeSlotBinding(db, systemClock, authority.mintOwner('owner-console'), s, planId, slotId, 'owner revoked in the elevated window');
          out({ ok: true, step: cmd, planId, slotId, revoked: done, note: done ? 'binding revoked; it can never upload' : 'no active binding' });
          return 0;
        }
        const bound = getActiveSlotBinding(db, s, planId, slotId);
        const yt = await openYouTubeUpload(root, ws, ch, bound?.destination.accountId ?? null);
        if (!yt.ok) {
          out({ ok: false, step: cmd, reason: yt.reason, fix: yt.fix });
          return 2;
        }
        out({ step: 'oauth', lifecycle: yt.lifecycle });
        const deps = { db, clock: systemClock, authority, spool: new PublisherSpool(path.join(data, 'spool')), transport: yt.transport, keychain: yt.keychain, connectedChannelId: yt.channelId, out, readLine, freshenToken: yt.freshenToken };
        const code = cmd === 'slot-upload' ? await runSlotUpload(deps, s, planId, slotId, batchId ? { batchId } : {}) : runSlotStatus(deps, s, planId, slotId);
        // A7-24: which slot this video belongs to, for the studio's learning view. Only for a VERIFIED (PUBLISHED) upload; every
        // label comes from the sealed slot binding. F06: slot-status also reads the video's privacy once (read-only); only an
        // observed `public` sets publicAt. F04: an existing record is replaced only when its identity matches exactly, keeping
        // the first uploadedAt and the first public observation; a conflicting or unreadable record is kept and reported.
        const obs = cmd === 'slot-status' && code === 0 ? observeSlotPublicState(deps, s, planId, slotId) : undefined;
        if (obs) out(obs.ok ? { step: 'slot-public-check', privacy: obs.privacy, public: obs.privacy === 'public' } : { step: 'slot-public-check', ok: false, reason: obs.reason });
        const rec = slotVideoRecord(db, s, planId, slotId, systemClock.nowIso(), obs);
        if (rec) {
          const w = persistSlotVideoRecord(path.join(root, 'outbox'), s, planId, slotId, rec);
          if (w.action === 'CONFLICT') {
            out({ ok: false, step: 'slot-record', reason: w.reason, note: 'the existing record was kept; nothing was overwritten' });
            // the upload itself stands (never retried); a non-zero exit makes the owner resolve the record by hand
            return code === 0 ? 3 : code;
          }
        }
        return code;
      } finally {
        db.close();
        process.stdin.pause();
      }
    }
    case 'slot-batch':
    case 'slot-batch-revoke': {
      // A7-31 bounded batch contract (owner phrase): listed slots of ONE imported plan, max uploads, days. Each slot still
      // needs its own sealed binding (exact master + playback). Never blanket authority; revocable.
      const [ws = '', ch = '', first = '', ...rest] = a;
      if (rep.problems.length) {
        out({ ok: false, step: cmd, reason: 'PUBLISHER_NOT_ENABLED', problems: rep.problems });
        return 2;
      }
      const s = scope(ws, ch);
      if (cmd === 'slot-batch-revoke') {
        if (!ID.test(ws) || !ID.test(ch) || !/^sb-[a-f0-9]{12}$/.test(first) || rest.length) {
          out({ ok: false, step: cmd, reason: 'ARGS_INVALID', usage: 'slot-batch-revoke <ws> <ch> <batchId>' });
          return 2;
        }
        const authority = loadPublisherAuthority(data, keyCodec);
        const db = openDb(path.join(data, 'publisher.db'));
        try {
          preparePublisherCanaryDb(db, systemClock);
          revokeSlotBatch(db, systemClock, authority.mintOwner('owner-console'), s, first, 'owner revoked in the elevated window');
          out({ ok: true, step: cmd, batchId: first, revoked: true });
          return 0;
        } finally {
          db.close();
        }
      }
      const [maxS = '', daysS = '', ...slotIds] = rest;
      if (!ID.test(ws) || !ID.test(ch) || !ID.test(first) || !/^[0-9]{1,2}$/.test(maxS) || !/^[0-9]{1,2}$/.test(daysS) || !slotIds.length || slotIds.some((x) => !ID.test(x))) {
        out({ ok: false, step: cmd, reason: 'ARGS_INVALID', usage: 'slot-batch <ws> <ch> <authorizationId> <maxUploads> <days> <slotId> [slotId...]' });
        return 2;
      }
      const authority = loadPublisherAuthority(data, keyCodec);
      const db = openDb(path.join(data, 'publisher.db'));
      try {
        preparePublisherCanaryDb(db, systemClock);
        let prep;
        try {
          prep = prepareSlotBatch(db, authority, systemClock, s, { authorizationId: first, slotIds, maxUploads: Number(maxS), days: Number(daysS) });
        } catch (e) {
          out({ ok: false, step: cmd, reason: (e as Error).message.slice(0, 400) });
          return 1;
        }
        out({ step: 'subject', subject: prep.subject, typeExactly: prep.phrase });
        const typed = await readLine();
        try {
          const b = sealSlotBatch(db, systemClock, authority, authority.mintOwner('owner-console'), s, prep, typed);
          out({ ok: true, step: cmd, batchId: b.batchId, slots: b.slotIds, maxUploads: b.maxUploads, validUntil: b.validUntil });
          return 0;
        } catch (e) {
          out({ ok: false, step: cmd, reason: (e as Error).message.slice(0, 200) });
          return 1;
        }
      } finally {
        db.close();
        process.stdin.pause();
      }
    }
    case 'inbox-reject': {
      // owner purge: finish one ACCEPTED-but-unfinished request as REJECTED (frees its pending slot)
      const id = a[0] ?? '';
      if (!/^[A-Za-z0-9._-]{1,128}$/.test(id)) {
        out({ ok: false, step: 'inbox-reject', reason: 'ARGS_INVALID' });
        return 2;
      }
      const rec = new InboxLedger(path.join(data, 'inbox-state')).markDone(id, 'REJECTED', { reason: 'OWNER_PURGED', nowIso: systemClock.nowIso() });
      out({ ok: true, step: 'inbox-reject', requestId: id, state: rec.state });
      return 0;
    }
    default:
      out({ ok: false, reason: 'UNKNOWN_COMMAND', commands: ['status', 'key-init', 'key-rotate <currentKeyId>', 'dpapi-probe', 'scope-init <ws> <ch>', 'bind-canary <ws> <ch> <approvalId> <sha256> <assetRightsDigest>', 'record-playback <ws> <ch> <approvalId> <sha256>', 'inbox-reject <requestId>', 'import-plan <ws> <ch> <planDigest>', 'yt-connect <ws> <ch> [--renew]', 'yt-verify <ws> <ch>', 'yt-disconnect <ws> <ch>', 'yt-canary-upload <ws> <ch> <approvalId>', 'yt-canary-status <ws> <ch> <approvalId>', 'yt-analytics-connect <ws> <ch> [--renew]', 'yt-analytics-verify <ws> <ch>', 'yt-analytics-disconnect <ws> <ch>', 'yt-analytics-sync <ws> <ch> [days]', 'slot-bind <ws> <ch> <planId> <slotId> <masterSha256>', 'slot-upload <ws> <ch> <planId> <slotId> [batchId]', 'slot-status <ws> <ch> <planId> <slotId>', 'slot-revoke <ws> <ch> <planId> <slotId>', 'slot-batch <ws> <ch> <authorizationId> <maxUploads> <days> <slotId...>', 'slot-batch-revoke <ws> <ch> <batchId>'] });
      return 2;
  }
}
