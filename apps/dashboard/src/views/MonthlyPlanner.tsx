import { useState, type FormEvent } from 'react';
import { api, chPath } from '../api.ts';
import { ResourceView, Section, StateChip, Tag, short, useAction, useApp, useResource } from '../ui.tsx';

/**
 * WR-01.A3 rolling 30-day planner on top of the Calendar view. Deterministic server-side planner; AI strategy OFF by
 * default (FIXTURE only, never live). The owner pins a research snapshot, proposes a plan version, reviews readiness
 * and hold reasons, then approves / rejects / revokes. Simulation only: nothing here can publish.
 */
interface SnapshotRow { snapshotId: string; exportRunId: string; contentSha256: string; exportDigest: string; asOf: string; dataClass: string; createdBy: string; createdAt: string }
interface Slot { slotId: string; localDate: string; localTime: string; topic: string; title?: string; format: string; platforms: string[]; readiness?: string; readinessReasons?: string[]; masterAssetKey?: string; experiment?: { variable: string; hypothesis: string } }
interface A3 { readiness: string; readinessReasons: string[]; dataClass: string; labels: string[]; capacityMath: Record<string, unknown>; days: Array<{ localDate: string; kind: string; slotIds: string[]; note: string }>; rejected: Array<{ ref: string; reason: string }>; strategy: { mode: string; applied: boolean; cacheHit: boolean }; researchSnapshot: { snapshotId: string; contentSha256: string; asOf: string } }
interface ProposeResult { plan: { planId: string; version: number; digest: string; body: { title: string; timezone: string; slots: Slot[]; a3?: A3 } }; summary: Record<string, number>; strategy: { status: string; calls: number; cacheHit: boolean } }
interface Status { planId: string; versions: Array<{ version: number; status: string; digest: string; proposedBy: string; readiness: string | null; dataClass: string | null; snapshot: { snapshotId: string } | null; snapshotProblems: string[]; rejection: { reason: string } | null; approvals: Array<{ id: string; status: string; problems: string[] }> }> }
interface Diff { material: boolean; snapshotChanged: boolean; added: string[]; removed: string[]; changed: Array<{ slotId: string; fields: string[] }>; scopeFields: string[] }

const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n: number) => isoDate(new Date(Date.now() + n * 86_400_000));
const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s));
const KIND_TONE: Record<string, 'accent' | 'muted' | 'info' | 'warn'> = { CONTENT: 'accent', PRODUCTION: 'info', BUFFER: 'warn', RESEARCH: 'warn', REST: 'muted' };

export function MonthlyPlanner({ channelId }: { channelId: string }) {
  const { notify, confirm } = useApp();
  const { busy, run } = useAction();
  const snaps = useResource<SnapshotRow[]>(chPath(channelId, '/planner/snapshots'));
  const [snapshotId, setSnapshotId] = useState('');
  const [planId, setPlanId] = useState(() => `month-${inDays(4).replace(/-/g, '')}`);
  const [startDate, setStartDate] = useState(() => inDays(4));
  const [days, setDays] = useState(30);
  const [publishTime, setPublishTime] = useState('18:00');
  const [platforms, setPlatforms] = useState<string[]>(['youtube']);
  const [formats, setFormats] = useState<string[]>(['short']);
  const [ownerMin, setOwnerMin] = useState('');
  const [shortMin, setShortMin] = useState('');
  const [longMin, setLongMin] = useState('');
  const [maxPerWeek, setMaxPerWeek] = useState(3);
  const [margin, setMargin] = useState(0.2);
  const [buffer, setBuffer] = useState(3);
  const [rights, setRights] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [strategy, setStrategy] = useState<'OFF' | 'FIXTURE'>('OFF');
  const [result, setResult] = useState<ProposeResult | null>(null);
  const [statusId, setStatusId] = useState('');
  const status = useResource<Status>(statusId ? chPath(channelId, `/planner/plans/${encodeURIComponent(statusId)}/status`) : null);
  const [diff, setDiff] = useState<Diff | null>(null);
  const [zoom, setZoom] = useState<'month' | 'week' | 'day'>('month');
  const [focus, setFocus] = useState(0);

  const pinLatest = async () => {
    const latest = await run('load latest export', () => api.get<{ id: string } | null>(chPath(channelId, '/research/runs/latest/EXPORT')));
    if (latest === undefined) return;
    if (!latest) return notify('No research export yet. Run an export in Research first.');
    const s = await run('pin snapshot', () => api.post<SnapshotRow>(chPath(channelId, '/planner/snapshots'), { exportRunId: latest.id }));
    if (s) {
      setSnapshotId(s.snapshotId);
      notify(`Snapshot ${s.snapshotId} pinned (sha256 ${short(s.contentSha256, 12)}).`);
    }
  };
  const toggle = (list: string[], v: string, set: (x: string[]) => void) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const minutes = (s: string) => ({ value: numOrNull(s), basis: s.trim() === '' ? 'UNKNOWN' : 'ESTIMATED' });

  const propose = async (e: FormEvent) => {
    e.preventDefault();
    const body = {
      planId, snapshotId: snapshotId || snaps.data?.[0]?.snapshotId, startDate, days, publishTime, platforms, formats, strategy,
      capacity: {
        ownerMinutesPerWeek: numOrNull(ownerMin), minutesPerItem: { short: minutes(shortMin), long: minutes(longMin) },
        maxPostsPerWeek: maxPerWeek, maxPerDay: 1, maxConcurrentRender: 1, renderMinutesPerDay: null, safetyMargin: margin, bufferDays: buffer, demoAvailable: {},
        rightsCleared: rights === 'unknown' ? null : rights === 'yes',
      },
    };
    const r = await run('propose monthly plan', () => api.post<ProposeResult>(chPath(channelId, '/planner/plans'), body));
    if (r) {
      setResult(r);
      setFocus(0);
      setStatusId(r.plan.planId);
      setDiff(null);
      notify(`Plan ${r.plan.planId} v${r.plan.version} proposed: ${r.plan.body.a3?.readiness ?? '?'} (${r.summary.contentSlots ?? 0} content slots). Owner review required.`);
    }
  };
  const approve = async (v: number) => {
    const ok = await confirm({ title: `Approve ${statusId} v${v}?`, body: 'Approval seals this exact plan version and snapshot. It allows SIMULATED runs only; live publishing stays disabled.', confirmLabel: 'Approve (simulation)' });
    if (ok.ok) await run('approve plan', () => api.post(chPath(channelId, `/plans/${encodeURIComponent(statusId)}/versions/${v}/approve`)));
  };
  const reject = async (v: number) => {
    const ok = await confirm({ title: `Reject ${statusId} v${v}?`, body: 'Rejected versions can never be approved. Give a reason.', confirmLabel: 'Reject', reason: '' });
    if (ok.ok) await run('reject plan', () => api.post(chPath(channelId, `/planner/plans/${encodeURIComponent(statusId)}/versions/${v}/reject`), { reason: ok.reason || 'rejected by owner' }));
  };
  const revoke = async (authId: string) => {
    const ok = await confirm({ title: 'Revoke this approval?', body: 'Pending simulated work for this approval will stop at its next gate.', confirmLabel: 'Revoke', danger: true });
    if (ok.ok) await run('revoke approval', () => api.post(chPath(channelId, `/authorizations/${encodeURIComponent(authId)}/revoke`)));
  };
  const loadDiff = async (from: number, to: number) => {
    const d = await run('diff plan versions', () => api.get<Diff>(chPath(channelId, `/planner/plans/${encodeURIComponent(statusId)}/diff?from=${from}&to=${to}`)));
    if (d) setDiff(d);
  };

  const a3 = result?.plan.body.a3;
  const bySlot = new Map((result?.plan.body.slots ?? []).map((s) => [s.slotId, s]));
  const allDays = a3?.days ?? [];
  const span = zoom === 'month' ? allDays.length : zoom === 'week' ? 7 : 1;
  const from = zoom === 'month' ? 0 : Math.min(focus, Math.max(0, allDays.length - span));
  const shown = allDays.slice(from, from + span);
  const step = (d: number) => setFocus(Math.max(0, Math.min(allDays.length - 1, from + d * span)));
  return (
    <>
      <Section title={<>Monthly planner (A3) <Tag tone="warn">SIMULATION</Tag> <Tag tone="danger">NO LIVE PUBLISHING</Tag></>} testId="monthly-planner">
        <p className="muted small">Deterministic planner over a pinned research snapshot. AI strategy is OFF by default (FIXTURE only; no live model). Unknown capacity keeps every slot DRAFT; drafts cannot be approved.</p>
        <div className="inline-form">
          <label className="field">
            <span>Research snapshot</span>
            <select value={snapshotId} onChange={(e) => setSnapshotId(e.target.value)} data-testid="planner-snapshot">
              <option value="">{snaps.data?.length ? 'latest pinned' : 'none pinned yet'}</option>
              {(snaps.data ?? []).map((s) => (
                <option key={s.snapshotId} value={s.snapshotId}>{`${s.snapshotId} · ${s.dataClass} · as of ${s.asOf.slice(0, 16)}`}</option>
              ))}
            </select>
          </label>
          <button type="button" className="btn" onClick={pinLatest} disabled={busy !== null} data-testid="planner-pin-latest">Pin latest export</button>
        </div>
        <form className="form" onSubmit={propose}>
          <div className="form-grid">
            <label className="field"><span>Plan id</span><input value={planId} onChange={(e) => setPlanId(e.target.value)} required pattern="[a-z0-9][a-z0-9_\-]{0,63}" data-testid="planner-plan-id" /></label>
            <label className="field"><span>Start (channel-local)</span><input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required data-testid="planner-start" /></label>
            <label className="field field-narrow"><span>Days</span><input type="number" min={1} max={31} value={days} onChange={(e) => setDays(Math.max(1, Math.min(31, Number(e.target.value) || 30)))} /></label>
            <label className="field field-narrow"><span>Publish time</span><input type="time" value={publishTime} onChange={(e) => setPublishTime(e.target.value)} required /></label>
            <fieldset className="field"><span>Destinations</span>
              {['youtube', 'facebook', 'tiktok'].map((p) => (
                <label key={p} className="check"><input type="checkbox" checked={platforms.includes(p)} onChange={() => toggle(platforms, p, setPlatforms)} data-testid={`planner-platform-${p}`} /> {p}</label>
              ))}
            </fieldset>
            <fieldset className="field"><span>Formats</span>
              {['short', 'long'].map((f) => (
                <label key={f} className="check"><input type="checkbox" checked={formats.includes(f)} onChange={() => toggle(formats, f, setFormats)} /> {f}</label>
              ))}
            </fieldset>
            <label className="field"><span>Owner minutes / week (blank = unknown)</span><input inputMode="numeric" value={ownerMin} onChange={(e) => setOwnerMin(e.target.value.replace(/[^0-9]/g, ''))} data-testid="planner-owner-min" /></label>
            <label className="field"><span>Minutes per short (blank = unknown)</span><input inputMode="numeric" value={shortMin} onChange={(e) => setShortMin(e.target.value.replace(/[^0-9]/g, ''))} data-testid="planner-short-min" /></label>
            <label className="field"><span>Minutes per long (blank = unknown)</span><input inputMode="numeric" value={longMin} onChange={(e) => setLongMin(e.target.value.replace(/[^0-9]/g, ''))} /></label>
            <label className="field field-narrow"><span>Max posts / week</span><input type="number" min={0} max={42} value={maxPerWeek} onChange={(e) => setMaxPerWeek(Number(e.target.value) || 0)} /></label>
            <label className="field field-narrow"><span>Safety margin</span><input type="number" min={0} max={0.9} step={0.05} value={margin} onChange={(e) => setMargin(Number(e.target.value) || 0)} /></label>
            <label className="field field-narrow"><span>Buffer days</span><input type="number" min={3} max={7} value={buffer} onChange={(e) => setBuffer(Math.max(3, Math.min(7, Number(e.target.value) || 3)))} /></label>
            <label className="field"><span>Rights cleared</span>
              <select value={rights} onChange={(e) => setRights(e.target.value as 'unknown' | 'yes' | 'no')} data-testid="planner-rights"><option value="unknown">unknown</option><option value="yes">yes</option><option value="no">no</option></select>
            </label>
            <label className="field"><span>AI strategy</span>
              <select value={strategy} onChange={(e) => setStrategy(e.target.value as 'OFF' | 'FIXTURE')}><option value="OFF">OFF (no model call)</option><option value="FIXTURE">FIXTURE (offline sample)</option></select>
            </label>
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy !== null || !(snapshotId || snaps.data?.length) || !platforms.length || !formats.length} data-testid="planner-propose">
              {busy === 'propose monthly plan' ? 'Planning…' : 'Propose 30-day plan'}
            </button>
          </div>
        </form>
      </Section>

      {result && a3 && (
        <Section title={<>Proposed {result.plan.planId} v{result.plan.version} <StateChip state={a3.readiness} testId="planner-readiness" /> <Tag tone="warn">{a3.dataClass}</Tag></>} testId="planner-result">
          <div className="small planner-labels">{a3.labels.map((l) => <div key={l}><Tag tone={l.startsWith('EXPLORATORY') ? 'warn' : 'info'}>{l}</Tag></div>)}</div>
          <dl className="kv small" data-testid="planner-capacity">
            <dt>Snapshot</dt><dd className="mono">{a3.researchSnapshot.snapshotId} · sha256 {short(a3.researchSnapshot.contentSha256, 12)} · as of {a3.researchSnapshot.asOf.slice(0, 16)}</dd>
            <dt>Capacity basis</dt><dd>{String(a3.capacityMath.basis)} · {String(a3.capacityMath.postsPerWeek)} posts/week · target {String(a3.capacityMath.targetPostsInHorizon)} in horizon</dd>
            <dt>Renders → destinations</dt><dd data-testid="planner-renders">{String(result.summary.renders ?? 0)} master renders → {String(result.summary.destinations ?? 0)} destination posts</dd>
            <dt>AI strategy</dt><dd>{a3.strategy.mode} · {result.strategy.status} · calls {result.strategy.calls}{result.strategy.cacheHit ? ' (cache hit)' : ''}</dd>
          </dl>
          <div className="inline-form" role="group" aria-label="Calendar zoom">
            {(['month', 'week', 'day'] as const).map((z) => (
              <button key={z} type="button" className={`btn btn-small${zoom === z ? ' btn-primary' : ''}`} aria-pressed={zoom === z} onClick={() => setZoom(z)} data-testid={`planner-zoom-${z}`}>{z}</button>
            ))}
            {zoom !== 'month' && (
              <>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => step(-1)} disabled={from === 0} aria-label="Previous">‹</button>
                <span className="mono small" data-testid="planner-range">{shown[0]?.localDate}{shown.length > 1 ? ` … ${shown[shown.length - 1]!.localDate}` : ''}</span>
                <button type="button" className="btn btn-small btn-ghost" onClick={() => step(1)} disabled={from + span >= allDays.length} aria-label="Next">›</button>
              </>
            )}
          </div>
          <div className={`planner-grid planner-zoom-${zoom}`} data-testid="planner-month">
            {shown.map((d) => (
              <div key={d.localDate} className={`planner-day planner-${d.kind.toLowerCase()}`} data-testid={`planner-day-${d.localDate}`}>
                <div className="mono small">{d.localDate.slice(5)} <Tag tone={KIND_TONE[d.kind] ?? 'muted'}>{d.kind}</Tag></div>
                {d.slotIds.map((id) => {
                  const s = bySlot.get(id);
                  return s ? (
                    <div key={id} className="small">
                      <div>{s.localTime} {s.title ?? s.topic}</div>
                      <div className="muted">{s.format} · {s.platforms.join('+')} {s.readiness && <StateChip state={s.readiness} />}</div>
                      {s.readinessReasons && s.readinessReasons.length > 0 && <div className="warn">{s.readinessReasons.slice(0, 2).join('; ')}</div>}
                    </div>
                  ) : null;
                })}
                {!d.slotIds.length && <div className="muted small">{d.note}</div>}
              </div>
            ))}
          </div>
          {a3.readinessReasons.length > 0 && (
            <div className="small" data-testid="planner-reasons"><strong>{a3.readiness === 'READY' ? 'Open research gaps (shown, not blocking)' : 'Why not READY'}</strong><ul className="plain-list">{a3.readinessReasons.map((r) => <li key={r}>{r}</li>)}</ul></div>
          )}
          {a3.rejected.length > 0 && (
            <details className="small"><summary>Not scheduled ({a3.rejected.length})</summary><ul className="plain-list">{a3.rejected.map((r) => <li key={r.ref + r.reason}><span className="mono">{r.ref}</span>: {r.reason}</li>)}</ul></details>
          )}
        </Section>
      )}

      <Section title="Plan review (approve / reject / revoke / diff)" testId="planner-review">
        <div className="inline-form">
          <label className="field"><span>Plan id</span><input value={statusId} onChange={(e) => setStatusId(e.target.value.trim())} placeholder="month-…" data-testid="planner-status-id" /></label>
          <button type="button" className="btn btn-small" onClick={status.reload} disabled={!statusId}>Refresh</button>
        </div>
        {statusId && (
          <ResourceView res={status} label="Loading plan status…">
            {(st) => (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Version</th><th>Readiness</th><th>Snapshot</th><th>Approvals</th><th>Actions</th></tr></thead>
                  <tbody>
                    {st.versions.map((v, i) => (
                      <tr key={v.version} data-testid={`planner-version-${v.version}`}>
                        <td><div className="mono">v{v.version}</div><StateChip state={v.status} /><div className="muted small">by {v.proposedBy}</div></td>
                        <td>{v.readiness ? <StateChip state={v.readiness} /> : '—'}{v.rejection && <div className="small warn">REJECTED: {v.rejection.reason}</div>}</td>
                        <td className="small mono">{v.snapshot ? short(v.snapshot.snapshotId, 18) : '—'}{v.snapshotProblems.length > 0 && <div className="warn">{v.snapshotProblems.join(', ')}</div>}</td>
                        <td className="small">
                          {v.approvals.length === 0 ? <span className="muted">none</span> : v.approvals.map((a) => (
                            <div key={a.id}>
                              <StateChip state={a.status} /> <span className="mono">{short(a.id, 12)}</span>
                              {a.problems.length > 0 && <div className="warn">{a.problems.join(', ')}</div>}
                              {a.status === 'APPROVED' && <button type="button" className="btn btn-small btn-danger" onClick={() => revoke(a.id)} disabled={busy !== null}>Revoke</button>}
                            </div>
                          ))}
                        </td>
                        <td className="row-actions">
                          <button type="button" className="btn btn-small btn-primary" onClick={() => approve(v.version)} disabled={busy !== null || v.status !== 'PROPOSED' || v.readiness !== 'READY' || !!v.rejection} data-testid={`planner-approve-${v.version}`}>Approve</button>
                          <button type="button" className="btn btn-small" onClick={() => reject(v.version)} disabled={busy !== null || !!v.rejection || v.approvals.some((a) => a.status === 'APPROVED')} data-testid={`planner-reject-${v.version}`}>Reject</button>
                          {i > 0 && <button type="button" className="btn btn-small btn-ghost" onClick={() => loadDiff(st.versions[i - 1]!.version, v.version)}>Diff vs v{st.versions[i - 1]!.version}</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </ResourceView>
        )}
        {diff && (
          <div className="small" data-testid="planner-diff">
            <strong>{diff.material ? 'Material change — needs a new approval' : 'No material change'}</strong>{diff.snapshotChanged && <> · <Tag tone="warn">snapshot changed</Tag></>}
            <div>added: {diff.added.join(', ') || '—'} · removed: {diff.removed.join(', ') || '—'} · changed: {diff.changed.map((c) => `${c.slotId} (${c.fields.join('/')})`).join(', ') || '—'}{diff.scopeFields.length > 0 && <> · scope: {diff.scopeFields.join(', ')}</>}</div>
          </div>
        )}
      </Section>
    </>
  );
}
