import { useEffect, useState } from 'react';
import { api, chPath, seg } from '../api.ts';
import type { Channel } from '../types.ts';
import type { ProductionArtifact, ProductionReceipts, ProductionStatus } from '../production-types.ts';
import { NeedChannel, ResourceView, Section, StateChip, Tag, fmtTime, short, useAction, useApp, useResource } from '../ui.tsx';

/**
 * WR-01.A4 Production view. Reads production requests of the selected channel; the only mutations are owner actions
 * (channel pause/resume, cancel, retry, human playback review). Nothing here publishes or approves publishing.
 */
export function ProductionView() {
  const { channelId } = useApp();
  if (!channelId) return <NeedChannel />;
  return <ProductionForChannel ch={channelId} />;
}

function ProductionForChannel({ ch }: { ch: string }) {
  const list = useResource<ProductionStatus[]>(chPath(ch, '/production/requests'), { pollMs: 5000 });
  const channel = useResource<Channel & { paused: boolean }>(chPath(ch));
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => setSel(null), [ch]);
  const { busy, run } = useAction();
  const paused = channel.data?.paused ?? false;
  const togglePause = () => run('pause', () => api.post(chPath(ch, '/pause'), { paused: !paused }));
  const selected = list.data?.find((r) => r.requestId === sel) ?? list.data?.[0] ?? null;
  return (
    <div className="view" data-testid="view-production">
      <div className="view-head">
        <h1 className="view-title">Production (A4)</h1>
        <button type="button" className="btn" onClick={togglePause} disabled={busy !== null || !channel.data} data-testid="production-pause">
          {paused ? 'Resume channel' : 'Pause channel'}
        </button>
      </div>
      <div className="banner banner-warn" data-testid="production-banner">
        <strong>SIMULATION / NO LIVE PUBLISHING.</strong> Production creates review-ready masters only. REVIEW_READY is not publish approval; no publish intents are created.
        {paused && (
          <>
            {' '}
            <span className="chip chip-warn" data-testid="production-paused">
              CHANNEL PAUSED
            </span>
          </>
        )}
      </div>
      <ProfileSummary ch={ch} />
      <ResourceView res={list} label="Loading production requests…" isEmpty={(d) => d.length === 0} emptyText="No production requests on this channel yet (create one with `wr production request`).">
        {(rows) => (
          <>
            <Section title="Requests" testId="production-requests">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Request</th>
                      <th>Mode</th>
                      <th>Engine</th>
                      <th>Status</th>
                      <th>Release</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.requestId} data-testid={`production-row-${r.requestId}`} className={selected?.requestId === r.requestId ? 'active' : undefined}>
                        <td>
                          <button type="button" className="link mono" onClick={() => setSel(r.requestId)} data-testid={`production-open-${r.requestId}`}>
                            {r.requestId}
                          </button>
                        </td>
                        <td>{r.mode}</td>
                        <td>
                          <EngineTag label={r.label.engine} testId={`production-engine-${r.requestId}`} />
                        </td>
                        <td>
                          <StateChip state={r.status} />
                        </td>
                        <td>
                          <StateChip state={r.release.state} />
                        </td>
                        <td className="small">{fmtTime(r.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
            {selected && <RequestDetail ch={ch} r={selected} />}
          </>
        )}
      </ResourceView>
    </div>
  );
}

function EngineTag({ label, testId }: { label: 'NATIVE' | 'FIXTURE'; testId?: string }) {
  return (
    <Tag tone={label === 'NATIVE' ? 'accent' : 'warn'} testId={testId}>
      {label}
    </Tag>
  );
}

function RequestDetail({ ch, r }: { ch: string; r: ProductionStatus }) {
  const base = chPath(ch, `/production/requests/${seg(r.requestId)}`);
  const receipts = useResource<ProductionReceipts>(`${base}/receipts`);
  const arts = useResource<ProductionArtifact[]>(chPath(ch, `/production/artifacts?requestId=${seg(r.requestId)}`));
  const { confirm, notify } = useApp();
  const { busy, run } = useAction();
  const cancel = async () => {
    const c = await confirm({ title: `Cancel ${r.requestId}?`, body: 'Queued and running stage jobs are cancelled; a running render is killed (process tree). Accepted receipts stay.', confirmLabel: 'Cancel production', danger: true });
    if (!c.ok) return;
    if (await run('cancel', () => api.post(`${base}/cancel`, {}))) notify(`Cancelled ${r.requestId}`);
  };
  const retry = async () => {
    const x = await run('retry', () => api.post<{ retried: string[] }>(`${base}/retry`, {}));
    if (x) notify(`Retry: ${x.retried.length} stage job(s) requeued (gates re-checked)`);
  };
  const review = async (verdict: 'PASS' | 'FAIL') => {
    if (!r.master) return;
    const c = await confirm({ title: `Human playback review: ${verdict}`, body: 'Record that you watched the full master. This is a QA receipt, not publish approval.', confirmLabel: `Record ${verdict}`, reason: '' });
    if (!c.ok) return;
    await run('review', () => api.post(`${base}/human-review`, { artifactId: r.master!.id, verdict, notes: c.reason.slice(0, 1000) }));
  };
  const techQa = r.stages.find((s) => s.stage === 'TECH_QA')?.accepted?.detail as { verdict?: string; findings?: string[] } | undefined;
  // A7 S11: the pre-render creative gate (accepted STORYBOARD detail, or the reason a blocked storyboard gave)
  const sb = r.stages.find((s) => s.stage === 'STORYBOARD');
  const gate = (sb?.accepted?.detail as { gate?: { verdict?: string; timing?: string; notes?: string[] } } | undefined)?.gate;
  const gateBlock = !sb?.accepted && sb?.job?.reason && /CREATIVE_GATE/.test(sb.job.reason) ? sb.job.reason : null;
  const canCancel = r.status !== 'CANCELLED' && r.stages.some((s) => s.job && ['QUEUED', 'RUNNING', 'RETRYABLE'].includes(s.job.state));
  const canRetry = r.status !== 'CANCELLED' && r.stages.some((s) => s.job && ['FAILED_FINAL', 'BLOCKED', 'WAITING_AGENT'].includes(s.job.state));
  return (
    <div className="stack" data-testid="production-detail">
      <Section
        testId="production-summary"
        title={
          <>
            <span className="mono">{r.requestId}</span> <EngineTag label={r.label.engine} testId="production-detail-engine" /> <Tag tone="info">{r.label.publishing}</Tag>
          </>
        }
        actions={
          <>
            <button type="button" className="btn btn-danger btn-small" onClick={cancel} disabled={busy !== null || !canCancel} data-testid="production-cancel">
              Cancel
            </button>
            <button type="button" className="btn btn-small" onClick={retry} disabled={busy !== null || !canRetry} data-testid="production-retry">
              Retry
            </button>
          </>
        }
      >
        <div className="kv">
          <span>Status</span>
          <span>
            <StateChip state={r.status} testId="production-status" />
          </span>
          <span>Content key</span>
          <span className="mono small break">{r.contentKey}</span>
          <span>Creative</span>
          <span>{r.label.creative}</span>
          <span>Held reasons</span>
          <span data-testid="production-held">{r.heldReasons.length ? r.heldReasons.map((h) => <span key={h} className="chip chip-danger chip-held">{h}</span>) : <span className="muted">none</span>}</span>
          <span>Authorization</span>
          <span data-testid="production-gate">
            {r.gate.mode === 'PLANNER' ? (
              <>
                plan <span className="mono">{r.gate.planRef?.planId}</span> v{r.gate.planRef?.version} slot <span className="mono">{r.gate.planRef?.slotId}</span>{' '}
                {r.gate.problems.length === 0 ? <span className="chip chip-ok">VALID</span> : r.gate.problems.map((p) => <span key={p} className="chip chip-danger chip-held">{p}</span>)}
              </>
            ) : (
              <>
                ISOLATED PILOT {r.gate.pilotChannel ? <span className="chip chip-ok">pilot channel</span> : <span className="chip chip-danger">NOT A PILOT CHANNEL</span>}{' '}
                <span className="small">
                  granted by {r.gate.pilotAuth?.grantedBy}: {r.gate.pilotAuth?.scope}
                </span>
              </>
            )}
          </span>
          <span>Release</span>
          <span data-testid="production-release">
            <StateChip state={r.release.state} /> tech QA {r.release.techQa} · content QA {r.release.contentQa}
            {r.release.rightsPending.length > 0 && <span className="small"> · rights pending: {r.release.rightsPending.join(', ')}</span>}
          </span>
        </div>
      </Section>

      <Section title="Stages" testId="production-stages">
        <ol className="plain-list">
          {r.stages.map((s) => (
            <li key={s.stage} data-testid={`production-stage-${s.stage}`}>
              <strong>{s.stage}</strong> {s.job ? <StateChip state={s.job.state} /> : <span className="chip chip-muted">NOT STARTED</span>}{' '}
              {s.accepted ? <span className="chip chip-ok">ACCEPTED f{s.accepted.attemptFence}</span> : null}{' '}
              {s.job && (
                <span className="small muted">
                  attempts {s.job.attempts}/{s.job.maxAttempts}
                  {s.job.reason ? ` · ${s.job.reason}` : ''}
                </span>
              )}
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Master" testId="production-master">
        {r.master ? (
          <div className="stack">
            <video
              controls
              preload="metadata"
              playsInline
              src={chPath(ch, `/production/artifacts/${seg(r.master.id)}/media`)}
              data-testid="production-video"
              style={{ width: '100%', maxWidth: 360, aspectRatio: '9 / 16', background: '#000' }}
            />
            <div className="small">
              <Tag tone={r.master.label === 'REAL' ? 'accent' : 'warn'} testId="production-master-label">
                {r.master.label}
              </Tag>{' '}
              r{r.master.version} · sha256 <span className="mono">{short(r.master.sha256, 16)}</span> · {r.master.bytes} bytes
            </div>
            <div className="row-actions">
              <button type="button" className="btn btn-small" onClick={() => review('PASS')} disabled={busy !== null} data-testid="production-review-pass">
                Playback reviewed: PASS
              </button>
              <button type="button" className="btn btn-small btn-danger" onClick={() => review('FAIL')} disabled={busy !== null} data-testid="production-review-fail">
                Playback reviewed: FAIL
              </button>
            </div>
          </div>
        ) : (
          <p className="muted">No accepted master yet.</p>
        )}
      </Section>

      <Section title="QA findings" testId="production-qa">
        {techQa ? (
          <>
            <p>
              TECH_QA <StateChip state={techQa.verdict ?? 'PENDING'} />
            </p>
            {techQa.findings && techQa.findings.length > 0 ? (
              <ul className="plain-list">
                {techQa.findings.map((f) => (
                  <li key={f} className="mono small">
                    {f}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">no findings</p>
            )}
          </>
        ) : (
          <p className="muted">TECH_QA has not run.</p>
        )}
        <p className="small" data-testid="production-creative-gate">
          Creative gate:{' '}
          {gate ? (
            <>
              <StateChip state={gate.verdict ?? 'PENDING'} /> {gate.timing ? <span className="muted">{gate.timing}</span> : null}
              {gate.notes && gate.notes.length > 0 ? <span className="muted"> · notes: {gate.notes.join(', ')}</span> : null}
            </>
          ) : gateBlock ? (
            <span className="chip chip-danger chip-held">{gateBlock}</span>
          ) : (
            <span className="muted">not run yet</span>
          )}{' '}
          <span className="muted">(automated; not creative approval)</span>
        </p>
        <p className="small">
          CONTENT_QA: {receipts.data?.humanReview ? `human playback ${receipts.data.humanReview.verdict}` : 'HUMAN_PLAYBACK_REQUIRED (automated checks cannot pass content QA)'}
        </p>
      </Section>

      <Section title="Receipts" testId="production-receipts">
        <ResourceView res={receipts} label="Loading receipts…">
          {(rc) => (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Stage</th>
                    <th>Fence</th>
                    <th>Outcome</th>
                    <th>Output digest</th>
                    <th>Ended</th>
                  </tr>
                </thead>
                <tbody>
                  {rc.stage.map((x) => (
                    <tr key={x.receiptId} data-testid="production-receipt-row">
                      <td>{x.stage}</td>
                      <td>{x.attemptFence}</td>
                      <td>
                        <StateChip state={x.accepted ? 'ACCEPTED' : x.outcome} />
                        {x.invalidatedReason && <span className="small muted"> {x.invalidatedReason}</span>}
                      </td>
                      <td className="mono small">{short(x.outputDigest, 12)}</td>
                      <td className="small">{fmtTime(x.endedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="small">
                Asset receipts:{' '}
                {rc.assets.length === 0
                  ? 'none'
                  : rc.assets.map((a) => (
                      <span key={a.receiptId} className={`chip ${a.status === 'CLEARED' ? 'chip-ok' : 'chip-warn'}`}>
                        {a.receiptId} {a.kind} {a.status}
                      </span>
                    ))}
              </p>
            </div>
          )}
        </ResourceView>
      </Section>

      <Section title="Artifacts" testId="production-artifacts">
        <ResourceView res={arts} label="Loading artifacts…" isEmpty={(d) => d.length === 0} emptyText="No artifacts yet.">
          {(xs) => (
            <ul className="plain-list">
              {xs.map((a) => (
                <li key={a.artifactId} className="small">
                  <Tag tone={a.label === 'REAL' ? 'accent' : 'warn'}>{a.label}</Tag> <span className="mono break">{a.file}</span> · {a.kind} r{a.version} · {a.bytes} B
                </li>
              ))}
            </ul>
          )}
        </ResourceView>
      </Section>
    </div>
  );
}

/** A7 S11: the channel's creative profile (read-only here; setting it stays an owner action through CLI/HTTP with its digest). */
function ProfileSummary({ ch }: { ch: string }) {
  const res = useResource<{ state: 'SET' | 'NOT_SET'; digest: string | null; promptVersion: string; profile: { revision?: number; formats?: Array<{ id: string; name?: string }>; captions?: { band?: unknown } } | null }>(chPath(ch, '/production/creative-profile'));
  const p = res.data;
  return (
    <p className="small" data-testid="production-profile">
      Creative profile:{' '}
      {!p ? (res.error ? <span className="chip chip-warn">UNAVAILABLE</span> : <span className="muted">loading…</span>) : p.state === 'NOT_SET' ? <span className="chip chip-warn">NOT_SET</span> : (
        <>
          <span className="chip chip-ok">SET</span> rev {p.profile?.revision ?? '?'} · digest <span className="mono">{short(p.digest ?? '', 12)}</span> · formats {(p.profile?.formats ?? []).map((f) => f.id).join(', ') || '—'} · prompt {p.promptVersion}
        </>
      )}
    </p>
  );
}
