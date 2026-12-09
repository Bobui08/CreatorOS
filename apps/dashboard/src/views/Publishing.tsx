import { api, chPath } from '../api.ts';
import { NeedChannel, ResourceView, Section, StateChip, Tag, fmtTime, short, useAction, useApp, useResource } from '../ui.tsx';

/**
 * WR-01.A5 Publishing view (FIXTURE only). Shows capability evidence levels, per-destination states (A5 projection with
 * their evidence), and owner approvals bound to the exact master SHA and schedule. The only action is owner revoke.
 * Approve / playback / manual-record stay owner CLI commands. Nothing here uploads, schedules or publishes.
 */
interface Cap { provider: string; id: string; level: string; value: unknown }
interface Caps { LIVE_PUBLISHING_READY: string; A5_SECURITY_GATE: string; SECURITY_BOUNDARY_NATIVE: string; TIKTOK: string; capabilityVersion: string; records: Cap[] }
interface QIntent { intentId: string; contentId: string; destination: string; accountId: string; stored: string; a5: string; evidence: string; reason: string | null; remoteId: string | null; remoteScheduledFor: string | null }
interface QApproval { id: string; destination: string; accountId: string; contentId: string; masterSha256: string; manifestDigest: string; scheduleUtc: string | null; timezone: string; expiresAt: string; revoked: boolean; usedBy: string | null; mode: string }
interface Queue { intents: QIntent[]; approvals: QApproval[]; remoteEffectsNeedingAttention: QIntent[] }

const tone = (level: string) => (level === 'DOC_VERIFIED' || level === 'FIXTURE_VERIFIED' ? 'info' : level === 'UNKNOWN' ? 'warn' : 'danger');

export function PublishingView() {
  const { channelId } = useApp();
  const caps = useResource<Caps>('/api/publishing/capabilities');
  return (
    <div className="view" data-testid="view-publishing">
      <div className="view-head">
        <h1 className="view-title">Publishing (A5)</h1>
      </div>
      <ResourceView res={caps} label="Loading capabilities…">
        {(c) => (
          <>
            <div className="banner banner-warn" data-testid="publishing-flags" role="status">
              <strong>FIXTURE ONLY</strong>. Live publishing ready: <strong>{c.LIVE_PUBLISHING_READY}</strong>. Security gate: <strong>{c.A5_SECURITY_GATE}</strong> (native isolation {c.SECURITY_BOUNDARY_NATIVE}). TikTok:{' '}
              <strong>{c.TIKTOK}</strong>. Nothing on this page uploads, schedules or publishes.
            </div>
            <Section title="Capability evidence" testId="capability-summary">
              <p className="small mono break">Evidence version: {c.capabilityVersion}</p>
              <div className="table-wrap"><table className="table">
                <thead>
                  <tr><th scope="col">Provider</th><th scope="col">Docs</th><th scope="col">Unknown</th><th scope="col">Blocked</th></tr>
                </thead>
                <tbody>
                  {['youtube', 'facebook', 'tiktok', 'composio'].map((p) => {
                    const r = c.records.filter((x) => x.provider === p);
                    return (
                      <tr key={p} data-testid={`cap-${p}`}>
                        <th scope="row">{p}</th>
                        <td><Tag tone={tone('DOC_VERIFIED')}>{r.filter((x) => x.level === 'DOC_VERIFIED' || x.level === 'FIXTURE_VERIFIED').length}</Tag></td>
                        <td><Tag tone={tone('UNKNOWN')}>{r.filter((x) => x.level === 'UNKNOWN').length}</Tag></td>
                        <td><Tag tone={tone('BLOCKED')}>{r.filter((x) => x.level === 'BLOCKED' || x.level === 'UNSUPPORTED').length}</Tag></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            </Section>
          </>
        )}
      </ResourceView>
      {channelId ? <ConnectionsForChannel ch={channelId} /> : null}
      {channelId ? <QueueForChannel ch={channelId} /> : <NeedChannel />}
    </div>
  );
}

function QueueForChannel({ ch }: { ch: string }) {
  const q = useResource<Queue>(chPath(ch, '/publishing/queue'), { pollMs: 5000 });
  const { notify } = useApp();
  const { busy, run } = useAction();
  const revoke = async (id: string) => {
    const r = await run(`revoke ${id}`, () => api.post(chPath(ch, `/publishing/approvals/${encodeURIComponent(id)}/revoke`), { reason: 'owner revoked in dashboard' }));
    if (r) {
      notify('Approval revoked locally. Anything already scheduled remotely is NOT cancelled automatically.');
      q.reload();
    }
  };
  return (
    <ResourceView res={q} label="Loading publishing queue…">
      {(d) => (
        <>
          {d.remoteEffectsNeedingAttention.length > 0 && (
            <div className="banner banner-danger" data-testid="remote-effects" role="alert">
              {d.remoteEffectsNeedingAttention.length} destination(s) with a possible or confirmed remote effect. Revoke or emergency stop does not take these down.
            </div>
          )}
          <Section title="Destinations" testId="publishing-queue">
            {d.intents.length === 0 ? (
              <p className="small">No destination intents yet.</p>
            ) : (
              <div className="table-wrap"><table className="table">
                <thead>
                  <tr><th scope="col">Destination</th><th scope="col">Content</th><th scope="col">A5 state</th><th scope="col">Evidence</th><th scope="col">Remote</th><th scope="col">Reason</th></tr>
                </thead>
                <tbody>
                  {d.intents.map((i) => (
                    <tr key={i.intentId} data-testid={`intent-${i.destination}`}>
                      <th scope="row">{i.destination} <span className="small mono">{i.accountId}</span></th>
                      <td className="mono small">{i.contentId}</td>
                      <td><StateChip state={i.a5} /></td>
                      <td><Tag tone={i.evidence === 'OWNER_REPORTED' || i.evidence === 'FIXTURE' ? 'warn' : 'muted'}>{i.evidence}</Tag></td>
                      <td className="mono small">{i.remoteId ? short(i.remoteId) : '—'} {i.remoteScheduledFor && fmtTime(i.remoteScheduledFor)}</td>
                      <td className="small">{i.reason ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Section>
          <Section title="Owner approvals (exact master and schedule)" testId="publishing-approvals">
            {d.approvals.length === 0 ? (
              <p className="small">No release approvals. Approve with the owner CLI: wr publish approve &lt;ch&gt; --file scope.json</p>
            ) : (
              <div className="table-wrap"><table className="table">
                <thead>
                  <tr><th scope="col">Approval</th><th scope="col">Destination</th><th scope="col">Master SHA-256</th><th scope="col">Schedule (UTC)</th><th scope="col">Expires</th><th scope="col">Status</th><th scope="col">Action</th></tr>
                </thead>
                <tbody>
                  {d.approvals.map((a) => (
                    <tr key={a.id} data-testid={`approval-${a.id}`}>
                      <th scope="row" className="mono small">{a.id}</th>
                      <td>{a.destination} <Tag tone="warn">{a.mode}</Tag></td>
                      <td className="mono small break" data-testid="approval-sha">{a.masterSha256}</td>
                      <td className="mono small">{a.scheduleUtc ?? 'immediate (private)'} <span className="small">{a.timezone}</span></td>
                      <td className="small">{fmtTime(a.expiresAt)}</td>
                      <td>{a.revoked ? <StateChip state="REVOKED" /> : a.usedBy ? <StateChip state="USED" /> : <StateChip state="APPROVED" />}</td>
                      <td>
                        {!a.revoked && (
                          <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={() => revoke(a.id)} data-testid={`revoke-${a.id}`} aria-label={`Revoke approval ${a.id}`}>
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}
          </Section>
        </>
      )}
    </ResourceView>
  );
}

/** A7-21 / S11: grant state and the Testing-status refresh expiry, from the publisher's non-secret status files. Read-only. */
interface Conn { kind: string; state: string; reason?: string; scopeVerified?: boolean; identityVerified?: boolean; checkedAt?: string | null; connectedAt?: string | null; channelId?: string | null; scopes?: string[]; lifecycle?: { state: string; estimatedRefreshExpiry: string | null; reason: string } }
function ConnectionsForChannel({ ch }: { ch: string }) {
  const res = useResource<{ upload: Conn; analytics: Conn; note: string }>(chPath(ch, '/youtube/connections'));
  return (
    <Section title="YouTube grants (expiry, no secrets)" testId="yt-connections">
      <ResourceView res={res} label="Loading grants…">
        {(c) => (
          <>
            <div className="table-wrap"><table className="table small">
              <thead><tr><th scope="col">Grant</th><th scope="col">State</th><th scope="col">Channel</th><th scope="col">Refresh expiry (estimate)</th><th scope="col">Last check</th></tr></thead>
              <tbody>
                {[c.upload, c.analytics].map((g) => (
                  <tr key={g.kind} data-testid={`yt-conn-${g.kind}`}>
                    <th scope="row">{g.kind}</th>
                    <td><StateChip state={g.state} />{g.lifecycle ? <> <StateChip state={g.lifecycle.state} /> <span className="small muted">expiry estimate</span></> : null}{g.reason ? <span className="small muted"> · {g.reason}</span> : null}</td>
                    <td className="mono">{g.channelId ?? '—'}</td>
                    <td>{g.lifecycle?.estimatedRefreshExpiry ? fmtTime(g.lifecycle.estimatedRefreshExpiry) : '—'} <span className="small muted">{g.lifecycle?.reason ?? ''}</span></td>
                    <td>{g.checkedAt ? fmtTime(g.checkedAt) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <p className="small muted">{c.note}</p>
          </>
        )}
      </ResourceView>
    </Section>
  );
}
